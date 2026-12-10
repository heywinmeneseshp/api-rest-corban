import { sequelize } from '../../database/connection.js';
import { movimientoRepository } from '../../repositories/inventario/movimiento.repository.js';
import { Almacen, Articulo, UnidadMedida, Motivo, Proveedor } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import {
  assertStockSuficiente,
  registrarMovimientoEnCache,
  resolverRecetaSiEsElaborado,
  consumirStockConReceta,
  RequiereConfirmacionStockError,
  TIPOS_SALIDA,
  TIPOS_ENTRADA,
} from './stock.helper.js';
import { convertirACantidadBase } from '../../utils/unidadConversion.js';
import { assertAlmacenPermitido, getAlmacenIdsPermitidas } from '../../utils/almacenScope.js';
import { ROLES } from '../../constants/roles.constants.js';

// Convierte cantidad a unidad base del artículo — delega en
// unidadConversion.js#convertirACantidadBase, que resuelve la conversión
// como un grafo bidireccional (directa, inversa o encadenada a través de
// varias unidades), no solo un par directo origen→destino.
async function toBaseCantidad(articulo, unidadUuid, cantidad) {
  if (!unidadUuid) return Number(cantidad);
  const unidad = await UnidadMedida.findOne({ where: { uuid: unidadUuid } });
  if (!unidad) return Number(cantidad);
  return convertirACantidadBase(articulo, unidad.id, cantidad);
}

export const movimientoService = {
  async list(query, user) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await movimientoRepository.findAndCountAll({
      limit,
      offset,
      almacenIdsPermitidos: getAlmacenIdsPermitidas(user),
      almacenUuid: query.almacenUuid,
      articuloUuid: query.articuloUuid,
      tipo: query.tipo,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
      documento: query.documento,
    });
    return { items: rows, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  async getByUuid(uuid) {
    const mov = await movimientoRepository.findByUuid(uuid);
    if (!mov) throw ApiError.notFound('Movimiento no encontrado');
    return mov;
  },

  // Registra UN movimiento dentro de la transacción `transaction` (la abre createLote para guardar varios renglones de forma
  // atómica). La confirmación de stock de un artículo elaborado se propaga como RequiereConfirmacionStockError.
  async create(payload, actorId, user, { transaction }) {
    const almacen = await Almacen.findOne({ where: { uuid: payload.almacenUuid } });
    if (!almacen) throw ApiError.notFound('Almacén no encontrado');
    assertAlmacenPermitido(user, almacen.id);
    const articulo = await Articulo.findOne({ where: { uuid: payload.articuloUuid } });
    if (!articulo) throw ApiError.notFound('Artículo no encontrado');

    let unidadId = null;
    if (payload.unidadUuid) {
      const uni = await UnidadMedida.findOne({ where: { uuid: payload.unidadUuid } });
      if (!uni) throw ApiError.notFound('Unidad no encontrada');
      unidadId = uni.id;
    }

    let motivoId = null;
    if (payload.motivoUuid) {
      const mot = await Motivo.findOne({ where: { uuid: payload.motivoUuid } });
      if (!mot) throw ApiError.notFound('Motivo no encontrado');
      motivoId = mot.id;
      if (mot.requiereObservacion && !payload.observaciones) {
        throw ApiError.badRequest('Este motivo requiere observación');
      }
    }

    // Ajustes requieren motivo
    if ((payload.tipo === 'AJUSTE_ENTRADA' || payload.tipo === 'AJUSTE_SALIDA') && !motivoId) {
      throw ApiError.badRequest('Los ajustes requieren motivo');
    }

    const cantidadBase = await toBaseCantidad(articulo, payload.unidadUuid, payload.cantidad);
    // El costo TOTAL (en dinero) no cambia según la unidad en que se haya
    // digitado la cantidad — se calcula con los valores tal cual los
    // ingresó el operador, y de ahí se deriva el costo unitario que
    // corresponde a `cantidadBase` (para que costoUnitario × cantidad siga
    // dando el mismo total, ahora expresado en la unidad base).
    const costoTotal = Number(payload.costoUnitario || 0) * Number(payload.cantidad);
    const costoUnitarioBase = cantidadBase > 0 ? costoTotal / cantidadBase : Number(payload.costoUnitario || 0);
    // El movimiento se guarda SIEMPRE en la unidad base del artículo (si
    // tiene una configurada) — pedido explícito: aunque se haya medido en
    // otra unidad, el listado de Movimientos debe reflejar la unidad por
    // defecto del artículo, no la que se usó para digitar.
    const unidadIdGuardado = articulo.unidadMedidaId || unidadId;

    // Un artículo ELABORADO nunca tiene saldo propio (pedido explícito) — no
    // se le puede registrar una entrada manual directa (rompería el
    // invariante de que su saldo siempre es 0), y una salida suya no
    // descuenta su propia Existencia sino la de los insumos de su receta.
    const recetaElaborado = await resolverRecetaSiEsElaborado(articulo.id);
    if (recetaElaborado && TIPOS_ENTRADA.includes(payload.tipo)) {
      throw ApiError.badRequest(
        `"${articulo.nombre}" es un artículo elaborado — nunca tiene saldo propio, no se le puede registrar una entrada directa.`,
      );
    }

    const ejecutar = async (t) => {
        if (recetaElaborado) {
          // Salida de un elaborado: se descuentan sus insumos, no su propia
          // Existencia (que nunca se toca). Igual se guarda el movimiento
          // tal cual se pidió, para trazabilidad de "esto salió", pero sin
          // aplicarle ningún delta de stock a él mismo.
          const advertencias = [];
          await consumirStockConReceta(almacen.id, articulo, cantidadBase, {
            transaction: t,
            // Siempre se fuerza acá adentro — se junta TODA advertencia de
            // la receta en una sola pasada; recién abajo se decide si hacía
            // falta forzar de verdad, según lo que vino en el payload.
            forzarSaldoNegativo: true,
            advertencias,
            onLeafConsumido: async (leafArticulo, leafCantidadBase) => {
              const costoUnitLeaf = Number(leafArticulo.costoCompra || 0);
              await movimientoRepository.create(
                {
                  documento: payload.documento,
                  tipo: payload.tipo,
                  fecha: payload.fecha,
                  almacenId: almacen.id,
                  articuloId: leafArticulo.id,
                  cantidad: leafCantidadBase,
                  cantidadBase: leafCantidadBase,
                  unidadId: leafArticulo.unidadMedidaId || null,
                  costoUnitario: costoUnitLeaf,
                  costoTotal: costoUnitLeaf * leafCantidadBase,
                  motivoId,
                  observaciones: `Salida de "${articulo.nombre}" — insumo ${leafArticulo.nombre}${payload.observaciones ? `: ${payload.observaciones}` : ''}`,
                  usuarioId: actorId,
                },
                { transaction: t },
              );
            },
          });
          if (advertencias.length > 0 && payload.forzarSaldoNegativo !== true) {
            throw new RequiereConfirmacionStockError(advertencias);
          }
        } else if (TIPOS_SALIDA.includes(payload.tipo)) {
          // Valida stock para salidas (bloqueo de fila dentro de la misma
          // transacción en la que se inserta el movimiento, para que check
          // e insert sean atómicos)
          await assertStockSuficiente(almacen.id, articulo.id, cantidadBase, {
            transaction: t,
            nombreArticulo: articulo.nombre,
            nombreAlmacen: almacen.nombre,
          });
        }

        const movimiento = await movimientoRepository.create(
          {
            documento: payload.documento,
            tipo: payload.tipo,
            fecha: payload.fecha,
            almacenId: almacen.id,
            articuloId: articulo.id,
            cantidad: cantidadBase,
            cantidadBase,
            unidadId: unidadIdGuardado,
            costoUnitario: costoUnitarioBase,
            costoTotal,
            lote: payload.lote || null,
            fechaVencimiento: payload.fechaVencimiento || null,
            motivoId,
            proveedorId: payload.proveedorId ?? null,
            observaciones: payload.observaciones || null,
            usuarioId: actorId,
          },
          { transaction: t },
        );

        // El elaborado nunca acumula saldo propio — el delta real ya se
        // aplicó arriba a sus insumos (o no se aplicó nada, si no es
        // elaborado, es más habitual la salida).
        if (!recetaElaborado) {
          await registrarMovimientoEnCache(almacen.id, articulo.id, payload.tipo, cantidadBase, t);
        }

        return movimiento;
    };

    return ejecutar(transaction);
  },

  // Varios renglones (artículos) con el mismo tipo, documento, fecha, almacén, motivo y proveedor, en UNA sola
  // transacción: si un renglón falla (stock insuficiente, artículo elaborado, etc.) no se guarda ninguno. Cada renglón pasa
  // por la misma lógica de create(), así que valida stock en salidas y cuenta lo ya descontado por renglones anteriores.
  // Si algún elaborado deja insumos insuficientes se devuelve la confirmación (todo revertido) y se reenvía con
  // forzarSaldoNegativo=true.
  async createLote(payload, actorId, user) {
    // La recepción (entrada) la puede registrar quien tenga el permiso; salidas y ajustes en bloque, solo Administrador.
    if (payload.tipo !== 'ENTRADA' && !(user?.roles || []).includes(ROLES.ADMINISTRADOR)) {
      throw ApiError.forbidden('Solo un Administrador puede registrar movimientos que no sean entradas por recepción');
    }
    let proveedorId = null;
    if (payload.proveedorUuid) {
      const proveedor = await Proveedor.findOne({ where: { uuid: payload.proveedorUuid } });
      if (!proveedor) throw ApiError.notFound('Proveedor no encontrado');
      proveedorId = proveedor.id;
    }
    try {
      return await sequelize.transaction(async (t) => {
        const advertencias = [];
        let costoTotal = 0;
        for (const [i, r] of payload.renglones.entries()) {
          try {
            await this.create(
              {
                documento: payload.documento,
                tipo: payload.tipo,
                fecha: payload.fecha,
                almacenUuid: payload.almacenUuid,
                articuloUuid: r.articuloUuid,
                cantidad: r.cantidad,
                unidadUuid: r.unidadUuid || null,
                costoUnitario: r.costoUnitario || 0,
                lote: r.lote || null,
                fechaVencimiento: r.fechaVencimiento || null,
                motivoUuid: payload.motivoUuid || null,
                observaciones: payload.observaciones || null,
                forzarSaldoNegativo: payload.forzarSaldoNegativo === true,
                proveedorId,
              },
              actorId,
              user,
              { transaction: t },
            );
            costoTotal += Number(r.costoUnitario || 0) * Number(r.cantidad);
          } catch (err) {
            if (err instanceof RequiereConfirmacionStockError) {
              advertencias.push(...err.advertencias.map((a) => ({ ...a, mensaje: `Renglón ${i + 1}: ${a.mensaje}` })));
              continue;
            }
            if (err instanceof ApiError) err.message = `Renglón ${i + 1}: ${err.message}`;
            throw err;
          }
        }
        if (advertencias.length > 0) throw new RequiereConfirmacionStockError(advertencias);
        return { documento: payload.documento, tipo: payload.tipo, total: payload.renglones.length, costoTotal };
      });
    } catch (err) {
      if (err instanceof RequiereConfirmacionStockError) return { requiereConfirmacion: true, advertencias: err.advertencias };
      throw err;
    }
  },

  // Transferencia entre almacenes: uno o varios artículos (`items`) con el mismo documento, todo en una sola transacción
  // (si a uno le falta saldo no se mueve ninguno). Devuelve { salida, entrada } del primero y `movimientos` con todos.
  async createTransferencia(payload, actorId) {
    const almacenOrigen = await Almacen.findOne({ where: { uuid: payload.almacenOrigenUuid } });
    const almacenDestino = await Almacen.findOne({ where: { uuid: payload.almacenDestinoUuid } });
    if (!almacenOrigen || !almacenDestino) throw ApiError.notFound('Almacén origen o destino no encontrado');
    if (almacenOrigen.id === almacenDestino.id) throw ApiError.badRequest('Origen y destino no pueden ser el mismo');

    const lineasPedidas = payload.items?.length
      ? payload.items
      : [{ articuloUuid: payload.articuloUuid, cantidad: payload.cantidad, unidadUuid: payload.unidadUuid, costoUnitario: payload.costoUnitario }];

    const lineas = [];
    for (const item of lineasPedidas) {
      const articulo = await Articulo.findOne({ where: { uuid: item.articuloUuid } });
      if (!articulo) throw ApiError.notFound('Artículo no encontrado');
      // Un elaborado nunca tiene saldo propio — no hay nada suyo que transferir entre almacenes (ver create()).
      if (await resolverRecetaSiEsElaborado(articulo.id)) {
        throw ApiError.badRequest(`"${articulo.nombre}" es un artículo elaborado — nunca tiene saldo propio, no se puede transferir.`);
      }
      const cantidadBase = await toBaseCantidad(articulo, item.unidadUuid, item.cantidad);
      let unidadId = null;
      if (item.unidadUuid) {
        const uni = await UnidadMedida.findOne({ where: { uuid: item.unidadUuid } });
        unidadId = uni?.id || null;
      }
      // Mismo criterio que create(): el costo total no depende de la unidad elegida, y el movimiento se guarda en la unidad base.
      const costoTotal = Number(item.costoUnitario || 0) * Number(item.cantidad);
      const costoUnitarioBase = cantidadBase > 0 ? costoTotal / cantidadBase : Number(item.costoUnitario || 0);
      lineas.push({ articulo, cantidadBase, costoTotal, costoUnitarioBase, unidadIdGuardado: articulo.unidadMedidaId || unidadId });
    }

    // Saldo suficiente por artículo, sumando si el mismo artículo viene en varias líneas.
    const porArticulo = new Map();
    for (const l of lineas) {
      const prev = porArticulo.get(l.articulo.id);
      porArticulo.set(l.articulo.id, { articulo: l.articulo, cantidad: (prev?.cantidad || 0) + l.cantidadBase });
    }

    return sequelize.transaction(async (t) => {
      for (const { articulo, cantidad } of porArticulo.values()) {
        await assertStockSuficiente(almacenOrigen.id, articulo.id, cantidad, {
          transaction: t,
          nombreArticulo: articulo.nombre,
          nombreAlmacen: almacenOrigen.nombre,
        });
      }

      const movimientos = [];
      for (const l of lineas) {
        const base = {
          documento: payload.documento,
          fecha: payload.fecha,
          articuloId: l.articulo.id,
          cantidad: l.cantidadBase,
          cantidadBase: l.cantidadBase,
          unidadId: l.unidadIdGuardado,
          costoUnitario: l.costoUnitarioBase,
          costoTotal: l.costoTotal,
          observaciones: payload.observaciones || null,
          usuarioId: actorId,
        };
        const salida = await movimientoRepository.create({ ...base, tipo: 'TRANSFERENCIA_SALIDA', almacenId: almacenOrigen.id }, { transaction: t });
        const entrada = await movimientoRepository.create(
          { ...base, tipo: 'TRANSFERENCIA_ENTRADA', almacenId: almacenDestino.id, origenMovimientoId: salida.id },
          { transaction: t },
        );
        await registrarMovimientoEnCache(almacenOrigen.id, l.articulo.id, 'TRANSFERENCIA_SALIDA', l.cantidadBase, t);
        await registrarMovimientoEnCache(almacenDestino.id, l.articulo.id, 'TRANSFERENCIA_ENTRADA', l.cantidadBase, t);
        movimientos.push({ salida, entrada });
      }

      return { ...movimientos[0], movimientos };
    });
  },

  async getExistencias(query, user) {
    const filtros = { almacenIdsPermitidos: getAlmacenIdsPermitidas(user), almacenUuid: query.almacenUuid, articuloUuid: query.articuloUuid, categoriaUuid: query.categoriaUuid };
    if (query.fecha) {
      const todas = await movimientoRepository.getExistenciasAFecha({ ...filtros, fecha: query.fecha });
      if (query.page === undefined && query.limit === undefined) return todas;
      const { page, limit, offset } = getPagination({ page: query.page, limit: query.limit || 100 });
      return { items: todas.slice(offset, offset + limit), meta: buildPaginationMeta({ page, limit, total: todas.length }) };
    }
    if (query.page === undefined && query.limit === undefined) return movimientoRepository.getExistencias(filtros);
    const { page, limit, offset } = getPagination({ page: query.page, limit: query.limit || 100 });
    const { items, total } = await movimientoRepository.getExistenciasPaginado({ ...filtros, limit, offset });
    return { items, meta: buildPaginationMeta({ page, limit, total }) };
  },

  async getKardex(query, user) {
    if (!query.articuloUuid) throw ApiError.badRequest('articuloUuid es requerido para kardex');
    return movimientoRepository.getKardex({
      almacenIdsPermitidos: getAlmacenIdsPermitidas(user),
      articuloUuid: query.articuloUuid,
      almacenUuid: query.almacenUuid,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
    });
  },
};

export default movimientoService;

import { sequelize } from '../../database/connection.js';
import { ordenMantenimientoRepository } from '../../repositories/inventario/ordenMantenimiento.repository.js';
import { Equipo, LecturaEquipo, PlanMantenimiento, ProgramacionMantenimiento, Almacen, User, Articulo, OrdenDetalle, OrdenManoObra, OrdenServicio, MovimientoInventario, Proveedor } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { assertStockSuficiente, registrarMovimientoEnCache } from './stock.helper.js';
import { generarCorrelativo } from '../../utils/correlativo.js';
import { OrdenMantenimiento } from '../../database/associations.js';
import { assertAlmacenPermitido, getAlmacenIdsPermitidas } from '../../utils/almacenScope.js';
import { esPlanPorLectura, reiniciarCicloLectura, campoDeUnidad } from './lecturaEquipo.service.js';
import { copiarDePlantilla } from './ordenChecklist.service.js';

async function resolveProveedor(uuid) {
  if (!uuid) return null;
  const p = await Proveedor.findOne({ where: { uuid } });
  if (!p) throw ApiError.notFound('Proveedor no encontrado');
  return p;
}

// Arma los datos de un servicio resolviendo el proveedor del catálogo si
// viene `proveedorUuid` — el nombre se guarda como snapshot en `proveedor`
// (igual criterio que finca_nombre/usuario_nombre en el resto del módulo),
// de forma que el historial no dependa de que el proveedor siga existiendo.
// Si no viene proveedorUuid, se admite texto libre en `proveedor` (proveedor
// puntual que no amerita darlo de alta en el catálogo).
async function armarDatosServicio(serv) {
  const proveedorRef = await resolveProveedor(serv.proveedorUuid);
  return {
    descripcion: serv.descripcion,
    proveedorId: proveedorRef ? proveedorRef.id : null,
    proveedor: proveedorRef ? proveedorRef.nombre : serv.proveedor || null,
    costo: serv.costo || 0,
    observaciones: serv.observaciones || null,
  };
}

async function resolveEquipo(uuid) {
  const e = await Equipo.findOne({ where: { uuid } });
  if (!e) throw ApiError.notFound('Equipo no encontrado');
  return e;
}
async function resolvePlan(uuid) {
  if (!uuid) return null;
  const p = await PlanMantenimiento.findOne({ where: { uuid } });
  if (!p) throw ApiError.notFound('Plan no encontrado');
  return p;
}
async function resolveProgramacion(uuid) {
  if (!uuid) return null;
  const pr = await ProgramacionMantenimiento.findOne({ where: { uuid } });
  if (!pr) throw ApiError.notFound('Programación no encontrada');
  return pr;
}
async function resolveAlmacen(uuid) {
  if (!uuid) return null;
  const a = await Almacen.findOne({ where: { uuid } });
  if (!a) throw ApiError.notFound('Almacén no encontrado');
  return a;
}
async function resolveUser(uuid) {
  if (!uuid) return null;
  const u = await User.findOne({ where: { uuid } });
  if (!u) throw ApiError.notFound('Usuario no encontrado');
  return u;
}
async function resolveArticulo(uuid) {
  const p = await Articulo.findOne({ where: { uuid } });
  if (!p) throw ApiError.notFound('Artículo no encontrado');
  return p;
}

async function calcularCostoTotal(detalles, manoObra, servicios) {
  let total = 0;
  if (detalles) {
    for (const d of detalles) {
      const costo = Number(d.costoUnitario || 0) * Number(d.cantidad);
      total += costo;
    }
  }
  if (manoObra) {
    for (const m of manoObra) {
      const ct = m.costoTotal !== undefined && m.costoTotal !== null ? Number(m.costoTotal) : Number(m.horas || 0) * Number(m.costoHora || 0);
      total += ct;
    }
  }
  if (servicios) {
    for (const s of servicios) total += Number(s.costo || 0);
  }
  return total;
}

export const ordenMantenimientoService = {
  async list(query, user) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await ordenMantenimientoRepository.findAndCountAll({
      limit,
      offset,
      equipoUuid: query.equipoUuid,
      planUuid: query.planUuid,
      estado: query.estado,
      prioridad: query.prioridad,
      tipo: query.tipo,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
      search: query.search,
      almacenIdsPermitidos: getAlmacenIdsPermitidas(user),
    });
    return { items: rows, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  // `user` opcional: una orden SIN almacén asignado sigue visible para
  // todos (mismo criterio "abierto por defecto" que el resto del scope) —
  // solo se bloquea (404) si tiene un almacén puntual fuera de alcance.
  // Todas las acciones puntuales (update/delete/cerrar) pasan por acá.
  async getByUuid(uuid, user) {
    const orden = await ordenMantenimientoRepository.findByUuid(uuid);
    if (!orden) throw ApiError.notFound('Orden de mantenimiento no encontrada');
    const permitidos = getAlmacenIdsPermitidas(user);
    if (permitidos !== null && orden.almacenId !== null && !permitidos.includes(orden.almacenId)) {
      throw ApiError.notFound('Orden de mantenimiento no encontrada');
    }
    return orden;
  },

  async create(payload, actorId, user) {
    const equipo = await resolveEquipo(payload.equipoUuid);
    const plan = await resolvePlan(payload.planUuid);
    const prog = await resolveProgramacion(payload.programacionUuid);
    const almacen = await resolveAlmacen(payload.almacenUuid);
    if (almacen) assertAlmacenPermitido(user, almacen.id);
    const responsable = await resolveUser(payload.responsableUuid);

    if (plan && plan.equipoId !== equipo.id) throw ApiError.badRequest('El plan no pertenece al equipo');
    if (prog && prog.equipoId !== equipo.id) throw ApiError.badRequest('La programación no pertenece al equipo');

    const costoTotal = await calcularCostoTotal(payload.detalles, payload.manoObra, payload.servicios);

    // Se relee la orden después del commit: dentro de la transacción la consulta (sin `transaction`) no ve los cambios y devolvía null.
    const uuidResultado = await sequelize.transaction(async (t) => {
      const numero = await generarCorrelativo(OrdenMantenimiento, { prefijo: 'OM', transaction: t });
      const orden = await ordenMantenimientoRepository.create(
        {
          numero,
          equipoId: equipo.id,
          planId: plan ? plan.id : null,
          programacionId: prog ? prog.id : null,
          tipo: payload.tipo || 'PREVENTIVO',
          descripcion: payload.descripcion,
          fecha: payload.fecha,
          responsableId: responsable ? responsable.id : null,
          almacenId: almacen ? almacen.id : null,
          estado: payload.estado || 'ABIERTA',
          prioridad: payload.prioridad || 'MEDIA',
          costoTotal,
          observaciones: payload.observaciones || null,
          // Lecturas del equipo al ingreso (el informe del servicio las muestra).
          lecturaKm: equipo.kilometraje,
          lecturaHoras: equipo.horometro,
          usuarioId: actorId,
          createdBy: actorId,
        },
        { transaction: t },
      );
      // Si el plan tiene plantilla de checklist, la orden nace con su checklist copiado.
      if (plan?.plantillaId) await copiarDePlantilla(orden.id, plan.plantillaId, t);

      if (payload.detalles && payload.detalles.length) {
        for (const det of payload.detalles) {
          const articulo = await resolveArticulo(det.articuloUuid);
          const almDet = await resolveAlmacen(det.almacenUuid);
          const costoUnit = Number(det.costoUnitario || articulo.costoCompra || 0);
          const costoTot = costoUnit * Number(det.cantidad);
          await OrdenDetalle.create(
            {
              ordenId: orden.id,
              articuloId: articulo.id,
              cantidad: det.cantidad,
              costoUnitario: costoUnit,
              costoTotal: costoTot,
              almacenId: almDet ? almDet.id : almacen ? almacen.id : null,
              observaciones: det.observaciones || null,
            },
            { transaction: t },
          );
        }
      }

      if (payload.manoObra && payload.manoObra.length) {
        for (const mo of payload.manoObra) {
          const resp = await resolveUser(mo.responsableUuid);
          const costoTot = mo.costoTotal !== undefined && mo.costoTotal !== null ? Number(mo.costoTotal) : Number(mo.horas || 0) * Number(mo.costoHora || 0);
          await OrdenManoObra.create(
            {
              ordenId: orden.id,
              descripcion: mo.descripcion,
              horas: mo.horas || 0,
              costoHora: mo.costoHora || 0,
              costoTotal: costoTot,
              responsableId: resp ? resp.id : null,
              observaciones: mo.observaciones || null,
            },
            { transaction: t },
          );
        }
      }

      if (payload.servicios && payload.servicios.length) {
        for (const serv of payload.servicios) {
          await OrdenServicio.create(
            { ordenId: orden.id, ...(await armarDatosServicio(serv)) },
            { transaction: t },
          );
        }
      }

      return orden.uuid;
    });
    return ordenMantenimientoRepository.findByUuid(uuidResultado);
  },

  async update(uuid, payload, actorId, user) {
    const orden = await this.getByUuid(uuid, user);
    if (orden.estado === 'CERRADA') throw ApiError.badRequest('No se puede editar una orden cerrada');

    let equipoId = orden.equipoId;
    if (payload.equipoUuid) {
      const eq = await resolveEquipo(payload.equipoUuid);
      equipoId = eq.id;
    }
    let planId = orden.planId;
    if (payload.planUuid !== undefined) {
      if (!payload.planUuid) planId = null;
      else {
        const p = await resolvePlan(payload.planUuid);
        if (p.equipoId !== equipoId) throw ApiError.badRequest('El plan no pertenece al equipo');
        planId = p.id;
      }
    }
    let progId = orden.programacionId;
    if (payload.programacionUuid !== undefined) {
      if (!payload.programacionUuid) progId = null;
      else {
        const pr = await resolveProgramacion(payload.programacionUuid);
        if (pr.equipoId !== equipoId) throw ApiError.badRequest('La programación no pertenece al equipo');
        progId = pr.id;
      }
    }
    let almacenId = orden.almacenId;
    if (payload.almacenUuid !== undefined) {
      if (!payload.almacenUuid) almacenId = null;
      else {
        const a = await resolveAlmacen(payload.almacenUuid);
        assertAlmacenPermitido(user, a.id);
        almacenId = a.id;
      }
    }
    let responsableId = orden.responsableId;
    if (payload.responsableUuid !== undefined) {
      if (!payload.responsableUuid) responsableId = null;
      else {
        const u = await resolveUser(payload.responsableUuid);
        responsableId = u.id;
      }
    }

    // Si vienen detalles/manoObra/servicios, recalcular costoTotal.
    // Cuando `payload.detalles` viene con `articuloUuid` (no un costoUnitario
    // ya resuelto), calcularCostoTotal() no sabe resolver el fallback contra
    // el costoCompra del articulo — antes se llamaba igual y su resultado se
    // pisaba enseguida con el cálculo manual de abajo (cálculo doble
    // redundante). Ahora solo se usa calcularCostoTotal() cuando NO cambian
    // los detalles (los que ya tiene la orden ya vienen con costoUnitario
    // guardado), y el cálculo manual (con resolución de articulo) solo
    // cuando sí cambian.
    let costoTotal = Number(orden.costoTotal);
    const shouldRecalc = payload.detalles !== undefined || payload.manoObra !== undefined || payload.servicios !== undefined;
    if (shouldRecalc) {
      if (payload.detalles) {
        let tot = 0;
        for (const d of payload.detalles) {
          const prod = await resolveArticulo(d.articuloUuid);
          const cu = Number(d.costoUnitario ?? prod.costoCompra ?? 0);
          tot += cu * Number(d.cantidad);
        }
        // sumar manoObra y servicios si también vienen
        if (payload.manoObra) for (const m of payload.manoObra) tot += m.costoTotal !== undefined && m.costoTotal !== null ? Number(m.costoTotal) : Number(m.horas||0)*Number(m.costoHora||0);
        if (payload.servicios) for (const s of payload.servicios) tot += Number(s.costo||0);
        // si no vienen manoObra/servicios pero orden ya tiene, sumar existentes
        if (!payload.manoObra && orden.manoObra) for (const m of orden.manoObra) tot += Number(m.costoTotal);
        if (!payload.servicios && orden.servicios) for (const s of orden.servicios) tot += Number(s.costo);
        costoTotal = tot;
      } else {
        costoTotal = await calcularCostoTotal(orden.detalles, payload.manoObra ?? orden.manoObra, payload.servicios ?? orden.servicios);
      }
    }

    // Se relee la orden después del commit: dentro de la transacción la consulta (sin `transaction`) no ve los cambios y devolvía null.
    const uuidResultado = await sequelize.transaction(async (t) => {
      const data = {
        equipoId,
        planId,
        programacionId: progId,
        ...(payload.tipo ? { tipo: payload.tipo } : {}),
        ...(payload.descripcion ? { descripcion: payload.descripcion } : {}),
        ...(payload.fecha ? { fecha: payload.fecha } : {}),
        ...(payload.fechaCierre !== undefined ? { fechaCierre: payload.fechaCierre || null } : {}),
        responsableId,
        almacenId,
        ...(payload.estado ? { estado: payload.estado } : {}),
        ...(payload.prioridad ? { prioridad: payload.prioridad } : {}),
        ...(shouldRecalc ? { costoTotal } : {}),
        ...(payload.observaciones !== undefined ? { observaciones: payload.observaciones || null } : {}),
        updatedBy: actorId,
      };
      await ordenMantenimientoRepository.update(orden, data, { transaction: t });

      if (payload.detalles !== undefined) {
        await OrdenDetalle.destroy({ where: { ordenId: orden.id }, transaction: t });
        if (Array.isArray(payload.detalles) && payload.detalles.length) {
          for (const det of payload.detalles) {
            const articulo = await resolveArticulo(det.articuloUuid);
            const almDet = await resolveAlmacen(det.almacenUuid);
            const costoUnit = Number(det.costoUnitario || articulo.costoCompra || 0);
            await OrdenDetalle.create(
              {
                ordenId: orden.id,
                articuloId: articulo.id,
                cantidad: det.cantidad,
                costoUnitario: costoUnit,
                costoTotal: costoUnit * Number(det.cantidad),
                almacenId: almDet ? almDet.id : almacenId,
                observaciones: det.observaciones || null,
              },
              { transaction: t },
            );
          }
        }
      }
      if (payload.manoObra !== undefined) {
        await OrdenManoObra.destroy({ where: { ordenId: orden.id }, transaction: t });
        if (Array.isArray(payload.manoObra) && payload.manoObra.length) {
          for (const mo of payload.manoObra) {
            const resp = await resolveUser(mo.responsableUuid);
            const costoTot = mo.costoTotal !== undefined && mo.costoTotal !== null ? Number(mo.costoTotal) : Number(mo.horas || 0) * Number(mo.costoHora || 0);
            await OrdenManoObra.create(
              {
                ordenId: orden.id,
                descripcion: mo.descripcion,
                horas: mo.horas || 0,
                costoHora: mo.costoHora || 0,
                costoTotal: costoTot,
                responsableId: resp ? resp.id : null,
                observaciones: mo.observaciones || null,
              },
              { transaction: t },
            );
          }
        }
      }
      if (payload.servicios !== undefined) {
        await OrdenServicio.destroy({ where: { ordenId: orden.id }, transaction: t });
        if (Array.isArray(payload.servicios) && payload.servicios.length) {
          for (const serv of payload.servicios) {
            await OrdenServicio.create(
              { ordenId: orden.id, ...(await armarDatosServicio(serv)) },
              { transaction: t },
            );
          }
        }
      }

      return uuid;
    });
    return ordenMantenimientoRepository.findByUuid(uuidResultado);
  },

  async delete(uuid, actorId, user) {
    const orden = await this.getByUuid(uuid, user);
    if (orden.estado === 'CERRADA') throw ApiError.badRequest('No se puede eliminar una orden cerrada');
    await ordenMantenimientoRepository.softDelete(orden, actorId);
  },

  async cerrar(uuid, payload, actorId, user) {
    const orden = await this.getByUuid(uuid, user);
    if (orden.estado === 'CERRADA') throw ApiError.badRequest('La orden ya está cerrada');
    if (orden.estado === 'CANCELADA') throw ApiError.badRequest('No se puede cerrar una orden cancelada');

    // Al cerrar orden, genera salida de inventario vía movimientoService
    const almacenParaSalidaUuid = payload.almacenUuid || (orden.almacen ? orden.almacen.uuid : null);

    // Se relee la orden después del commit: dentro de la transacción la consulta (sin `transaction`) no ve los cambios y devolvía null.
    const uuidResultado = await sequelize.transaction(async (t) => {
      // Validar stock y generar movimientos de salida para cada detalle de repuesto
      const detalles = await OrdenDetalle.findAll({ where: { ordenId: orden.id }, transaction: t });

      for (const det of detalles) {
        const articulo = await Articulo.findByPk(det.articuloId, { transaction: t });
        const almacenId = det.almacenId || orden.almacenId;
        let almacen = null;
        if (almacenId) {
          almacen = await Almacen.findByPk(almacenId, { transaction: t });
        } else if (almacenParaSalidaUuid) {
          almacen = await Almacen.findOne({ where: { uuid: almacenParaSalidaUuid }, transaction: t });
        }

        if (!almacen) {
          // Si no hay almacén definido, no genera movimiento pero sigue cerrando (log)
          continue;
        }

        // Verificar stock y crear salida usando MovimientoInventario dentro de transacción (via movimientoService pattern)
        const cantidad = Number(det.cantidad);

        // Si la cantidad es 0, skip
        if (cantidad <= 0) continue;

        // El movimientoService.create espera payload con almacenUuid, articuloUuid etc
        // Lo hacemos manualmente aquí para mantener transacción: usar MovimientoInventario.create
        await assertStockSuficiente(almacen.id, articulo.id, cantidad, {
          transaction: t,
          nombreArticulo: articulo.nombre,
          nombreAlmacen: almacen.nombre,
        });

        const costoUnit = Number(det.costoUnitario || articulo.costoCompra || 0);
        const documento = orden.numero;
        await MovimientoInventario.create(
          {
            documento,
            tipo: 'SALIDA',
            fecha: payload.fechaEjecucion || orden.fechaCierre || new Date().toISOString().slice(0, 10),
            almacenId: almacen.id,
            articuloId: articulo.id,
            cantidad,
            cantidadBase: cantidad,
            unidadId: articulo.unidadMedidaId || null,
            costoUnitario: costoUnit,
            costoTotal: costoUnit * cantidad,
            observaciones: `Salida por orden mantenimiento ${orden.numero} - ${orden.descripcion.slice(0, 80)}`,
            usuarioId: actorId,
          },
          { transaction: t },
        );
        await registrarMovimientoEnCache(almacen.id, articulo.id, 'SALIDA', cantidad, t);
      }

      // La programación que originó la orden queda COMPLETADA, y si hay plan con periodicidad por tiempo (días/meses) se agenda la
      // siguiente desde hoy. Las periodicidades por horas/kilómetros/horómetro dependen de lecturas del equipo y se programan a mano.
      // `fechaEjecucion`: el día en que se hizo el mantenimiento (al ejecutar desde un plan o una programación); por defecto, hoy.
      const hoyIso = payload.fechaEjecucion || new Date().toISOString().slice(0, 10);
      // Lectura del tablero al ejecutar un plan por km / horas: queda en la orden y en el historial del equipo, y el ciclo
      // del plan vuelve a empezar desde ella.
      // Lecturas del tablero al terminar el mantenimiento (kilometraje y horómetro): quedan en la orden y en el historial del
      // equipo, y el ciclo de los planes por km / horas vuelve a empezar desde ellas. `lectura` (antiguo) es la del campo del plan.
      const vacio = (v) => v === undefined || v === null || v === '';
      const lecturas = {};
      if (!vacio(payload.lecturaKm)) lecturas.kilometraje = payload.lecturaKm;
      if (!vacio(payload.lecturaHoras)) lecturas.horometro = payload.lecturaHoras;
      if (!vacio(payload.lectura) && orden.planId) {
        const planL = await PlanMantenimiento.findByPk(orden.planId, { transaction: t });
        const campo = planL ? campoDeUnidad(planL.periodicidadUnidad) : null;
        if (campo && lecturas[campo] === undefined) lecturas[campo] = payload.lectura;
      }
      if (Object.keys(lecturas).length) {
        const eq = await Equipo.findByPk(orden.equipoId, { transaction: t });
        const cambios = {};
        for (const [campo, crudo] of Object.entries(lecturas)) {
          const valor = Number(crudo);
          if (!Number.isFinite(valor) || valor < 0) throw ApiError.badRequest('La lectura debe ser un número mayor o igual a 0');
          const actual = eq?.[campo] !== null && eq?.[campo] !== undefined ? Number(eq[campo]) : null;
          if (actual !== null && valor < actual) {
            const nombre = campo === 'kilometraje' ? 'El kilometraje' : 'El horómetro';
            throw ApiError.badRequest(`${nombre} (${valor}) es menor que el último registrado del equipo (${actual}). Revisa el tablero.`);
          }
          cambios[campo] = valor;
        }
        await LecturaEquipo.create(
          {
            equipoId: orden.equipoId,
            fechaHora: new Date(`${hoyIso}T12:00:00-05:00`),
            ...cambios,
            usuarioId: actorId,
            origen: 'WEB',
            nota: `Mantenimiento ${orden.numero}`,
          },
          { transaction: t },
        );
        await eq.update(cambios, { transaction: t });
        await orden.update(
          {
            ...(cambios.kilometraje !== undefined ? { lecturaKm: cambios.kilometraje } : {}),
            ...(cambios.horometro !== undefined ? { lecturaHoras: cambios.horometro } : {}),
          },
          { transaction: t },
        );
      }
      if (orden.programacionId) {
        await ProgramacionMantenimiento.update(
          { estado: 'COMPLETADA', fechaEjecucion: hoyIso, updatedBy: actorId },
          { where: { id: orden.programacionId }, transaction: t },
        );
      }
      if (orden.planId) {
        const plan = await PlanMantenimiento.findByPk(orden.planId, { transaction: t });
        // Planes por km / horas: el ciclo vuelve a empezar desde la lectura actual del equipo.
        if (plan && plan.estado && esPlanPorLectura(plan.periodicidadUnidad)) await reiniciarCicloLectura(plan, orden.equipoId, t);
        if (plan && ['DIAS', 'MESES'].includes(plan.periodicidadUnidad)) await plan.update({ fechaUltimo: hoyIso }, { transaction: t });
        if (plan && plan.estado && ['DIAS', 'MESES'].includes(plan.periodicidadUnidad)) {
          const siguiente = new Date(`${hoyIso}T12:00:00`);
          if (plan.periodicidadUnidad === 'DIAS') siguiente.setDate(siguiente.getDate() + Number(plan.periodicidadValor));
          else siguiente.setMonth(siguiente.getMonth() + Number(plan.periodicidadValor));
          const yaProgramada = await ProgramacionMantenimiento.findOne({
            where: { planId: plan.id, estado: ['PENDIENTE', 'PROGRAMADA'] },
            transaction: t,
          });
          if (!yaProgramada) {
            await ProgramacionMantenimiento.create(
              {
                planId: plan.id,
                equipoId: orden.equipoId,
                fechaProgramada: siguiente.toISOString().slice(0, 10),
                estado: 'PROGRAMADA',
                prioridad: orden.prioridad || 'MEDIA',
                observaciones: `Generada al cerrar la orden ${orden.numero}`,
                createdBy: actorId,
              },
              { transaction: t },
            );
          }
        }
      }
      // Si el equipo estaba en mantenimiento, vuelve a operativo.
      const equipo = await Equipo.findByPk(orden.equipoId, { transaction: t });
      if (equipo && equipo.estado === 'MANTENIMIENTO') await equipo.update({ estado: 'OPERATIVO', updatedBy: actorId }, { transaction: t });

      // Actualizar orden a CERRADA
      await orden.update(
        {
          estado: 'CERRADA',
          fechaCierre: hoyIso,
          observaciones: payload.observaciones ? `${orden.observaciones || ''}\n${payload.observaciones}`.trim() : orden.observaciones,
          updatedBy: actorId,
        },
        { transaction: t },
      );

      return uuid;
    });
    return ordenMantenimientoRepository.findByUuid(uuidResultado);
  },
};

export default ordenMantenimientoService;

import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { createHash } from 'node:crypto';
import { Finca, Lote, Semana, MotivoRepique, MotivoRecuse, User, FincaSemanaLiquidacion, RacimoCargue, RacimoMovimiento } from '../../database/associations.js';
import { racimoMovimientoRepository } from '../../repositories/agricola/racimoMovimiento.repository.js';
import { semanaRepository } from '../../repositories/agricola/semana.repository.js';
import { hectareasPorFincaYSemana } from './dashboard.service.js';
import { cargarClasificador } from './loteManejo.service.js';
import { calcularColorSemana } from '../../utils/semanaColor.js';
import { parseBulkFile } from '../../utils/bulkFileParser.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { logger } from '../../utils/logger.js';
import { bulkProgress } from '../../utils/bulkProgress.js';
import { bulkValidationCache } from '../../utils/bulkValidationCache.js';
import { getFincaIdsPermitidas, assertFincaPermitida, expandirFincaIds } from '../../utils/fincaScope.js';
import { ROLES } from '../../constants/roles.constants.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';

// Además del Administrador (que se salta toda restricción), un usuario con
// este permiso puntual también puede crear/eliminar movimientos de semanas
// anteriores a la última registrada en una finca, sin heredar el resto de
// los poderes de Administrador.
const puedeIgnorarRestriccionSemana = (user) =>
  (user?.roles || []).includes(ROLES.ADMINISTRADOR) ||
  (user?.permissions || []).includes(PERMISSIONS.RACIMO_MOVIMIENTO_EDITAR_HISTORICO);

// Igual que puedeIgnorarRestriccionSemana: no solo Administrador, cualquier
// rol al que se le haya asignado este permiso puntual (desde Roles →
// Permisos) puede confirmar que un movimiento deje el saldo de una cohorte
// en negativo. Se usa tanto en el registro manual (crearMovimientosEnLote)
// como en el cargue masivo por archivo (bulkCreateMovimientos).
export const puedeForzarSaldoNegativo = (user) =>
  (user?.roles || []).includes(ROLES.ADMINISTRADOR) ||
  (user?.permissions || []).includes(PERMISSIONS.RACIMO_MOVIMIENTO_FORZAR_SALDO_NEGATIVO);

// Mismo criterio que los anteriores: solo Administrador o quien tenga este
// permiso puntual puede registrar un "ajuste" — un movimiento del mismo
// tipo (EMBOLSE/REPIQUE/RECUSE/PROCESADO) con cantidad negativa que corrige
// uno anterior sin borrarlo (ver crearMovimientosEnLote).
export const puedeAjustar = (user) =>
  (user?.roles || []).includes(ROLES.ADMINISTRADOR) ||
  (user?.permissions || []).includes(PERMISSIONS.RACIMO_MOVIMIENTO_AJUSTAR);

// La liquidación reemplaza la vieja restricción por fecha: un usuario normal
// puede escribir en cualquier semana de la finca que NO esté liquidada
// (vieja o nueva) — Administrador/editar_historico se saltea esto siempre.
async function assertSemanaNoLiquidada(fincaId, semanaId, user) {
  if (puedeIgnorarRestriccionSemana(user)) return;
  const liquidada = await FincaSemanaLiquidacion.findOne({ where: { fincaId, semanaId } });
  if (liquidada) {
    throw ApiError.forbidden(
      'Esta semana ya fue liquidada para esta finca. Un administrador debe reabrirla antes de poder registrar o eliminar movimientos.',
    );
  }
}

// Si se va a escribir en una semana MÁS NUEVA que la última usada en la
// finca, y esa última semana todavía no está liquidada, hay que liquidarla
// antes de avanzar (flujo secuencial, una semana abierta a la vez).
// Devuelve la semana que falta liquidar, o null si se puede continuar.
async function semanaQueFaltaLiquidar(fincaId, semanaRegistro, user) {
  if (puedeIgnorarRestriccionSemana(user)) return null;
  const ultimaPorFinca = await racimoMovimientoRepository.getUltimaSemanaRegistroPorFinca([fincaId]);
  const ultima = ultimaPorFinca.get(fincaId);
  if (!ultima || semanaRegistro.fechaInicio <= ultima.fechaInicio) return null;
  const liquidada = await FincaSemanaLiquidacion.findOne({ where: { fincaId, semanaId: ultima.id } });
  return liquidada ? null : ultima;
}

// Fincas con caja nacional obligatoria: no pueden registrar racimos de una semana posterior a la última con registros si esa última semana
// no tiene caja nacional registrada.
async function assertCajaNacionalSemanaAnterior(finca, semanaRegistro, user) {
  if (!finca.requiereCajaNacional || puedeIgnorarRestriccionSemana(user)) return;
  const ultima = (await racimoMovimientoRepository.getUltimaSemanaRegistroPorFinca([finca.id])).get(finca.id);
  if (!ultima || semanaRegistro.fechaInicio <= ultima.fechaInicio) return;
  const [fila] = await sequelize.query(
    'SELECT 1 AS hay FROM registros_caja_nacional WHERE finca_id = :f AND semana_id = :s LIMIT 1',
    { replacements: { f: finca.id, s: ultima.id }, type: sequelize.QueryTypes.SELECT },
  );
  if (fila) return;
  throw ApiError.badRequest(
    `La finca ${finca.nombre} debe registrar la caja nacional de la semana ${ultima.codigo} antes de pasar a la semana siguiente (Fincas → Caja nacional).`,
    [{ codigo: 'CAJA_NACIONAL_PENDIENTE', semanaCodigo: ultima.codigo }],
  );
}

const TIPOS_VALIDOS = ['EMBOLSE', 'REPIQUE', 'RECUSE', 'PROCESADO'];

// Un lote sin área en producción (0 ha) no puede embolsar: el área en producción es la que tiene racimos embolsados. Se exige actualizarla antes
// de registrar el embolse (la pantalla de embolse ofrece hacerlo ahí mismo). Se mira el área vigente a la semana del embolse (último registro
// hasta esa semana). No aplica a ajustes ni al cargue masivo histórico.
class AreaProduccionCeroError extends Error {
  constructor(lote) {
    super(`El lote ${lote.nombre} no tiene área en producción (0 ha): actualízala antes de registrar el embolse. Un lote solo puede embolsar si tiene área en producción.`);
    this.lote = lote;
  }
}

async function assertAreaEnProduccion(lote, semanaEmbolse) {
  const [fila] = await sequelize.query(
    `SELECT ap.area AS area
       FROM lote_area_produccion ap
       LEFT JOIN semanas s ON s.id = ap.semana_id
      WHERE ap.lote_id = :loteId AND COALESCE(s.fecha_inicio, ap.fecha_registro) <= :fecha
      ORDER BY COALESCE(s.fecha_inicio, ap.fecha_registro) DESC, ap.id DESC
      LIMIT 1`,
    { replacements: { loteId: lote.id, fecha: String(semanaEmbolse.fechaInicio).slice(0, 10) }, type: QueryTypes.SELECT },
  );
  if (!fila || !(Number(fila.area) > 0)) throw new AreaProduccionCeroError(lote);
}

const errorAreaCero = (e, prefijo = '') =>
  ApiError.badRequest(`${prefijo}${e.message}`, [{ codigo: 'AREA_PRODUCCION_CERO', loteUuid: e.lote.uuid, loteNombre: e.lote.nombre }]);

// Un racimo no se puede cortar/procesar (ni recusar en el corte) antes de
// esta edad — pedido explícito del negocio. No aplica a EMBOLSE/REPIQUE (no
// son "corte") ni a un ajuste (es una corrección retroactiva, no un registro
// nuevo de corte).
const EDAD_MINIMA_CORTE_SEMANAS = 8;

// Tope de filas por cargue masivo — ver comentario en bulkCreateMovimientos.
const MAX_FILAS_BULK = 15000;

const findFincaByUuidOrFail = async (uuid) => {
  const finca = await Finca.findOne({ where: { uuid } });
  if (!finca) throw ApiError.notFound('Finca no encontrada');
  return finca;
};

const findLoteByUuidOrFail = async (uuid) => {
  const lote = await Lote.findOne({ where: { uuid } });
  if (!lote) throw ApiError.notFound('Lote no encontrado');
  return lote;
};

const findSemanaByUuidOrFail = async (uuid) => {
  const semana = await Semana.findOne({ where: { uuid } });
  if (!semana) throw ApiError.notFound('Semana no encontrada');
  return semana;
};

// Semana siguiente (fechaInicio + 7 días): la cinta con la que se registra un embolse prematuro.
const semanaSiguienteOrFail = async (semana) => {
  const d = new Date(`${String(semana.fechaInicio).slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  const siguiente = await Semana.findOne({ where: { fechaInicio: d.toISOString().slice(0, 10) } });
  if (!siguiente) throw new Error(`No existe en el calendario la semana siguiente a ${semana.codigo} (necesaria para el embolse prematuro)`);
  return siguiente;
};

const findUsuarioByUuidOrFail = async (uuid) => {
  const usuario = await User.findOne({ where: { uuid } });
  if (!usuario) throw ApiError.notFound('Usuario no encontrado');
  return usuario;
};

const findMotivoRepiqueByUuidOrFail = async (uuid) => {
  const motivo = await MotivoRepique.findOne({ where: { uuid } });
  if (!motivo) throw ApiError.notFound('Motivo de repique no encontrado');
  return motivo;
};

const findMotivoRecuseByUuidOrFail = async (uuid) => {
  const motivo = await MotivoRecuse.findOne({ where: { uuid } });
  if (!motivo) throw ApiError.notFound('Motivo de recuse no encontrado');
  return motivo;
};

// Valida coherencia tipo <-> motivo: EMBOLSE y PROCESADO no llevan motivo;
// REPIQUE exige motivo de repique; RECUSE exige motivo de recuse.
async function resolveMotivos(tipo, payload) {
  if (tipo === 'REPIQUE') {
    if (!payload.motivoRepiqueUuid) throw ApiError.badRequest('El repique requiere un motivo de repique');
    if (payload.motivoRecuseUuid) throw ApiError.badRequest('Un repique no lleva motivo de recuse');
    return { motivoRepiqueId: (await findMotivoRepiqueByUuidOrFail(payload.motivoRepiqueUuid)).id, motivoRecuseId: null };
  }
  if (tipo === 'RECUSE') {
    if (!payload.motivoRecuseUuid) throw ApiError.badRequest('El recuse requiere un motivo de recuse');
    if (payload.motivoRepiqueUuid) throw ApiError.badRequest('Un recuse no lleva motivo de repique');
    return { motivoRepiqueId: null, motivoRecuseId: (await findMotivoRecuseByUuidOrFail(payload.motivoRecuseUuid)).id };
  }
  if (payload.motivoRepiqueUuid || payload.motivoRecuseUuid) {
    throw ApiError.badRequest(`${tipo} no admite motivo de repique ni de recuse`);
  }
  return { motivoRepiqueId: null, motivoRecuseId: null };
}

export const racimoMovimientoService = {
  async listMovimientos(query, user) {
    const { page, limit, offset } = getPagination(query);

    const fincaId = query.fincaUuid ? (await findFincaByUuidOrFail(query.fincaUuid)).id : undefined;
    if (fincaId) assertFincaPermitida(user, fincaId);
    // Si pidió una finca puntual, se expande a su Grupo de Finca (ver
    // utils/fincaScope.js); si no, se usa el alcance normal del usuario.
    const fincaIds = fincaId ? await expandirFincaIds([fincaId]) : getFincaIdsPermitidas(user);
    const loteId = query.loteUuid ? (await findLoteByUuidOrFail(query.loteUuid)).id : undefined;
    const semanaEmbolseId = query.semanaEmbolseUuid
      ? (await findSemanaByUuidOrFail(query.semanaEmbolseUuid)).id
      : undefined;
    const semanaRegistroId = query.semanaRegistroUuid
      ? (await findSemanaByUuidOrFail(query.semanaRegistroUuid)).id
      : undefined;
    const usuarioId = query.usuarioUuid ? (await findUsuarioByUuidOrFail(query.usuarioUuid)).id : undefined;

    // Rango de semanas de registro: filtra por el campo `semanaRegistroId`
    // guardado en cada movimiento (no por su `fecha` real) — un movimiento
    // puede tener una fecha que cae en otra semana calendario que la semana
    // de registro que se le asignó (ej. cargues masivos donde la semana de
    // registro se dejó igual a la de embolse), así que filtrar por fecha
    // podía traer/perder filas que no coinciden con lo que se ve en la
    // columna "Semana Registro" de la tabla.
    let fechaDesde = query.fechaDesde;
    let fechaHasta = query.fechaHasta;
    let semanaRegistroIds;
    if (query.semanaRegistroDesdeUuid && query.semanaRegistroHastaUuid) {
      const [semanaDesde, semanaHasta] = await Promise.all([
        findSemanaByUuidOrFail(query.semanaRegistroDesdeUuid),
        findSemanaByUuidOrFail(query.semanaRegistroHastaUuid),
      ]);
      const semanas = await semanaRepository.findEntreSemanas(semanaDesde, semanaHasta);
      semanaRegistroIds = semanas.map((s) => s.id);
    } else {
      if (query.semanaRegistroDesdeUuid) {
        fechaDesde = (await findSemanaByUuidOrFail(query.semanaRegistroDesdeUuid)).fechaInicio;
      }
      if (query.semanaRegistroHastaUuid) {
        fechaHasta = (await findSemanaByUuidOrFail(query.semanaRegistroHastaUuid)).fechaFin;
      }
    }

    const { rows, count } = await racimoMovimientoRepository.findAndCountAll({
      limit,
      offset,
      fincaIds,
      loteId,
      semanaEmbolseId,
      semanaRegistroId,
      semanaRegistroIds,
      usuarioId,
      tipo: query.tipo,
      fechaDesde,
      fechaHasta,
    });

    // Le marca a cada fila si es "histórica" (de una semana anterior a la
    // última registrada en su finca) — usa exactamente la misma fuente que
    // create/deleteMovimiento (getUltimaSemanaRegistroPorFinca), para que el
    // frontend pueda ocultar el botón de eliminar en esas filas sin tener
    // que adivinar o duplicar la regla. `puedeEliminarHistorico` le dice al
    // frontend si igual puede actuar sobre esas filas (Administrador o con
    // el permiso puntual), para no ocultarlas de más.
    const fincaIdsDeFilas = [...new Set(rows.map((r) => r.fincaId))];
    const ultimaPorFinca = await racimoMovimientoRepository.getUltimaSemanaRegistroPorFinca(fincaIdsDeFilas);
    const items = rows.map((r) => {
      const ultima = ultimaPorFinca.get(r.fincaId);
      const esHistorico = Boolean(ultima && r.semanaRegistro?.fechaInicio < ultima.fechaInicio);
      return { ...r.toJSON(), esHistorico };
    });

    return {
      items,
      meta: {
        ...buildPaginationMeta({ page, limit, total: count }),
        puedeEliminarHistorico: puedeIgnorarRestriccionSemana(user),
      },
    };
  },

  async exportMovimientosToExcel(query, user) {
    const { default: XLSX } = await import('xlsx');

    const tieneFiltroSemanaRegistro = query.semanaRegistroDesdeUuid && query.semanaRegistroHastaUuid;
    const tieneFiltroSemanaEmbolse = !!query.semanaEmbolseUuid;
    if (!tieneFiltroSemanaRegistro && !tieneFiltroSemanaEmbolse) {
      throw ApiError.badRequest('Debe filtrar por rango de semana de registro o por semana de embolse para exportar');
    }

    const fincaId = query.fincaUuid ? (await findFincaByUuidOrFail(query.fincaUuid)).id : undefined;
    if (fincaId) assertFincaPermitida(user, fincaId);
    const loteId = query.loteUuid ? (await findLoteByUuidOrFail(query.loteUuid)).id : undefined;
    const semanaEmbolseId = query.semanaEmbolseUuid
      ? (await findSemanaByUuidOrFail(query.semanaEmbolseUuid)).id
      : undefined;
    const usuarioId = query.usuarioUuid ? (await findUsuarioByUuidOrFail(query.usuarioUuid)).id : undefined;

    // Mismo criterio que listMovimientos: filtra por `semanaRegistroId`
    // guardado, no por la `fecha` real del movimiento (ver comentario ahí).
    let fechaDesde = query.fechaDesde;
    let fechaHasta = query.fechaHasta;
    let semanaRegistroIds;
    if (query.semanaRegistroDesdeUuid && query.semanaRegistroHastaUuid) {
      const [semanaDesde, semanaHasta] = await Promise.all([
        findSemanaByUuidOrFail(query.semanaRegistroDesdeUuid),
        findSemanaByUuidOrFail(query.semanaRegistroHastaUuid),
      ]);
      const semanas = await semanaRepository.findEntreSemanas(semanaDesde, semanaHasta);
      semanaRegistroIds = semanas.map((s) => s.id);
    } else {
      if (query.semanaRegistroDesdeUuid) {
        fechaDesde = (await findSemanaByUuidOrFail(query.semanaRegistroDesdeUuid)).fechaInicio;
      }
      if (query.semanaRegistroHastaUuid) {
        fechaHasta = (await findSemanaByUuidOrFail(query.semanaRegistroHastaUuid)).fechaFin;
      }
    }

    const rows = await racimoMovimientoRepository.findAllForExport({
      fincaId, fincaIds: getFincaIdsPermitidas(user), loteId, semanaEmbolseId,
      semanaRegistroIds, usuarioId, tipo: query.tipo, fechaDesde, fechaHasta,
    });

    const FILAS_POR_HOJA = 50000;
    const wb = XLSX.utils.book_new();

    for (let i = 0; i < rows.length; i += FILAS_POR_HOJA) {
      const bloque = rows.slice(i, i + FILAS_POR_HOJA);
      const datos = bloque.map((r) => ({
        Fecha: r.fecha ? new Date(r.fecha).toLocaleDateString('es-CR') : '',
        'Semana Registro': r.semanaRegistro?.codigo || '',
        'Semana Embolse': r.semanaEmbolse?.codigo || '',
        Cinta: r.semanaEmbolse?.color || '',
        Finca: r.finca?.nombre || '',
        Lote: r.lote?.nombre || '',
        Tipo: r.tipo || '',
        Motivo: r.motivoRepique?.nombre || r.motivoRecuse?.nombre || '',
        Cantidad: r.tipo === 'EMBOLSE' ? r.cantidad : -(r.cantidad || 0),
        Usuario: r.creadoPor?.usuario || 'Sistema',
      }));
      const ws = XLSX.utils.json_to_sheet(datos);
      const nombreHoja = rows.length <= FILAS_POR_HOJA ? 'Movimientos' : `Movimientos ${i / FILAS_POR_HOJA + 1}`;
      XLSX.utils.book_append_sheet(wb, ws, nombreHoja);
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    return buffer;
  },

  // Reporte semanal para cargar en el sistema externo: una hoja por tipo de
  // movimiento (Embolse/Repique/Recuse/Procesado), con las columnas exactas
  // que espera esa plantilla. Se agrupa por cohorte (finca + lote + semana
  // de embolse + motivo) sumando cantidad — el formato destino no distingue
  // movimientos individuales del mismo día, solo el total por novedad.
  async exportReporteSemanal(query, user) {
    const { default: XLSX } = await import('xlsx');

    const semana = await findSemanaByUuidOrFail(query.semanaUuid);
    const tipo = query.tipo;

    // Opcional: SOLO la finca elegida (sin las demás de su grupo: el archivo es por finca).
    let fincaIds = getFincaIdsPermitidas(user);
    if (query.fincaUuid) {
      const finca = await findFincaByUuidOrFail(query.fincaUuid);
      assertFincaPermitida(user, finca.id);
      fincaIds = [finca.id];
    }
    const rows = await racimoMovimientoRepository.findAllForExport({
      semanaRegistroId: semana.id,
      tipo,
      fincaIds,
    });

    const pad2 = (v) => String(v ?? '').trim().padStart(2, '0');
    const MS_POR_SEMANA = 7 * 24 * 60 * 60 * 1000;

    const grupos = new Map();
    for (const r of rows) {
      const motivoId = r.motivoRepiqueId || r.motivoRecuseId || null;
      const key = `${r.fincaId}-${r.loteId}-${r.semanaEmbolseId}-${motivoId}`;
      if (!grupos.has(key)) {
        grupos.set(key, {
          finca: r.finca,
          lote: r.lote,
          semanaEmbolse: r.semanaEmbolse,
          motivo: r.motivoRepique || r.motivoRecuse || null,
          cantidad: 0,
        });
      }
      grupos.get(key).cantidad += r.cantidad;
    }

    const columnas =
      tipo === 'EMBOLSE'
        ? ['Semana', 'Año', 'Finca', 'Lote', 'Cantidad']
        : tipo === 'PROCESADO'
          ? ['Semana', 'Año', 'Finca', 'Lote', 'Edad', 'Cantidad']
          : ['Semana', 'Año', 'Finca', 'Lote', 'Edad', 'Novedad', 'Cantidad'];

    const datos = [...grupos.values()].map((g) => {
      // Embolse: semana y año de la cinta (semana de embolse). En un embolse prematuro es la semana
      // siguiente a la de registro. Los demás tipos llevan la semana de registro (la descargada).
      const semanaFila = tipo === 'EMBOLSE' && g.semanaEmbolse ? g.semanaEmbolse : semana;
      const fila = {
        Semana: pad2(semanaFila.numeroSemana),
        Año: semanaFila.anio,
        Finca: g.finca?.codigo || '',
        // A diferencia de Semana/Edad, el Lote va sin cero a la izquierda
        // (pedido explícito — antes también se le pedía con cero).
        Lote: String(g.lote?.nombre ?? '').trim(),
      };
      if (tipo !== 'EMBOLSE') {
        const semanasTranscurridas = Math.round(
          (new Date(semana.fechaInicio) - new Date(g.semanaEmbolse.fechaInicio)) / MS_POR_SEMANA,
        );
        fila.Edad = pad2(semanasTranscurridas + 1);
      }
      if (tipo === 'REPIQUE' || tipo === 'RECUSE') {
        fila.Novedad = g.motivo?.codigoExterno || '';
      }
      fila.Cantidad = g.cantidad;
      return fila;
    });

    const ws =
      datos.length > 0 ? XLSX.utils.json_to_sheet(datos, { header: columnas }) : XLSX.utils.aoa_to_sheet([columnas]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  async getMovimientoByUuid(uuid, user) {
    const movimiento = await racimoMovimientoRepository.findByUuid(uuid);
    if (!movimiento) throw ApiError.notFound('Movimiento de racimos no encontrado');
    const permitidas = getFincaIdsPermitidas(user);
    if (permitidas !== null && !permitidas.includes(movimiento.fincaId)) {
      throw ApiError.notFound('Movimiento de racimos no encontrado');
    }
    return movimiento;
  },

  // Resumen de una cohorte puntual (finca + lote + semana de embolse):
  // totales por tipo y saldo disponible, para mostrar antes de registrar
  // un nuevo movimiento sobre esa cohorte.
  async getResumenCohorte(query, user) {
    const finca = await findFincaByUuidOrFail(query.fincaUuid);
    assertFincaPermitida(user, finca.id);
    const lote = await findLoteByUuidOrFail(query.loteUuid);
    const semanaEmbolse = await findSemanaByUuidOrFail(query.semanaEmbolseUuid);

    const resumen = await racimoMovimientoRepository.getResumenCohorte({
      fincaId: finca.id,
      loteId: lote.id,
      semanaEmbolseId: semanaEmbolse.id,
    });

    return {
      semanaEmbolse: {
        uuid: semanaEmbolse.uuid,
        codigo: semanaEmbolse.codigo,
        color: semanaEmbolse.color,
        fechaInicio: semanaEmbolse.fechaInicio,
      },
      ...resumen,
    };
  },

  async createMovimiento(payload, actorId, user) {
    const finca = await findFincaByUuidOrFail(payload.fincaUuid);
    assertFincaPermitida(user, finca.id);
    const lote = await findLoteByUuidOrFail(payload.loteUuid);
    const semanaEmbolse = await findSemanaByUuidOrFail(payload.semanaEmbolseUuid);
    const semanaRegistro = payload.semanaRegistroUuid
      ? await findSemanaByUuidOrFail(payload.semanaRegistroUuid)
      : semanaEmbolse;

    const { motivoRepiqueId, motivoRecuseId } = await resolveMotivos(payload.tipo, payload);

    const semanaPendiente = await semanaQueFaltaLiquidar(finca.id, semanaRegistro, user);
    if (semanaPendiente) {
      return { requiereLiquidarSemana: { uuid: semanaPendiente.uuid, codigo: semanaPendiente.codigo }, movimiento: null };
    }
    await assertSemanaNoLiquidada(finca.id, semanaRegistro.id, user);
    await assertCajaNacionalSemanaAnterior(finca, semanaRegistro, user);

    if (payload.tipo === 'EMBOLSE') {
      try {
        await assertAreaEnProduccion(lote, semanaEmbolse);
      } catch (e) {
        if (e instanceof AreaProduccionCeroError) throw errorAreaCero(e);
        throw e;
      }
    }

    if (payload.tipo !== 'EMBOLSE') {
      const saldo = await racimoMovimientoRepository.getSaldoCohorte({
        fincaId: finca.id,
        loteId: lote.id,
        semanaEmbolseId: semanaEmbolse.id,
      });
      if (payload.cantidad > saldo) {
        throw ApiError.badRequest(
          `La cantidad (${payload.cantidad}) supera el saldo disponible de esa cohorte (${saldo})`,
        );
      }
    }

    const movimiento = await sequelize.transaction((transaction) =>
      racimoMovimientoRepository.create(
        {
          fincaId: finca.id,
          loteId: lote.id,
          semanaEmbolseId: semanaEmbolse.id,
          semanaRegistroId: semanaRegistro.id,
          tipo: payload.tipo,
          motivoRepiqueId,
          motivoRecuseId,
          cantidad: payload.cantidad,
          fecha: payload.fecha,
          observacion: payload.observacion,
          createdBy: actorId,
        },
        { transaction },
      ),
    );
    return { requiereLiquidarSemana: null, movimiento };
  },

  // Registra varias líneas de una sola vez (usado por las pantallas
  // "Registrar Embolse/Repiques/Corte", que arman varias filas antes de
  // guardar) en UNA sola transacción: si cualquier línea falla la
  // validación, no se escribe NINGUNA — a diferencia de mandar un POST por
  // fila desde el frontend (como se hacía antes), que podía dejar las
  // primeras filas ya guardadas y solo la fila que falló sin guardar, sin
  // forma clara de saber cuáles quedaron a medias.
  //
  // `movimientos` comparte fincaUuid/semanaRegistroUuid/fecha (vienen una
  // sola vez de la sección "Información principal" del formulario) y cada
  // línea trae lo propio: tipo, loteUuid, semanaEmbolseUuid, motivo,
  // cantidad — el tipo va por línea (no compartido) porque la pantalla
  // "Registrar Corte" mezcla PROCESADO y RECUSE en un mismo envío y ambos
  // deben quedar en la misma transacción todo-o-nada.
  // El saldo se valida de forma acumulada dentro del mismo lote: si dos
  // líneas afectan la misma cohorte (finca+lote+semana de embolse), la
  // segunda ve el saldo ya descontado por la primera, no el de la base
  // antes de procesar el lote.
  async crearMovimientosEnLote(payload, actorId, user) {
    const { fincaUuid, semanaRegistroUuid, fecha, movimientos, forzarSaldoNegativo = false } = payload;
    if (!Array.isArray(movimientos) || movimientos.length === 0) {
      throw ApiError.badRequest('Debes incluir al menos una línea');
    }

    const finca = await findFincaByUuidOrFail(fincaUuid);
    assertFincaPermitida(user, finca.id);
    const semanaRegistro = await findSemanaByUuidOrFail(semanaRegistroUuid);

    const semanaPendiente = await semanaQueFaltaLiquidar(finca.id, semanaRegistro, user);
    if (semanaPendiente) {
      return {
        requiereLiquidarSemana: { uuid: semanaPendiente.uuid, codigo: semanaPendiente.codigo },
        requiereConfirmacion: false,
        advertencias: [],
        movimientos: [],
      };
    }
    await assertSemanaNoLiquidada(finca.id, semanaRegistro.id, user);
    await assertCajaNacionalSemanaAnterior(finca, semanaRegistro, user);

    // Si el usuario tiene el permiso de forzar saldo negativo, una línea que
    // supera el saldo disponible no bloquea de una: se junta como
    // advertencia y, si no vino `forzarSaldoNegativo=true` en el payload, se
    // devuelve la lista de advertencias SIN insertar nada para que el
    // frontend le muestre al usuario qué quedaría en negativo y le pida
    // confirmar. Si confirma, reenvía el mismo payload con
    // `forzarSaldoNegativo=true` y ahí sí se inserta todo. Quien no tiene el
    // permiso sigue viendo el bloqueo duro de siempre.
    const puedeForzar = puedeForzarSaldoNegativo(user);
    const saldoBDCache = new Map();
    const saldoSimulado = new Map();
    const filasParaCrear = [];
    const advertencias = [];

    for (let i = 0; i < movimientos.length; i++) {
      const m = movimientos[i];
      const nro = i + 1;
      try {
        if (!TIPOS_VALIDOS.includes(m.tipo)) {
          throw new Error(`Tipo inválido '${m.tipo}'`);
        }
        const lote = await findLoteByUuidOrFail(m.loteUuid);
        let semanaEmbolse = await findSemanaByUuidOrFail(m.semanaEmbolseUuid);
        const prematuro = m.prematuro === true && m.tipo === 'EMBOLSE';
        if (prematuro) semanaEmbolse = await semanaSiguienteOrFail(semanaEmbolse);
        const { motivoRepiqueId, motivoRecuseId } = await resolveMotivos(m.tipo, m);

        const esAjuste = m.esAjuste === true;
        if (esAjuste && !puedeAjustar(user)) {
          throw new Error('No tienes permiso para registrar ajustes');
        }
        if (m.tipo === 'EMBOLSE' && !esAjuste) await assertAreaEnProduccion(lote, semanaEmbolse);

        if ((m.tipo === 'PROCESADO' || m.tipo === 'RECUSE') && !esAjuste) {
          const edadSemanas = Math.round(
            (new Date(semanaRegistro.fechaInicio) - new Date(semanaEmbolse.fechaInicio)) / (7 * 86400000),
          ) + 1;
          if (edadSemanas < EDAD_MINIMA_CORTE_SEMANAS) {
            throw new Error(
              `El racimo tiene ${edadSemanas} semana(s) de edad — no se puede registrar el corte antes de las ${EDAD_MINIMA_CORTE_SEMANAS} semanas`,
            );
          }
        }

        if (esAjuste) {
          if (!Number.isInteger(m.cantidad) || m.cantidad === 0) {
            throw new Error('La cantidad del ajuste debe ser un número entero distinto de 0');
          }
        } else if (!Number.isInteger(m.cantidad) || m.cantidad <= 0) {
          throw new Error('La cantidad debe ser un número entero mayor que 0');
        }

        // Contribución firmada de la línea al saldo disponible de la
        // cohorte: EMBOLSE suma, el resto resta (mismo signo que usa
        // getSaldoCohorte). Una línea normal solo se valida contra el saldo
        // cuando resta (tipo !== EMBOLSE); un ajuste se valida SIEMPRE,
        // incluso en EMBOLSE, porque su cantidad negativa también puede
        // restar del saldo disponible (ver plan: ejemplo con PROCESADO).
        const contribucion = m.tipo === 'EMBOLSE' ? m.cantidad : -m.cantidad;
        if (esAjuste || m.tipo !== 'EMBOLSE') {
          const cohorteKey = `${lote.id}-${semanaEmbolse.id}`;
          if (!saldoBDCache.has(cohorteKey)) {
            saldoBDCache.set(
              cohorteKey,
              await racimoMovimientoRepository.getSaldoCohorte({
                fincaId: finca.id,
                loteId: lote.id,
                semanaEmbolseId: semanaEmbolse.id,
              }),
            );
          }
          const saldoDisponible = saldoBDCache.get(cohorteKey) + (saldoSimulado.get(cohorteKey) || 0);
          const saldoResultante = saldoDisponible + contribucion;
          if (contribucion < 0 && saldoResultante < 0) {
            if (!puedeForzar) {
              throw new Error(`La cantidad (${m.cantidad}) supera el saldo disponible de esa cohorte (${saldoDisponible})`);
            }
            advertencias.push({
              linea: nro,
              mensaje: `Línea ${nro}: la cantidad (${m.cantidad}) supera el saldo disponible de esa cohorte (${saldoDisponible}) y quedará en negativo`,
            });
          }
          saldoSimulado.set(cohorteKey, (saldoSimulado.get(cohorteKey) || 0) + contribucion);
        }

        filasParaCrear.push({
          fincaId: finca.id,
          loteId: lote.id,
          semanaEmbolseId: semanaEmbolse.id,
          semanaRegistroId: semanaRegistro.id,
          tipo: m.tipo,
          motivoRepiqueId,
          motivoRecuseId,
          cantidad: m.cantidad,
          fecha,
          observacion: m.observacion,
          esAjuste,
          prematuro,
          createdBy: actorId,
        });
      } catch (error) {
        if (error instanceof AreaProduccionCeroError) throw errorAreaCero(error, `Línea ${nro}: `);
        throw ApiError.badRequest(`Línea ${nro}: ${error.message}`);
      }
    }

    if (advertencias.length > 0 && !forzarSaldoNegativo) {
      return { requiereConfirmacion: true, advertencias, movimientos: [] };
    }

    const creados = await sequelize.transaction(async (transaction) => {
      const filas = [];
      for (const fila of filasParaCrear) {
        filas.push(await racimoMovimientoRepository.create(fila, { transaction }));
      }
      return filas;
    });

    return { requiereConfirmacion: false, advertencias, movimientos: creados };
  },

  // Cargue masivo de movimientos históricos desde un .csv/.xlsx. Columnas
  // esperadas: fincaCodigo, loteCodigo, tipo, semanaEmbolseCodigo,
  // semanaRegistroCodigo (opcional, por defecto = semanaEmbolseCodigo),
  // motivo (nombre, requerido para REPIQUE/RECUSE), cantidad, fecha,
  // observacion (opcional).
  //
  // Modos:
  //   dryRun=true  → solo valida, no escribe, devuelve errores si hay
  //   dryRun=false → valida + inserta (cada fila se auto-commitea)
  //   auto         → valida primero; si todo ok, inserta todo en una sola
  //                  transacción (mucho más rápido y atómico)
  async bulkCreateMovimientos(file, actorId, { dryRun = false, mode, progressToken, forceNegativeSaldos = false, esAdmin = false, user, permitirDuplicado = false } = {}) {
    // Confirmación de saldos negativos: si ya se validó este archivo antes
    // (mismo progressToken, cacheado al pedir confirmación) no hace falta
    // volver a subirlo ni revalidarlo — se insertan directamente las filas
    // que ya habían quedado listas en la primera pasada.
    if (forceNegativeSaldos && progressToken) {
      const cache = bulkValidationCache.get(progressToken);
      if (cache) {
        bulkValidationCache.remove(progressToken);
        bulkProgress.init(progressToken, cache.totalFilas);
        try {
          return await this._insertarYFinalizar(cache.filasValidas, cache.totalFilas, cache.errores, cache.warnings, progressToken, { ...cache.cargue, actorId });
        } catch (error) {
          bulkProgress.fail(progressToken, error.message || 'Error inesperado durante el cargue');
          throw error;
        }
      }
    }

    if (!file) {
      throw ApiError.badRequest(
        'La validación anterior ya expiró o no se encontró. Selecciona el archivo de nuevo e inténtalo otra vez.',
      );
    }

    const rows = parseBulkFile(file);
    if (rows.length === 0) throw ApiError.badRequest('El archivo no tiene filas para procesar');
    // Para el historial de cargues: nombre y huella del archivo (avisa si ya se cargó uno idéntico).
    const cargue = { archivo: file.originalname || null, hash: file.buffer ? createHash('sha256').update(file.buffer).digest('hex') : null };
    const previo = cargue.hash ? await RacimoCargue.findOne({ where: { hash: cargue.hash, estado: 'ACTIVO' }, include: [{ model: User, as: 'creador', attributes: ['nombre', 'apellido', 'usuario'] }], order: [['createdAt', 'DESC']] }) : null;
    const duplicado = previo ? { uuid: previo.uuid, fecha: previo.createdAt, usuario: previo.creador ? `${previo.creador.nombre || ''} ${previo.creador.apellido || ''}`.trim() || previo.creador.usuario : null, movimientos: previo.movimientos } : null;
    // Archivo idéntico a uno ya cargado (y no revertido): no se guarda nada hasta que lo confirme.
    if (duplicado && !dryRun && !permitirDuplicado) {
      if (progressToken) bulkProgress.complete(progressToken, 0, []);
      return { totalFilas: rows.length, movimientosCreados: 0, errores: [], warnings: [], duplicado, requireDuplicateConfirmation: true };
    }

    // Un archivo demasiado grande no cabe en el tiempo de ejecución de la
    // función serverless (se corta a mitad de camino, y como el progreso
    // vive en memoria no queda ni rastro de qué se llegó a insertar — la
    // pantalla se queda pegada sin ningún error visible). Mejor rechazarlo
    // de entrada con instrucciones claras que dejar que se cuelgue.
    if (rows.length > MAX_FILAS_BULK) {
      throw ApiError.badRequest(
        `El archivo tiene ${rows.length.toLocaleString('es')} filas — el máximo por cargue es ${MAX_FILAS_BULK.toLocaleString('es')}. ` +
          'Dividilo en partes más chicas (por ejemplo, por semana o por año) y subilas una por una.',
      );
    }

    if (progressToken) bulkProgress.init(progressToken, rows.length);

    try {
      return await this._procesarBulkMovimientos(rows, actorId, { dryRun, mode, progressToken, forceNegativeSaldos, esAdmin, user, cargue, duplicado });
    } catch (error) {
      // Si algo revienta a mitad de camino (BD, etc.), el frontend
      // debe enterarse por el polling en vez de quedarse esperando para
      // siempre a que 'fase' llegue a 'completado'.
      if (progressToken) bulkProgress.fail(progressToken, error.message || 'Error inesperado durante el cargue');
      throw error;
    }
  },

  async _procesarBulkMovimientos(rows, actorId, { dryRun, mode, progressToken, forceNegativeSaldos, esAdmin, user, cargue, duplicado }) {
    const fincaIdsPermitidas = getFincaIdsPermitidas(user);
    // Distinto de `esAdmin` (que en realidad ahora significa "tiene el
    // permiso racimo_movimiento.forzar_saldo_negativo", ver más abajo):
    // esto deja pasar a quien tenga el permiso puntual
    // racimo_movimiento.editar_historico, sin ser Administrador.
    const puedeSaltarRestriccionSemana = puedeIgnorarRestriccionSemana(user);
    logger.info(`Precargando catálogos (${rows.length} filas por procesar)...`);

    const [todasFincas, todosLotes, todasSemanas, todosMotivosRepique, todosMotivosRecuse] = await Promise.all([
      Finca.findAll({ raw: true }),
      Lote.findAll({ raw: true }),
      Semana.findAll({ raw: true }),
      MotivoRepique.findAll({ raw: true }),
      MotivoRecuse.findAll({ raw: true }),
    ]);

    const fincaCache = new Map(todasFincas.map((f) => [f.codigo, f]));
    const fincaCodigoPorId = new Map(todasFincas.map((f) => [f.id, f.codigo]));

    const loteCache = new Map();
    for (const l of todosLotes) {
      const fc = fincaCodigoPorId.get(l.fincaId);
      if (fc) loteCache.set(`${fc}-${l.codigo}`, l);
    }

    const semanaCache = new Map(todasSemanas.map((s) => [s.codigo, s]));
    const motivoRepiqueCache = new Map(todosMotivosRepique.map((m) => [m.nombre, m]));
    const motivoRecuseCache = new Map(todosMotivosRecuse.map((m) => [m.nombre, m]));

    // Solo un administrador (o alguien con racimo_movimiento.editar_historico)
    // puede cargar movimientos en una semana ya liquidada para esa finca (ver
    // la misma regla en createMovimiento). Se trae una sola vez contra el
    // estado actual de la BD, no fila por fila — el cargue masivo solo aplica
    // el bloqueo duro, no el aviso interactivo de "liquidar antes de avanzar"
    // (no tiene sentido sin un usuario que confirme en un archivo por lotes).
    const semanasLiquidadasPorFinca = puedeSaltarRestriccionSemana
      ? new Set()
      : new Set(
          (await FincaSemanaLiquidacion.findAll({ where: { fincaId: { [Op.in]: todasFincas.map((f) => f.id) } }, attributes: ['fincaId', 'semanaId'] })).map(
            (l) => `${l.fincaId}-${l.semanaId}`,
          ),
        );

    const saldoSimulado = new Map();
    const saldoBDCache = new Map();
    const filasValidas = [];

    const errores = [];
    const warnings = [];
    const logInterval = Math.max(1, Math.floor(rows.length / 20));

    logger.info(`Colectando cohortes únicas no-EMBOLSE...`);

    const cohortesUnicos = new Map();

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const fincaCodigo = String(row.fincacodigo || '').trim();
      const loteCodigo = String(row.lotecodigo || '').trim();
      let tipo = String(row.tipo || '').trim().toUpperCase();
      if (tipo === 'CORTE') tipo = 'PROCESADO';
      const semanaEmbolseCodigo = String(row.semanaembolsecodigo || '').trim();
      const cantidad = Number(row.cantidad);

      if (!fincaCodigo || !loteCodigo || !tipo || !semanaEmbolseCodigo || !cantidad) continue;
      if (!TIPOS_VALIDOS.includes(tipo)) continue;
      if (!Number.isInteger(cantidad) || cantidad <= 0) continue;

      if (tipo !== 'EMBOLSE') {
        const finca = fincaCache.get(fincaCodigo);
        if (!finca) continue;
        if (fincaIdsPermitidas !== null && !fincaIdsPermitidas.includes(finca.id)) continue;
        const lote = loteCache.get(`${fincaCodigo}-${loteCodigo}`);
        if (!lote) continue;
        const semanaEmbolse = semanaCache.get(semanaEmbolseCodigo);
        if (!semanaEmbolse) continue;
        const key = `${finca.id}-${lote.id}-${semanaEmbolse.id}`;
        cohortesUnicos.set(key, { fincaId: finca.id, loteId: lote.id, semanaEmbolseId: semanaEmbolse.id });
      }
    }

    if (cohortesUnicos.size > 0) {
      logger.info(`Consultando saldos de ${cohortesUnicos.size} cohortes en lote...`);
      const cohortesArr = Array.from(cohortesUnicos.values());
      const BATCH_SALDO = 500;
      for (let i = 0; i < cohortesArr.length; i += BATCH_SALDO) {
        const batch = cohortesArr.slice(i, i + BATCH_SALDO);
        const saldos = await racimoMovimientoRepository.getSaldosCohortes(batch);
        for (const [key, saldo] of saldos) {
          saldoBDCache.set(key, saldo);
        }
      }
    }

    logger.info(`Iniciando validación de ${rows.length} filas...`);

    for (let i = 0; i < rows.length; i += 1) {
      if (i % logInterval === 0) logger.info(`Validando... ${i}/${rows.length} filas (${Math.round((i / rows.length) * 100)}%)`);
      if (progressToken) bulkProgress.update(progressToken, { pct: Math.round((i / rows.length) * 100), fase: 'validando', filas: i });
      const fila = i + 2;
      const row = rows[i];

      const fincaCodigo = String(row.fincacodigo || '').trim();
      const loteCodigo = String(row.lotecodigo || '').trim();
      let tipo = String(row.tipo || '').trim().toUpperCase();
      if (tipo === 'CORTE') tipo = 'PROCESADO';
      const semanaEmbolseCodigo = String(row.semanaembolsecodigo || '').trim();
      const semanaRegistroCodigo = String(row.semanaregistrocodigo || '').trim() || semanaEmbolseCodigo;
      const motivoNombre = String(row.motivo || '').trim();
      const cantidad = Number(row.cantidad);
      const fecha = String(row.fecha || '').trim();
      const observacion = row.observacion ? String(row.observacion).trim() : undefined;

      if (!fincaCodigo || !loteCodigo || !tipo || !semanaEmbolseCodigo || !fecha || !cantidad) {
        errores.push({
          fila,
          mensaje: 'Faltan columnas requeridas: fincaCodigo, loteCodigo, tipo, semanaEmbolseCodigo, fecha y/o cantidad',
        });
        continue;
      }
      if (!TIPOS_VALIDOS.includes(tipo)) {
        errores.push({ fila, mensaje: `Tipo inválido '${row.tipo}'. Debe ser EMBOLSE, REPIQUE, RECUSE o PROCESADO` });
        continue;
      }
      if (!Number.isInteger(cantidad) || cantidad <= 0) {
        errores.push({ fila, mensaje: 'La cantidad debe ser un número entero mayor que 0' });
        continue;
      }

      try {
        const finca = fincaCache.get(fincaCodigo);
        if (finca === undefined) {
          errores.push({ fila, mensaje: `No existe ninguna finca con código '${fincaCodigo}'` });
          continue;
        }
        if (fincaIdsPermitidas !== null && !fincaIdsPermitidas.includes(finca.id)) {
          errores.push({ fila, mensaje: `No tienes acceso a la finca '${fincaCodigo}'` });
          continue;
        }

        const loteKey = `${fincaCodigo}-${loteCodigo}`;
        const lote = loteCache.get(loteKey);
        if (lote === undefined) {
          errores.push({ fila, mensaje: `No existe el lote '${loteCodigo}' en la finca '${fincaCodigo}'` });
          continue;
        }

        const semanaEmbolse = semanaCache.get(semanaEmbolseCodigo);
        if (semanaEmbolse === undefined) {
          errores.push({ fila, mensaje: `No existe la semana de embolse '${semanaEmbolseCodigo}'` });
          continue;
        }

        const semanaRegistro = semanaCache.get(semanaRegistroCodigo);
        if (semanaRegistro === undefined) {
          errores.push({ fila, mensaje: `No existe la semana de registro '${semanaRegistroCodigo}'` });
          continue;
        }
        // Mismo bloqueo que el registro individual: no se cortan racimos de menos de 8 semanas.
        if (tipo === 'PROCESADO' || tipo === 'RECUSE') {
          const edad = Math.round((new Date(semanaRegistro.fechaInicio) - new Date(semanaEmbolse.fechaInicio)) / (7 * 86400000)) + 1;
          if (edad < EDAD_MINIMA_CORTE_SEMANAS) {
            errores.push({ fila, mensaje: `El racimo tiene ${edad} semana(s) de edad — no se puede registrar el corte antes de las ${EDAD_MINIMA_CORTE_SEMANAS} semanas` });
            continue;
          }
        }

        if (!puedeSaltarRestriccionSemana && semanasLiquidadasPorFinca.has(`${finca.id}-${semanaRegistro.id}`)) {
          errores.push({
            fila,
            mensaje: `La semana '${semanaRegistroCodigo}' ya fue liquidada para la finca '${fincaCodigo}'. Un administrador debe reabrirla antes de poder cargar movimientos.`,
          });
          continue;
        }

        let motivoRepiqueId = null;
        let motivoRecuseId = null;

        if (tipo === 'REPIQUE') {
          if (!motivoNombre) {
            errores.push({ fila, mensaje: 'El repique requiere la columna motivo' });
            continue;
          }
          const motivo = motivoRepiqueCache.get(motivoNombre);
          if (motivo === undefined) {
            errores.push({
              fila,
              mensaje: `No existe el motivo de repique '${motivoNombre}'. Créalo primero en Maestros → Motivos de Repique`,
            });
            continue;
          }
          motivoRepiqueId = motivo.id;
        } else if (tipo === 'RECUSE') {
          if (!motivoNombre) {
            errores.push({ fila, mensaje: 'El recuse requiere la columna motivo' });
            continue;
          }
          const motivo = motivoRecuseCache.get(motivoNombre);
          if (motivo === undefined) {
            errores.push({
              fila,
              mensaje: `No existe el motivo de recuse '${motivoNombre}'. Créalo primero en Maestros → Motivos de Recuse`,
            });
            continue;
          }
          motivoRecuseId = motivo.id;
        }

        const cohorteKey = `${finca.id}-${lote.id}-${semanaEmbolse.id}`;

        if (tipo !== 'EMBOLSE') {
          const saldoBD = saldoBDCache.has(cohorteKey) ? saldoBDCache.get(cohorteKey) : 0;
          const saldoDisponible = saldoBD + (saldoSimulado.get(cohorteKey) || 0);
          if (cantidad > saldoDisponible) {
            // Solo quien tenga el permiso racimo_movimiento.forzar_saldo_negativo
            // (o sea Administrador) puede llegar a forzar esto (ver el
            // permission check en el controller); para todos los demás
            // sigue siendo un error duro que descarta la fila.
            if (esAdmin) {
              warnings.push({
                fila,
                mensaje: `La cantidad (${cantidad}) supera el saldo disponible de esa cohorte (${saldoDisponible})`,
              });
            } else {
              errores.push({
                fila,
                mensaje: `La cantidad (${cantidad}) supera el saldo disponible de esa cohorte (${saldoDisponible})`,
              });
              continue;
            }
          }
        }

        const delta = tipo === 'EMBOLSE' ? cantidad : -cantidad;
        saldoSimulado.set(cohorteKey, (saldoSimulado.get(cohorteKey) || 0) + delta);

        filasValidas.push({ fincaId: finca.id, loteId: lote.id, semanaEmbolseId: semanaEmbolse.id, semanaRegistroId: semanaRegistro.id, tipo, motivoRepiqueId, motivoRecuseId, cantidad, fecha, observacion, createdBy: actorId });
      } catch (error) {
        errores.push({ fila, mensaje: error.message || 'Error al procesar la fila' });
      }
    }

    if (dryRun) {
      if (progressToken) bulkProgress.complete(progressToken, 0, errores);
      return { totalFilas: rows.length, movimientosCreados: 0, errores, warnings, duplicado };
    }

    // Si hay advertencias de saldo negativo (solo posibles para quien tenga
    // el permiso de forzarlo, ver el filtro esAdmin más arriba) y aún no
    // confirmó, se pide confirmación antes de insertar nada. Esto tiene
    // prioridad sobre mode="auto": aunque el archivo tenga OTROS errores
    // duros sin relación (columnas faltantes, etc.), igual debe poder
    // decidir si fuerza o no las filas de saldo negativo — los errores duros se
    // devuelven junto con las advertencias para que los vea, pero de todas
    // formas nunca se insertan (quedan fuera de filasValidas). Se cachean
    // las filas ya validadas (por progressToken) para que, si confirma, no
    // haga falta volver a subir ni revalidar el archivo completo.
    if (warnings.length > 0 && !forceNegativeSaldos) {
      if (progressToken) {
        bulkValidationCache.set(progressToken, { filasValidas, errores, warnings, totalFilas: rows.length, cargue });
        bulkProgress.complete(progressToken, 0, errores);
      }
      return { totalFilas: rows.length, movimientosCreados: 0, errores, warnings, requireConfirmation: true, duplicado };
    }

    if (mode === 'auto' && errores.length > 0) {
      if (progressToken) bulkProgress.complete(progressToken, 0, errores);
      return { totalFilas: rows.length, movimientosCreados: 0, errores, warnings };
    }

    if (filasValidas.length === 0) {
      if (progressToken) bulkProgress.complete(progressToken, 0, errores);
      return { totalFilas: rows.length, movimientosCreados: 0, errores, warnings };
    }

    return this._insertarYFinalizar(filasValidas, rows.length, errores, warnings, progressToken, { ...cargue, actorId });
  },

  // Inserta en lotes de 500, actualizando el progreso a medida que avanza.
  // Se usa tanto en la validación normal como al reutilizar una validación
  // ya cacheada (confirmación de saldos negativos), para no duplicar esta
  // lógica. Cada lote se inserta como su propia sentencia (atómica por sí
  // sola vía bulkCreate), con reintento ante fallos transitorios, en vez de
  // envolver todo en una transacción que daría una falsa sensación de
  // todo-o-nada si falla a mitad de camino.
  async _insertarYFinalizar(filasValidas, totalFilas, errores, warnings, progressToken, cargueInfo = {}) {
    let creados = 0;
    // Queda registrado el cargue y cada movimiento lo recuerda (para revertirlo completo desde el historial).
    const cargue = await RacimoCargue.create({ archivo: cargueInfo.archivo || null, hash: cargueInfo.hash || null, totalFilas, movimientos: 0, createdBy: cargueInfo.actorId ?? null });
    filasValidas = filasValidas.map((f) => ({ ...f, cargueId: cargue.id }));
    logger.info(`Validación completa. Insertando ${filasValidas.length} filas...`);

    if (progressToken) bulkProgress.update(progressToken, { pct: 50, fase: 'insertando', filas: 0, total: filasValidas.length });

    const actualizarProgreso = (n) => {
      creados = n;
      logger.info(`Insertando... ${creados}/${filasValidas.length} filas`);
      if (progressToken) {
        bulkProgress.update(progressToken, {
          pct: Math.round((creados / filasValidas.length) * 50) + 50,
          fase: 'insertando',
          filas: creados,
        });
      }
    };

    const BATCH_SIZE = 500;
    for (let i = 0; i < filasValidas.length; i += BATCH_SIZE) {
      const batch = filasValidas.slice(i, i + BATCH_SIZE);
      try {
        await racimoMovimientoRepository.bulkCreate(batch);
      } catch (error) {
        logger.info(`Fallo insertando lote (filas ${creados}-${creados + batch.length}), reintentando: ${error.message}`);
        await new Promise((r) => setTimeout(r, 1500));
        try {
          await racimoMovimientoRepository.bulkCreate(batch);
        } catch (error2) {
          await cargue.update({ movimientos: creados });
          throw new Error(
            `Se insertaron ${creados} de ${filasValidas.length} filas antes de fallar (puedes revertirlas desde el historial de cargues): ${error2.message}`,
          );
        }
      }
      actualizarProgreso(creados + batch.length);
    }

    await cargue.update({ movimientos: creados });
    logger.info(`Cargue completado: ${creados} movimientos creados`);
    if (progressToken) bulkProgress.complete(progressToken, creados, errores);

    return { totalFilas, movimientosCreados: creados, errores, warnings, cargueUuid: cargue.uuid };
  },

  // ─── Historial de cargues masivos ───
  async listarCargues(query) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await RacimoCargue.findAndCountAll({
      include: [
        { model: User, as: 'creador', attributes: ['nombre', 'apellido', 'usuario'] },
        { model: User, as: 'revertidor', attributes: ['nombre', 'apellido', 'usuario'] },
      ],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });
    const nombreU = (u) => (u ? `${u.nombre || ''} ${u.apellido || ''}`.trim() || u.usuario : null);
    const ids = rows.map((c) => c.id);
    // Cuántos de sus movimientos siguen vigentes (pudieron borrarse a mano después).
    const vigentes = ids.length
      ? new Map(
          (
            await sequelize.query('SELECT cargue_id, COUNT(*) n FROM racimo_movimientos WHERE cargue_id IN (:ids) AND deleted_at IS NULL GROUP BY cargue_id', {
              replacements: { ids },
              type: QueryTypes.SELECT,
            })
          ).map((r) => [r.cargue_id, Number(r.n)]),
        )
      : new Map();
    return {
      items: rows.map((c) => ({
        uuid: c.uuid,
        archivo: c.archivo,
        fecha: c.createdAt,
        usuario: nombreU(c.creador),
        totalFilas: c.totalFilas,
        movimientos: c.movimientos,
        vigentes: vigentes.get(c.id) || 0,
        estado: c.estado,
        revertidoAt: c.revertidoAt,
        revertidoPor: nombreU(c.revertidor),
      })),
      meta: buildPaginationMeta(count, page, limit),
    };
  },

  async _cargueOrFail(uuid) {
    const cargue = await RacimoCargue.findOne({ where: { uuid } });
    if (!cargue) throw ApiError.notFound('Cargue no encontrado');
    return cargue;
  },

  // Qué se quitaría al revertir (o se devolvería al restaurar): totales por tipo, fincas, semanas y cohortes que quedarían en negativo.
  async vistaPreviaCargue(uuid) {
    const cargue = await this._cargueOrFail(uuid);
    const revertir = cargue.estado === 'ACTIVO';
    const cond = revertir ? 'm.deleted_at IS NULL' : 'm.deleted_at = :revertidoAt';
    const repl = { id: cargue.id, revertidoAt: cargue.revertidoAt };
    const porTipo = await sequelize.query(`SELECT m.tipo, COUNT(*) n, SUM(m.cantidad) cantidad FROM racimo_movimientos m WHERE m.cargue_id = :id AND ${cond} GROUP BY m.tipo`, {
      replacements: repl,
      type: QueryTypes.SELECT,
    });
    const porFinca = await sequelize.query(
      `SELECT f.nombre finca, MIN(s.codigo) desde, MAX(s.codigo) hasta, COUNT(*) n FROM racimo_movimientos m JOIN fincas f ON f.id = m.finca_id JOIN semanas s ON s.id = m.semana_registro_id
       WHERE m.cargue_id = :id AND ${cond} GROUP BY f.nombre ORDER BY f.nombre`,
      { replacements: repl, type: QueryTypes.SELECT },
    );
    // Saldo de cada cohorte afectada después del cambio (sin el cargue si se revierte, con él si se restaura).
    const efecto = "CASE WHEN m.tipo = 'EMBOLSE' THEN m.cantidad ELSE -m.cantidad END";
    const negativas = await sequelize.query(
      `SELECT f.nombre finca, l.codigo lote, s.codigo semanaEmbolse, SUM(${efecto}) saldo
       FROM racimo_movimientos m
       JOIN (SELECT DISTINCT finca_id, lote_id, semana_embolse_id FROM racimo_movimientos m WHERE m.cargue_id = :id AND ${cond}) c
         ON c.finca_id = m.finca_id AND c.lote_id = m.lote_id AND c.semana_embolse_id = m.semana_embolse_id
       JOIN fincas f ON f.id = m.finca_id JOIN lotes l ON l.id = m.lote_id JOIN semanas s ON s.id = m.semana_embolse_id
       WHERE ${revertir ? 'm.deleted_at IS NULL AND (m.cargue_id IS NULL OR m.cargue_id <> :id)' : '(m.deleted_at IS NULL OR (m.cargue_id = :id AND m.deleted_at = :revertidoAt))'}
       GROUP BY f.nombre, l.codigo, s.codigo HAVING saldo < 0 ORDER BY f.nombre, l.codigo, s.codigo LIMIT 200`,
      { replacements: repl, type: QueryTypes.SELECT },
    );
    return {
      accion: revertir ? 'REVERTIR' : 'RESTAURAR',
      movimientos: porTipo.reduce((t, r) => t + Number(r.n), 0),
      porTipo: porTipo.map((r) => ({ tipo: r.tipo, movimientos: Number(r.n), cantidad: Number(r.cantidad) })),
      porFinca: porFinca.map((r) => ({ finca: r.finca, desde: r.desde, hasta: r.hasta, movimientos: Number(r.n) })),
      cohortesNegativas: negativas.map((r) => ({ finca: r.finca, lote: r.lote, semanaEmbolse: r.semanaEmbolse, saldo: Number(r.saldo) })),
    };
  },

  // Revierte un cargue completo (todo o nada): sus movimientos vigentes quedan eliminados con la misma marca de tiempo, para poder
  // restaurar exactamente esos. Si deja cohortes en negativo, pide confirmación (forzar).
  async revertirCargue(uuid, { forzar = false } = {}, actorId) {
    const cargue = await this._cargueOrFail(uuid);
    if (cargue.estado !== 'ACTIVO') throw ApiError.badRequest('Este cargue ya fue revertido');
    const previa = await this.vistaPreviaCargue(uuid);
    if (previa.cohortesNegativas.length && !forzar) {
      throw ApiError.badRequest(`Revertir deja ${previa.cohortesNegativas.length} cohorte(s) con saldo negativo. Confírmalo para revertir de todas formas.`, { saldoNegativo: true });
    }
    const ahora = new Date();
    ahora.setMilliseconds(0);
    const n = await sequelize.transaction(async (transaction) => {
      const [afectados] = await RacimoMovimiento.update(
        { deletedAt: ahora, deletedBy: actorId },
        { where: { cargueId: cargue.id, deletedAt: null }, paranoid: false, transaction, silent: true },
      );
      await cargue.update({ estado: 'REVERTIDO', revertidoAt: ahora, revertidoPor: actorId }, { transaction });
      return afectados;
    });
    logger.info('Cargue de racimos revertido', { cargue: cargue.uuid, movimientos: n, actorId });
    return { movimientos: n };
  },

  // Deshace una reversión: devuelve los movimientos que esa reversión eliminó (no los que se borraron a mano antes).
  async restaurarCargue(uuid, { forzar = false } = {}, actorId) {
    const cargue = await this._cargueOrFail(uuid);
    if (cargue.estado !== 'REVERTIDO') throw ApiError.badRequest('Este cargue no está revertido');
    const previa = await this.vistaPreviaCargue(uuid);
    if (previa.cohortesNegativas.length && !forzar) {
      throw ApiError.badRequest(`Restaurar deja ${previa.cohortesNegativas.length} cohorte(s) con saldo negativo. Confírmalo para restaurar de todas formas.`, { saldoNegativo: true });
    }
    const n = await sequelize.transaction(async (transaction) => {
      const [, meta] = await sequelize.query(
        'UPDATE racimo_movimientos SET deleted_at = NULL, deleted_by = NULL, updated_by = :actorId, updated_at = NOW() WHERE cargue_id = :id AND deleted_at = :revertidoAt',
        { replacements: { actorId: actorId ?? null, id: cargue.id, revertidoAt: cargue.revertidoAt }, transaction },
      );
      const afectados = meta?.affectedRows ?? meta ?? 0;
      await cargue.update({ estado: 'ACTIVO', revertidoAt: null, revertidoPor: null }, { transaction });
      return afectados;
    });
    logger.info('Cargue de racimos restaurado', { cargue: cargue.uuid, movimientos: n, actorId });
    return { movimientos: n };
  },

  async getReporteSaldos(query, user) {
    const finca = query.fincaUuid ? await findFincaByUuidOrFail(query.fincaUuid) : null;
    if (finca) assertFincaPermitida(user, finca.id);
    // Si pidió una finca puntual, se expande a su Grupo de Finca (ver
    // utils/fincaScope.js); si no, se usa el alcance normal del usuario.
    const fincaIdsFiltro = finca ? await expandirFincaIds([finca.id]) : getFincaIdsPermitidas(user);

    const cantidadSemanas = Number(query.cantidadSemanas) || 13;
    const anioReal = new Date().getFullYear();
    const anio = query.anio ? Number(query.anio) : anioReal;

    // Semana de referencia: si es el año en curso, la semana real de hoy
    // (para que "edad 1" sea la semana actual); si es un año distinto, la
    // última semana registrada de ese año (para ver el cierre de ese año).
    const semanaActual =
      anio === anioReal
        ? await semanaRepository.findByFecha(new Date().toISOString().slice(0, 10))
        : await semanaRepository.findUltimaDelAnio(anio);
    if (!semanaActual) throw ApiError.notFound(`No hay semanas registradas para el año ${anio}`);

    // Últimas N semanas (incluida la de referencia), ordenadas de más antigua a más reciente
    const semanasEmbolse = await semanaRepository.findUltimasN(semanaActual.id, cantidadSemanas);
    const semanaEmbolseIds = semanasEmbolse.map((s) => s.id);

    // Una sola consulta: todos los movimientos de esas cohortes (de una
    // finca puntual, o de todas si no se filtra ninguna)
    const movimientos = await racimoMovimientoRepository.findConFincaYLote({
      semanaEmbolseIds,
      fincaIds: fincaIdsFiltro,
    });

    // Parte orgánica del saldo de cada cinta (según el manejo del lote en la semana de embolse).
    const { loteIds: lotesOrganicos, esOrganico } = await cargarClasificador(fincaIdsFiltro);
    const fechaCinta = new Map(semanasEmbolse.map((s) => [s.id, s.fechaInicio]));
    const saldoOrganico = new Map();

    // Invertir orden: semana actual primero (izquierda), más antigua al final (derecha)
    semanasEmbolse.reverse();

    const porCohorte = Object.fromEntries(semanasEmbolse.map((s) => [s.id, { totalEmbolsado: 0, totalRepicado: 0, totalRecusado: 0, totalProcesado: 0 }]));
    const porLoteYCohorte = {}; // key: "loteId-semanaEmbolseId"

    for (const m of movimientos) {
      const c = porCohorte[m.semanaEmbolseId];
      if (!c) continue;

      if (m.tipo === 'EMBOLSE') c.totalEmbolsado += m.cantidad;
      else if (m.tipo === 'REPIQUE') c.totalRepicado += m.cantidad;
      else if (m.tipo === 'RECUSE') c.totalRecusado += m.cantidad;
      else if (m.tipo === 'PROCESADO') c.totalProcesado += m.cantidad;

      const loteKey = `${m.loteId}-${m.semanaEmbolseId}`;
      if (!porLoteYCohorte[loteKey]) porLoteYCohorte[loteKey] = 0;
      const neto = m.tipo === 'EMBOLSE' ? m.cantidad : -m.cantidad;
      porLoteYCohorte[loteKey] += neto;
      if (esOrganico(m.loteId, fechaCinta.get(m.semanaEmbolseId))) saldoOrganico.set(m.semanaEmbolseId, (saldoOrganico.get(m.semanaEmbolseId) || 0) + neto);
    }

    // El desglose por lote solo tiene sentido cuando se filtra una finca:
    // "todas las fincas" mezclaría lotes con el mismo código de fincas
    // distintas, así que en ese caso solo se muestran los totales.
    const todosLosLotes = finca
      ? await Lote.findAll({
          where: { fincaId: { [Op.in]: fincaIdsFiltro } },
          attributes: ['id', 'uuid', 'codigo', 'nombre'],
          order: [['codigo', 'ASC']],
        })
      : [];

    // Construir columnas de cohortes
    const cohortes = semanasEmbolse.map((semana) => {
      const c = porCohorte[semana.id];
      const diffMs = new Date(semanaActual.fechaInicio) - new Date(semana.fechaInicio);
      const edadSemanas = Math.round(diffMs / (7 * 86400000)) + 1;
      return {
        semanaUuid: semana.uuid,
        semanaCodigo: semana.codigo,
        anio: semana.anio,
        numeroSemana: semana.numeroSemana,
        color: semana.color,
        edadSemanas,
        totalEmbolsado: c.totalEmbolsado,
        totalRepicado: c.totalRepicado,
        totalRecusado: c.totalRecusado,
        totalProcesado: c.totalProcesado,
        saldo: c.totalEmbolsado - c.totalRepicado - c.totalRecusado - c.totalProcesado,
        saldoOrganico: saldoOrganico.get(semana.id) || 0,
      };
    });

    // Construir filas de lotes (solo saldo por cohorte), keyed por uuid
    const lotes = todosLosLotes.map((lote) => {
      const saldos = {};
      for (const s of semanasEmbolse) {
        const key = `${lote.id}-${s.id}`;
        saldos[s.uuid] = porLoteYCohorte[key] || 0;
      }
      return {
        uuid: lote.uuid,
        codigo: lote.codigo,
        nombre: lote.nombre,
        saldos,
        // Cintas (uuid de la semana) en las que el lote es orgánico.
        cintasOrganicas: semanasEmbolse.filter((s) => esOrganico(lote.id, s.fechaInicio)).map((s) => s.uuid),
      };
    });

    // Totales finales por cohorte, keyed por uuid
    const saldosFinales = {};
    for (const s of semanasEmbolse) {
      const c = porCohorte[s.id];
      saldosFinales[s.uuid] = c.totalEmbolsado - c.totalRepicado - c.totalRecusado - c.totalProcesado;
    }

    return {
      finca: finca ? { uuid: finca.uuid, codigo: finca.codigo, nombre: finca.nombre } : null,
      semanaActual: { uuid: semanaActual.uuid, codigo: semanaActual.codigo, anio: semanaActual.anio, numeroSemana: semanaActual.numeroSemana },
      cohortes,
      lotes,
      saldosFinales,
      // true si algún lote del alcance es orgánico en alguna de las cintas mostradas.
      hayOrganico: lotesOrganicos.some((id) => semanasEmbolse.some((s) => esOrganico(id, s.fechaInicio))),
    };
  },

  // Igual que getReporteSaldos (mismas columnas de cohortes/cintas), pero en
  // vez de acumular TODA la historia de cada cohorte, solo cuenta los
  // movimientos registrados en UNA semana puntual (semanaRegistroUuid, por
  // defecto la semana actual) — para ver "qué se movió esta semana" por
  // cinta, no el saldo acumulado. Por eso no devuelve saldo/saldosFinales:
  // un movimiento semanal no tiene un "saldo" acumulado que mostrar.
  async getReporteMovimientosSemana(query, user) {
    const finca = query.fincaUuid ? await findFincaByUuidOrFail(query.fincaUuid) : null;
    if (finca) assertFincaPermitida(user, finca.id);
    const fincaIdsFiltro = finca ? await expandirFincaIds([finca.id]) : getFincaIdsPermitidas(user);

    const cantidadSemanas = Number(query.cantidadSemanas) || 13;
    const anioReal = new Date().getFullYear();
    const anio = query.anio ? Number(query.anio) : anioReal;

    // A diferencia de getReporteSaldos (donde el rango de cohortes se ancla
    // en HOY, porque "edad" mide contra el saldo acumulado hasta el
    // presente), acá el rango se ancla en la SEMANA DE REGISTRO elegida:
    // "edad 1" es la cinta que se embolsó esa misma semana, "edad N" la que
    // se embolsó N semanas antes — anclar en la fecha de hoy dejaba fuera
    // del rango a cualquier semana de registro pasada que no cayera dentro
    // de las últimas `cantidadSemanas` contadas desde el día de hoy.
    //
    // Por defecto (sin semanaRegistroUuid explícito) se abre en la ÚLTIMA
    // semana que efectivamente tiene movimientos de racimos registrados —no
    // la semana calendario de hoy, que puede no tener nada cargado todavía
    // y mostraría la pantalla vacía sin motivo aparente. Si se filtró por
    // año, se busca la última con datos DENTRO de ese año; si ninguna semana
    // de ese año tiene movimientos, cae al viejo criterio (última semana del
    // año / semana de hoy) para no dejar la pantalla sin nada que mostrar.
    let semanaRegistro;
    if (query.semanaRegistroUuid) {
      semanaRegistro = await findSemanaByUuidOrFail(query.semanaRegistroUuid);
    } else {
      semanaRegistro = await racimoMovimientoRepository.getUltimaSemanaConMovimientos({
        fincaIds: fincaIdsFiltro,
        anio: query.anio ? anio : undefined,
      });
      if (!semanaRegistro) {
        semanaRegistro =
          anio === anioReal
            ? await semanaRepository.findByFecha(new Date().toISOString().slice(0, 10))
            : await semanaRepository.findUltimaDelAnio(anio);
      }
    }
    if (!semanaRegistro) throw ApiError.notFound(`No hay semanas registradas para el año ${anio}`);

    const semanasEmbolse = await semanaRepository.findUltimasN(semanaRegistro.id, cantidadSemanas);
    const semanaEmbolseIds = semanasEmbolse.map((s) => s.id);

    const [movimientos, acumuladoAntes, acumuladoAntesPorLote] = await Promise.all([
      racimoMovimientoRepository.findConFincaYLote({
        semanaEmbolseIds,
        fincaIds: fincaIdsFiltro,
        semanaRegistroId: semanaRegistro.id,
      }),
      // Todo lo registrado ANTES de la semana elegida, agregado en SQL —
      // es el saldo con el que arrancó la semana (saldo inicial).
      racimoMovimientoRepository.sumarPorCohorteAntesDe({
        semanaEmbolseIds,
        fincaIds: fincaIdsFiltro,
        fechaLimite: semanaRegistro.fechaInicio,
      }),
      // Mismo saldo inicial, pero desglosado por lote — para poder expandir
      // las filas "Saldo Inicial"/"Saldo Final" y ver de qué lote viene.
      racimoMovimientoRepository.sumarPorLoteYCohorteAntesDe({
        semanaEmbolseIds,
        fincaIds: fincaIdsFiltro,
        fechaLimite: semanaRegistro.fechaInicio,
      }),
    ]);

    semanasEmbolse.reverse();

    const saldoInicialPorCohorte = Object.fromEntries(semanaEmbolseIds.map((id) => [id, 0]));
    for (const fila of acumuladoAntes) {
      const signo = fila.tipo === 'EMBOLSE' ? 1 : -1;
      saldoInicialPorCohorte[fila.semanaEmbolseId] = (saldoInicialPorCohorte[fila.semanaEmbolseId] || 0) + signo * fila.total;
    }

    // key: "loteId-semanaEmbolseId" -> saldo inicial de ese lote en esa cohorte
    const saldoInicialPorLoteYCohorte = {};
    for (const fila of acumuladoAntesPorLote) {
      const signo = fila.tipo === 'EMBOLSE' ? 1 : -1;
      const key = `${fila.loteId}-${fila.semanaEmbolseId}`;
      saldoInicialPorLoteYCohorte[key] = (saldoInicialPorLoteYCohorte[key] || 0) + signo * fila.total;
    }

    const porCohorte = Object.fromEntries(semanasEmbolse.map((s) => [s.id, { totalEmbolsado: 0, totalRepicado: 0, totalRecusado: 0, totalProcesado: 0 }]));
    const porLoteYCohorte = {};
    // Desglose por lote Y por tipo de movimiento (no solo el neto de
    // arriba) — para poder expandir cada fila de concepto (Embolsado,
    // Repicado, Recusado, Procesado) y ver en qué lotes se dio y cuánto.
    const TIPO_A_CAMPO = { EMBOLSE: 'totalEmbolsado', REPIQUE: 'totalRepicado', RECUSE: 'totalRecusado', PROCESADO: 'totalProcesado' };
    const porLoteTipoYCohorte = {}; // key: `${loteId}-${campo}-${semanaEmbolseId}` -> cantidad

    for (const m of movimientos) {
      const c = porCohorte[m.semanaEmbolseId];
      if (!c) continue;

      const campo = TIPO_A_CAMPO[m.tipo];
      if (campo) c[campo] += m.cantidad;

      const loteKey = `${m.loteId}-${m.semanaEmbolseId}`;
      if (!porLoteYCohorte[loteKey]) porLoteYCohorte[loteKey] = 0;
      porLoteYCohorte[loteKey] += m.tipo === 'EMBOLSE' ? m.cantidad : -m.cantidad;

      if (campo) {
        const loteTipoKey = `${m.loteId}-${campo}-${m.semanaEmbolseId}`;
        porLoteTipoYCohorte[loteTipoKey] = (porLoteTipoYCohorte[loteTipoKey] || 0) + m.cantidad;
      }
    }

    const todosLosLotes = finca
      ? await Lote.findAll({
          where: { fincaId: { [Op.in]: fincaIdsFiltro } },
          attributes: ['id', 'uuid', 'codigo', 'nombre'],
          order: [['codigo', 'ASC']],
        })
      : [];

    const cohortes = semanasEmbolse.map((semana) => {
      const c = porCohorte[semana.id];
      const diffMs = new Date(semanaRegistro.fechaInicio) - new Date(semana.fechaInicio);
      const edadSemanas = Math.round(diffMs / (7 * 86400000)) + 1;
      const saldoInicial = saldoInicialPorCohorte[semana.id] || 0;
      const netoSemana = c.totalEmbolsado - c.totalRepicado - c.totalRecusado - c.totalProcesado;
      return {
        semanaUuid: semana.uuid,
        semanaCodigo: semana.codigo,
        anio: semana.anio,
        numeroSemana: semana.numeroSemana,
        color: semana.color,
        edadSemanas,
        totalEmbolsado: c.totalEmbolsado,
        totalRepicado: c.totalRepicado,
        totalRecusado: c.totalRecusado,
        totalProcesado: c.totalProcesado,
        saldoInicial,
        saldoFinal: saldoInicial + netoSemana,
      };
    });

    const CAMPOS_CONCEPTO = ['totalEmbolsado', 'totalRepicado', 'totalRecusado', 'totalProcesado'];
    const lotes = todosLosLotes.map((lote) => {
      const movimientosLote = {};
      const porConcepto = Object.fromEntries(CAMPOS_CONCEPTO.map((campo) => [campo, {}]));
      const saldoInicialLote = {};
      const saldoFinalLote = {};
      for (const s of semanasEmbolse) {
        const key = `${lote.id}-${s.id}`;
        const neto = porLoteYCohorte[key] || 0;
        movimientosLote[s.uuid] = neto;
        for (const campo of CAMPOS_CONCEPTO) {
          porConcepto[campo][s.uuid] = porLoteTipoYCohorte[`${lote.id}-${campo}-${s.id}`] || 0;
        }
        const saldoInicial = saldoInicialPorLoteYCohorte[key] || 0;
        saldoInicialLote[s.uuid] = saldoInicial;
        saldoFinalLote[s.uuid] = saldoInicial + neto;
      }
      return {
        uuid: lote.uuid,
        codigo: lote.codigo,
        nombre: lote.nombre,
        movimientos: movimientosLote,
        porConcepto,
        saldoInicial: saldoInicialLote,
        saldoFinal: saldoFinalLote,
      };
    });

    return {
      finca: finca ? { uuid: finca.uuid, codigo: finca.codigo, nombre: finca.nombre } : null,
      semanaRegistro: { uuid: semanaRegistro.uuid, codigo: semanaRegistro.codigo, anio: semanaRegistro.anio, numeroSemana: semanaRegistro.numeroSemana },
      cohortes,
      lotes,
    };
  },

  // Escalera de movimientos ACUMULADOS (totales, sin desglose por lote): filas = semana de registro, columnas = cinta (semana de embolse);
  // cada celda es lo acumulado de esa cinta hasta el fin de esa semana, por concepto: saldo, embolsado, repicado, recusado, procesado y
  // cosechado (= procesado + recusado). Solo se llenan las cintas con 1..cantidadSemanas de edad en esa semana.
  async getReporteEscalera(query, user) {
    const finca = query.fincaUuid ? await findFincaByUuidOrFail(query.fincaUuid) : null;
    if (finca) assertFincaPermitida(user, finca.id);
    const fincaIdsFiltro = finca ? await expandirFincaIds([finca.id]) : getFincaIdsPermitidas(user);

    const n = Number(query.cantidadSemanas) || 13;
    const anio = query.anio ? Number(query.anio) : new Date().getFullYear();
    const semanasAnio = await semanaRepository.findAllByAnio(anio);
    const ultima = await racimoMovimientoRepository.getUltimaSemanaConMovimientos({ fincaIds: fincaIdsFiltro, anio });
    if (!semanasAnio.length || !ultima) return { finca: finca ? { uuid: finca.uuid, codigo: finca.codigo, nombre: finca.nombre } : null, anio, filas: [], cintas: [], celdas: {} };

    const filas = semanasAnio.filter((s) => new Date(s.fechaInicio) <= new Date(ultima.fechaInicio));
    const previas = await semanaRepository.findUltimasN(filas[0].id, n);
    const cintas = [...previas.filter((s) => s.id !== filas[0].id), ...filas];
    const filaIdx = new Map(filas.map((s, i) => [s.id, cintas.length - filas.length + i]));
    const fechaPorId = new Map(cintas.map((s) => [s.id, new Date(s.fechaInicio).getTime()]));

    const sumas = await racimoMovimientoRepository.sumarPorCintaYSemanaRegistro({ semanaEmbolseIds: cintas.map((s) => s.id), fincaIds: fincaIdsFiltro });
    // Semanas de registro fuera del rango (años anteriores) se conocen solo por id: se buscan para ordenarlas por fecha.
    const idsFaltantes = [...new Set(sumas.map((x) => x.semanaRegistroId))].filter((id) => !fechaPorId.has(id));
    for (const id of idsFaltantes) {
      const s = await semanaRepository.findById(id);
      if (s) fechaPorId.set(id, new Date(s.fechaInicio).getTime());
    }

    const CAMPO = { EMBOLSE: 'embolsado', REPIQUE: 'repicado', RECUSE: 'recusado', PROCESADO: 'procesado' };
    const vacio = () => ({ embolsado: 0, repicado: 0, recusado: 0, procesado: 0 });
    // Por cinta: movimientos ordenados por fecha de la semana de registro, para acumular fila a fila.
    const porCinta = new Map();
    for (const x of sumas) {
      if (!CAMPO[x.tipo]) continue;
      if (!porCinta.has(x.semanaEmbolseId)) porCinta.set(x.semanaEmbolseId, []);
      porCinta.get(x.semanaEmbolseId).push({ t: fechaPorId.get(x.semanaRegistroId) ?? 0, campo: CAMPO[x.tipo], total: x.total });
    }

    const celdas = {}; // `${filaUuid}|${cintaUuid}` -> { embolsado, repicado, recusado, procesado, cosechado, saldo }
    filas.forEach((fila) => {
      const fi = filaIdx.get(fila.id);
      const corte = fechaPorId.get(fila.id);
      cintas.forEach((cinta, ci) => {
        const edad = fi - ci + 1;
        if (edad < 1 || edad > n) return;
        const acc = vacio();
        for (const m of porCinta.get(cinta.id) || []) if (m.t <= corte) acc[m.campo] += m.total;
        celdas[`${fila.uuid}|${cinta.uuid}`] = {
          ...acc,
          cosechado: acc.procesado + acc.recusado,
          saldo: acc.embolsado - acc.repicado - acc.recusado - acc.procesado,
        };
      });
    });

    const mapSemana = (s) => ({ uuid: s.uuid, codigo: s.codigo, anio: s.anio, numeroSemana: s.numeroSemana, color: s.color });
    return {
      finca: finca ? { uuid: finca.uuid, codigo: finca.codigo, nombre: finca.nombre } : null,
      anio,
      cantidadSemanas: n,
      filas: filas.map(mapSemana),
      cintas: cintas.map(mapSemana),
      celdas,
    };
  },

  // Total embolsado por semana de un año completo, para el gráfico de
  // líneas de embolses (general o por finca).
  // Reporte de embolses (por defecto) o, con `query.tipo`, del mismo cálculo
  // para otro tipo de movimiento (ej. REPIQUE) — usado tanto por "Gráfico de
  // Embolses" como por "Gráfico de Repiques", mismo endpoint, mismo cálculo,
  // solo cambia el tipo que se suma. El nombre de los campos de la
  // respuesta (`totalEmbolsado`) se mantiene igual sea cual sea el tipo,
  // para no duplicar la lógica del frontend que ya los consume.
  async getReporteEmbolses(query, user) {
    const tipo = TIPOS_VALIDOS.includes(query.tipo) ? query.tipo : 'EMBOLSE';
    // Embolse se agrupa por su propia cinta (semanaEmbolseId) — es la
    // cohorte que define. Para el resto (ej. Repique) se agrupa por semana
    // de REGISTRO, no por la cinta de origen — así lo pidió el usuario para
    // el Gráfico de Repiques: "cuánto se repicó cada semana", no "de qué
    // cinta era lo repicado".
    const campo = tipo === 'EMBOLSE' ? 'semanaEmbolseId' : 'semanaRegistroId';

    // Filtro por motivo(s) de repique (clic — o ctrl/cmd+clic para marcar
    // varios — en una barra del gráfico de motivos, ver más abajo) — solo
    // tiene efecto real cuando tipo=REPIQUE; en cualquier otro tipo se
    // ignora en silencio (no hay motivo que filtrar). `motivoUuids` (varios,
    // separados por coma) es el filtro nuevo; se mantiene `motivoUuid` (uno
    // solo) por compatibilidad con quien todavía llame a la API con el
    // parámetro viejo.
    const motivoUuidsSeleccionados = query.motivoUuids
      ? query.motivoUuids.split(',').map((u) => u.trim()).filter(Boolean)
      : query.motivoUuid
        ? [query.motivoUuid]
        : [];
    const motivosSeleccionadosDb = motivoUuidsSeleccionados.length > 0
      ? await MotivoRepique.findAll({ where: { uuid: { [Op.in]: motivoUuidsSeleccionados } }, attributes: ['id', 'uuid'], raw: true })
      : [];
    const motivoRepiqueId = motivosSeleccionadosDb.length === 1
      ? motivosSeleccionadosDb[0].id
      : motivosSeleccionadosDb.length > 1
        ? motivosSeleccionadosDb.map((m) => m.id)
        : undefined;

    // Filtro por edad(es) de repique (clic — o ctrl/cmd+clic — en una barra
    // del gráfico "Por edad", mismo estilo que motivo). `edades` es una
    // lista de enteros separados por coma (ej. "5,6"). Solo tiene efecto
    // real cuando tipo=REPIQUE — en cualquier otro tipo no hay "edad de
    // repique" que filtrar, así que se ignora en silencio.
    const edadesSeleccionadas = query.edades
      ? query.edades.split(',').map((n) => Number(n.trim())).filter((n) => Number.isFinite(n))
      : [];

    // `fincaUuids` (varias, separadas por coma) es el filtro nuevo; se
    // mantiene `fincaUuid` (una sola) por compatibilidad con quien todavía
    // llame a la API con el parámetro viejo.
    const uuidsSeleccionados = query.fincaUuids
      ? query.fincaUuids.split(',').map((u) => u.trim()).filter(Boolean)
      : query.fincaUuid
        ? [query.fincaUuid]
        : [];

    const fincasSeleccionadas = uuidsSeleccionados.length > 0
      ? await Finca.findAll({ where: { uuid: { [Op.in]: uuidsSeleccionados } }, attributes: ['id', 'uuid', 'codigo', 'nombre'], raw: true })
      : [];
    for (const f of fincasSeleccionadas) assertFincaPermitida(user, f.id);

    const fincaIdsFiltro = fincasSeleccionadas.length > 0
      ? await expandirFincaIds(fincasSeleccionadas.map((f) => f.id))
      : getFincaIdsPermitidas(user);
    const hoy = new Date();

    const anios = query.anios
      ? query.anios.split(',').map(Number).filter(Boolean)
      : [query.anio ? Number(query.anio) : hoy.getFullYear()];

    // Fincas sobre las que se calculan las hectáreas (sin restricción de usuario = todas).
    const fincaIdsParaHa = fincaIdsFiltro || (await Finca.findAll({ attributes: ['id'], raw: true })).map((f) => f.id);
    const redondear = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
    const { loteIds: lotesOrganicos, esOrganico } = await cargarClasificador(fincaIdsFiltro);

    const resultados = await Promise.all(
      anios.map(async (anio) => {
        const semanas = await semanaRepository.findAllByAnio(anio);
        if (semanas.length === 0) return null;

        const totalesPorSemana = await racimoMovimientoRepository.getEmbolsePorSemana({
          semanaIds: semanas.map((s) => s.id),
          fincaIds: fincaIdsFiltro,
          tipo,
          campo,
          motivoRepiqueId,
          edadSemanas: edadesSeleccionadas,
        });

        // Por hectárea: por cada semana, embolsado de las fincas con área ÷ hectáreas vigentes de esas fincas. En el año, por finca:
        // suma de los embolses por hectárea semanales.
        const porFincaSemana = await racimoMovimientoRepository.getEmbolsePorFincaYSemana({
          fincaIds: fincaIdsFiltro,
          semanaEmbolseIds: semanas.map((s) => s.id),
          tipo,
          campo,
          motivoRepiqueId,
          edadSemanas: edadesSeleccionadas,
        });
        const haPorFinca = await hectareasPorFincaYSemana(fincaIdsParaHa, semanas);
        const numDen = new Map(); // semanaId -> { num, den }
        // Promedio semanal del año por finca: media de (embolsado ÷ hectáreas) desde la S1 hasta la última semana con
        // registros del año (las semanas futuras no cuentan; las intermedias sin embolse cuentan como 0).
        const ultimaSemanaConRegistro = Math.max(0, ...semanas.filter((s) => (totalesPorSemana.get(s.id) || 0) > 0).map((s) => s.numeroSemana));
        const acumAnual = new Map(); // fincaId -> { embolse, hectareas, n }
        for (const [fincaId, haSemanas] of haPorFinca) {
          for (const s of semanas) {
            const ha = haSemanas.get(s.id) || 0;
            if (ha <= 0) continue;
            const e = porFincaSemana.get(`${fincaId}-${s.id}`) || 0;
            const acc = numDen.get(s.id) || { num: 0, den: 0 };
            acc.num += e;
            acc.den += ha;
            numDen.set(s.id, acc);
            if (s.numeroSemana <= ultimaSemanaConRegistro) {
              const a = acumAnual.get(fincaId) || { embolse: 0, hectareas: 0, n: 0 };
              a.embolse += e;
              a.hectareas += ha;
              a.n += 1;
              acumAnual.set(fincaId, a);
            }
          }
        }
        // Embolse por ha del año: embolses del año ÷ promedio de las hectáreas en producción de esas semanas.
        const porFincaAnual = new Map();
        for (const [fincaId, a] of acumAnual) if (a.n > 0 && a.hectareas > 0) porFincaAnual.set(fincaId, a.embolse / (a.hectareas / a.n));

        // Parte orgánica de cada semana: depende de la cinta del racimo, no de cuándo se registró el movimiento.
        const organicoPorSemana = new Map();
        const deLotesOrganicos = await racimoMovimientoRepository.getTotalesPorLoteYCinta({
          loteIds: lotesOrganicos,
          semanaIds: semanas.map((s) => s.id),
          fincaIds: fincaIdsFiltro,
          tipo,
          campo,
          motivoRepiqueId,
          edadSemanas: edadesSeleccionadas,
        });
        if (deLotesOrganicos.length) {
          const fechaCinta = new Map(
            (await Semana.findAll({ where: { id: { [Op.in]: [...new Set(deLotesOrganicos.map((f) => f.semanaEmbolseId))] } }, attributes: ['id', 'fechaInicio'], raw: true })).map((s) => [s.id, s.fechaInicio]),
          );
          for (const f of deLotesOrganicos) {
            if (esOrganico(f.loteId, fechaCinta.get(f.semanaEmbolseId))) organicoPorSemana.set(f.semanaId, (organicoPorSemana.get(f.semanaId) || 0) + f.total);
          }
        }

        const puntos = semanas.map((s) => {
          const total = totalesPorSemana.get(s.id);
          const nd = numDen.get(s.id);
          return {
            numeroSemana: s.numeroSemana,
            totalEmbolsado: total ?? null,
            // null = esa semana no había lotes orgánicos (o no hay registros): la línea no se dibuja.
            organico: total === undefined || (!organicoPorSemana.has(s.id) && !lotesOrganicos.some((id) => esOrganico(id, s.fechaInicio))) ? null : organicoPorSemana.get(s.id) || 0,
            hectareas: nd ? redondear(nd.den, 2) : null,
            porHectarea: nd && nd.den > 0 && total !== undefined && total !== null ? redondear(nd.num / nd.den, 2) : null,
            codigo: s.codigo,
            color: s.color,
            fechaInicio: s.fechaInicio,
            // uuid de la semana (según `campo`: de embolse o de registro) —
            // para poder hacerle clic a un punto del gráfico y filtrar el
            // resto de la página por esa semana puntual.
            uuid: s.uuid,
          };
        });

        return {
          anio,
          totalAnual: puntos.reduce((acc, p) => acc + (p.totalEmbolsado || 0), 0),
          totalOrganico: puntos.reduce((acc, p) => acc + (p.organico || 0), 0),
          puntos,
          semanaIds: semanas.map((s) => s.id),
          porFincaAnual,
        };
      }),
    );

    const aniosValidos = resultados.filter(Boolean);
    if (aniosValidos.length === 0) {
      throw ApiError.notFound(`No hay semanas registradas para los años solicitados`);
    }

    // Ranking de fincas (embolsado total de los años seleccionados,
    // sumados) — se calcula siempre sobre el alcance filtrado (todas las
    // permitidas, o solo las elegidas); el frontend decide si vale la pena
    // mostrarlo según cuántas filas tenga (con una sola finca no aporta).
    const semanaIdsTodas = aniosValidos.flatMap((a) => a.semanaIds);
    const totalPorFinca = await racimoMovimientoRepository.getEmbolseTotalPorFinca({
      fincaIds: fincaIdsFiltro,
      semanaEmbolseIds: semanaIdsTodas,
      tipo,
      campo,
      motivoRepiqueId,
      edadSemanas: edadesSeleccionadas,
    });
    const fincasConDato = await Finca.findAll({
      where: { id: { [Op.in]: [...totalPorFinca.keys()] } },
      attributes: ['id', 'codigo', 'nombre'],
      raw: true,
    });
    const rankingFincas = fincasConDato.map((f) => ({
      fincaId: f.id,
      codigo: f.codigo,
      nombre: f.nombre,
      totalEmbolsado: totalPorFinca.get(f.id) || 0,
      // Embolse por hectárea de cada año seleccionado: { [anio]: valor | null }.
      porHectareaAnual: Object.fromEntries(
        aniosValidos.map((a) => [a.anio, a.porFincaAnual.has(f.id) ? redondear(a.porFincaAnual.get(f.id), 1) : null]),
      ),
    }));

    // Ranking semana vs. semana anterior: la semana de embolse elegida
    // (`semanaUuid`), o por defecto la última que tiene movimientos reales
    // (mismo criterio que "Saldo y Movimientos" — ver
    // getReporteMovimientosSemana), comparada contra la inmediatamente
    // anterior.
    let rankingSemanal = null;
    const semanaRef = query.semanaUuid
      ? await findSemanaByUuidOrFail(query.semanaUuid)
      : await racimoMovimientoRepository.getUltimaSemanaConMovimientos({ fincaIds: fincaIdsFiltro });
    if (semanaRef) {
      const parArr = await semanaRepository.findUltimasN(semanaRef.id, 2);
      const semanaAnterior = parArr.length === 2 ? parArr[0] : null;
      const semanaIdsPar = semanaAnterior ? [semanaRef.id, semanaAnterior.id] : [semanaRef.id];
      const porFincaYSemana = await racimoMovimientoRepository.getEmbolsePorFincaYSemana({
        fincaIds: fincaIdsFiltro,
        semanaEmbolseIds: semanaIdsPar,
        tipo,
        campo,
        motivoRepiqueId,
        edadSemanas: edadesSeleccionadas,
      });
      const fincasParaComparar = fincasSeleccionadas.length > 0 ? fincasSeleccionadas : fincasConDato;
      rankingSemanal = {
        semana: { uuid: semanaRef.uuid, codigo: semanaRef.codigo },
        semanaAnterior: semanaAnterior ? { uuid: semanaAnterior.uuid, codigo: semanaAnterior.codigo } : null,
        fincas: fincasParaComparar.map((f) => {
          const actual = porFincaYSemana.get(`${f.id}-${semanaRef.id}`) || 0;
          const anterior = semanaAnterior ? porFincaYSemana.get(`${f.id}-${semanaAnterior.id}`) || 0 : 0;
          return {
            fincaId: f.id,
            codigo: f.codigo,
            nombre: f.nombre,
            actual,
            anterior,
            // null = sin base de comparación (semana anterior en 0, o sin
            // semana anterior) — distinto de "0%", que sí es un dato real.
            variacionPct: !semanaAnterior || anterior === 0 ? null : Math.round(((actual - anterior) / anterior) * 10000) / 100,
          };
        }),
      };
    }

    // Desglose por motivo de repique (para el gráfico de barras clicable de
    // "Gráfico de Repiques") — solo aplica a REPIQUE. Si el usuario eligió
    // una semana puntual (`semanaUuid`), el desglose se acota a esa semana
    // (para que las barras respondan al filtro, no se queden con el total
    // del año entero); sin semana elegida, trae todo el alcance filtrado.
    // No se descuenta el motivo ya seleccionado (si el usuario le hizo clic
    // a una barra) — igual que un gráfico de barras en Power BI, que se
    // queda mostrando todas las categorías aunque una esté marcada como
    // filtro activo.
    const semanaIdsParaMotivos = query.semanaUuid && semanaRef ? [semanaRef.id] : semanaIdsTodas;
    // motivosRepique no se filtra por motivoRepiqueId (su propia dimension —
    // ver comentario de arriba, estilo Power BI), pero si por edadSemanas
    // (una dimension distinta, es correcto que la respete).
    const motivosRepique = tipo === 'REPIQUE'
      ? (await racimoMovimientoRepository.getTotalPorMotivoRepique({ fincaIds: fincaIdsFiltro, semanaIds: semanaIdsParaMotivos, campo, edadSemanas: edadesSeleccionadas }))
        .sort((a, b) => b.total - a.total)
      : null;

    // Desglose por edad (mismo alcance/filtros que motivosRepique: semana
    // elegida si hay, finca(s), y el motivo ya seleccionado si lo hay — para
    // que responda a los mismos filtros que el resto de la pantalla). No se
    // filtra por edadSemanas (su propia dimension), mismo criterio que
    // motivosRepique con motivoRepiqueId.
    const edadesRepique = tipo === 'REPIQUE'
      ? await racimoMovimientoRepository.getTotalPorEdadRepique({ fincaIds: fincaIdsFiltro, semanaIds: semanaIdsParaMotivos, campo, motivoRepiqueId })
      : null;

    // Vista por lotes (`porLote=1`, con UNA finca elegida): una serie por lote con su embolsado semana a semana, del primer año pedido.
    let porLote = null;
    if (query.porLote && fincasSeleccionadas.length === 1) {
      const anioLote = aniosValidos[0].anio;
      const semanasLote = await semanaRepository.findAllByAnio(anioLote);
      const porLoteSemana = await racimoMovimientoRepository.getEmbolsePorLoteYSemana({
        semanaIds: semanasLote.map((s) => s.id),
        fincaIds: fincaIdsFiltro,
        tipo,
        campo,
        motivoRepiqueId,
        edadSemanas: edadesSeleccionadas,
      });
      const loteIds = [...new Set([...porLoteSemana.keys()].map((k) => Number(k.split('-')[0])))];
      const lotes = loteIds.length
        ? await Lote.findAll({ where: { id: { [Op.in]: loteIds } }, attributes: ['id', 'uuid', 'nombre', 'codigo'], raw: true, paranoid: false })
        : [];
      lotes.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }));
      porLote = {
        anio: anioLote,
        lotes: lotes.map((l) => ({
          uuid: l.uuid,
          nombre: l.nombre,
          codigo: l.codigo,
          total: semanasLote.reduce((t, s) => t + (porLoteSemana.get(`${l.id}-${s.id}`) || 0), 0),
          puntos: semanasLote.map((s) => ({ numeroSemana: s.numeroSemana, codigo: s.codigo, total: porLoteSemana.get(`${l.id}-${s.id}`) ?? null })),
        })),
      };
    }

    return {
      porLote,
      finca: fincasSeleccionadas.length === 1 ? { uuid: fincasSeleccionadas[0].uuid, codigo: fincasSeleccionadas[0].codigo, nombre: fincasSeleccionadas[0].nombre } : null,
      fincasSeleccionadas: fincasSeleccionadas.map((f) => ({ uuid: f.uuid, codigo: f.codigo, nombre: f.nombre })),
      anios: aniosValidos.map(({ semanaIds: _semanaIds, porFincaAnual: _porFincaAnual, ...resto }) => resto),
      rankingFincas,
      rankingSemanal,
      motivosRepique,
      motivosSeleccionados: motivosSeleccionadosDb.map((m) => m.uuid),
      edadesRepique,
      edadesSeleccionadas,
    };
  },

  // Edita una línea ya registrada — SOLO Administrador (además del permiso de la ruta). Lo que no venga en el payload se conserva. Valida que
  // el lote sea de la finca, los motivos según el tipo y que ninguna de las dos cohortes afectadas (la de antes y la de después del cambio)
  // quede con saldo negativo, salvo que se confirme `forzarSaldoNegativo`.
  async updateMovimiento(uuid, payload, actorId, user) {
    if (!(user?.roles || []).includes(ROLES.ADMINISTRADOR)) {
      throw ApiError.forbidden('Solo un administrador puede editar movimientos de racimos');
    }
    const movimiento = await this.getMovimientoByUuid(uuid, user);
    const finca = payload.fincaUuid ? await findFincaByUuidOrFail(payload.fincaUuid) : await Finca.findByPk(movimiento.fincaId);
    assertFincaPermitida(user, finca.id);
    const lote = payload.loteUuid ? await findLoteByUuidOrFail(payload.loteUuid) : await Lote.findByPk(movimiento.loteId);
    if (lote.fincaId !== finca.id) throw ApiError.badRequest('El lote no pertenece a la finca elegida');
    const semanaEmbolseId = payload.semanaEmbolseUuid ? (await findSemanaByUuidOrFail(payload.semanaEmbolseUuid)).id : movimiento.semanaEmbolseId;
    const semanaRegistroId = payload.semanaRegistroUuid ? (await findSemanaByUuidOrFail(payload.semanaRegistroUuid)).id : movimiento.semanaRegistroId;
    const tipo = payload.tipo || movimiento.tipo;
    const cantidad = payload.cantidad !== undefined ? Number(payload.cantidad) : Number(movimiento.cantidad);

    // Motivos: si el payload no trae ninguno y el tipo no cambió, se conservan los actuales.
    let motivos;
    if (payload.motivoRepiqueUuid === undefined && payload.motivoRecuseUuid === undefined && tipo === movimiento.tipo) {
      motivos = { motivoRepiqueId: movimiento.motivoRepiqueId, motivoRecuseId: movimiento.motivoRecuseId };
    } else {
      motivos = await resolveMotivos(tipo, { motivoRepiqueUuid: payload.motivoRepiqueUuid || null, motivoRecuseUuid: payload.motivoRecuseUuid || null });
    }

    // Al editar un corte también rige la edad mínima de 8 semanas.
    if ((tipo === 'PROCESADO' || tipo === 'RECUSE') && !movimiento.esAjuste) {
      const [se, sr] = await Promise.all([Semana.findByPk(semanaEmbolseId), Semana.findByPk(semanaRegistroId)]);
      const edad = se && sr ? Math.round((new Date(sr.fechaInicio) - new Date(se.fechaInicio)) / (7 * 86400000)) + 1 : null;
      if (edad !== null && edad < EDAD_MINIMA_CORTE_SEMANAS) {
        throw ApiError.badRequest(`El racimo tiene ${edad} semana(s) de edad — no se puede registrar el corte antes de las ${EDAD_MINIMA_CORTE_SEMANAS} semanas`);
      }
    }

    // Saldos de las cohortes afectadas sin esta línea, y con la línea ya editada.
    const efecto = tipo === 'EMBOLSE' ? cantidad : -cantidad;
    const nueva = { fincaId: finca.id, loteId: lote.id, semanaEmbolseId };
    const anterior = { fincaId: movimiento.fincaId, loteId: movimiento.loteId, semanaEmbolseId: movimiento.semanaEmbolseId };
    const mismaCohorte = nueva.fincaId === anterior.fincaId && nueva.loteId === anterior.loteId && nueva.semanaEmbolseId === anterior.semanaEmbolseId;
    const saldoNueva = (await racimoMovimientoRepository.getSaldoCohorte(nueva, { excludeId: movimiento.id })) + efecto;
    const saldoAnterior = mismaCohorte ? saldoNueva : await racimoMovimientoRepository.getSaldoCohorte(anterior, { excludeId: movimiento.id });
    if (!payload.forzarSaldoNegativo && (saldoNueva < 0 || saldoAnterior < 0)) {
      throw ApiError.badRequest(
        `El cambio deja la cohorte con saldo negativo (${Math.min(saldoNueva, saldoAnterior)}). Confírmalo para guardarlo de todas formas.`,
        { saldoNegativo: true },
      );
    }

    await racimoMovimientoRepository.update(movimiento, {
      fincaId: finca.id,
      loteId: lote.id,
      semanaEmbolseId,
      semanaRegistroId,
      tipo,
      ...motivos,
      cantidad,
      fecha: payload.fecha || movimiento.fecha,
      observacion: payload.observacion !== undefined ? payload.observacion : movimiento.observacion,
      updatedBy: actorId,
    });
    return this.getMovimientoByUuid(uuid, user);
  },

  // Requiere el permiso racimo_movimiento.eliminar (ya lo exige la ruta).
  // Además, un usuario no-administrador solo puede borrar movimientos de una
  // semana que NO esté liquidada para esa finca — misma regla que ya aplica
  // a crear. El administrador puede borrar cualquier movimiento, de
  // cualquier semana, liquidada o no.
  async deleteMovimiento(uuid, actorId, user) {
    const movimiento = await this.getMovimientoByUuid(uuid, user);

    await assertSemanaNoLiquidada(movimiento.fincaId, movimiento.semanaRegistroId, user);

    await racimoMovimientoRepository.softDelete(movimiento, actorId);
  },

  // Elimina varios movimientos de una sola vez (checkboxes en la tabla de
  // Movimientos, solo visibles con el permiso racimo_movimiento.eliminar_masivo
  // — admin por defecto). Todo o nada: si CUALQUIER fila no se puede
  // eliminar (no existe, no es de una finca permitida, o es histórica sin
  // permiso para tocar histórico), no se borra NINGUNA — misma lógica que
  // crearMovimientosEnLote, para no dejar un borrado a medias sin que quede
  // claro cuáles filas sí se fueron.
  async deleteMovimientosEnLote(uuids, actorId, user) {
    if (!Array.isArray(uuids) || uuids.length === 0) {
      throw ApiError.badRequest('Debes indicar al menos un movimiento');
    }

    const movimientos = [];
    for (let i = 0; i < uuids.length; i++) {
      const nro = i + 1;
      try {
        const movimiento = await this.getMovimientoByUuid(uuids[i], user);
        await assertSemanaNoLiquidada(movimiento.fincaId, movimiento.semanaRegistroId, user);
        movimientos.push(movimiento);
      } catch (error) {
        throw ApiError.badRequest(`Línea ${nro}: ${error.message}`);
      }
    }

    await sequelize.transaction(async (transaction) => {
      for (const movimiento of movimientos) {
        await racimoMovimientoRepository.softDelete(movimiento, actorId, { transaction });
      }
    });

    return movimientos.length;
  },

  // Inventario por cohorte (finca + lote + semana de embolse): totales de
  // cada tipo de movimiento y saldo vigente, para las últimas
  // `cantidadSemanas` semanas de embolse contando desde `semanaActual`.
  async getInventario(query, user) {
    const fincaId = query.fincaUuid ? (await findFincaByUuidOrFail(query.fincaUuid)).id : undefined;
    if (fincaId) assertFincaPermitida(user, fincaId);
    const fincaIds = fincaId ? await expandirFincaIds([fincaId]) : getFincaIdsPermitidas(user);
    const loteId = query.loteUuid ? (await findLoteByUuidOrFail(query.loteUuid)).id : undefined;

    const semanaActual = query.semanaActualUuid
      ? await findSemanaByUuidOrFail(query.semanaActualUuid)
      : await semanaRepository.findByFecha(new Date().toISOString().slice(0, 10));
    if (!semanaActual) throw ApiError.notFound('No hay una semana registrada para la fecha actual');

    const cantidadSemanas = query.cantidadSemanas ? Number(query.cantidadSemanas) : 12;
    const semanasEmbolse = await semanaRepository.findUltimasN(semanaActual.id, cantidadSemanas);
    const semanaEmbolseIds = semanasEmbolse.map((s) => s.id);

    const movimientos = await racimoMovimientoRepository.findMovimientosParaInventario({
      fincaIds,
      loteId,
      semanaEmbolseIds,
    });

    const cohortes = new Map();
    for (const m of movimientos) {
      const key = `${m.fincaId}-${m.loteId}-${m.semanaEmbolseId}`;
      if (!cohortes.has(key)) {
        cohortes.set(key, {
          finca: m.finca,
          lote: m.lote,
          semanaEmbolseId: m.semanaEmbolseId,
          totalEmbolsado: 0,
          totalRepicado: 0,
          totalRecusado: 0,
          totalProcesado: 0,
        });
      }
      const c = cohortes.get(key);
      if (m.tipo === 'EMBOLSE') c.totalEmbolsado += m.cantidad;
      else if (m.tipo === 'REPIQUE') c.totalRepicado += m.cantidad;
      else if (m.tipo === 'RECUSE') c.totalRecusado += m.cantidad;
      else if (m.tipo === 'PROCESADO') c.totalProcesado += m.cantidad;
    }

    const semanaPorId = new Map(semanasEmbolse.map((s) => [s.id, s]));
    const items = Array.from(cohortes.values()).map((c) => {
      const semana = semanaPorId.get(c.semanaEmbolseId);
      const edadSemanas =
        Math.round((new Date(semanaActual.fechaInicio) - new Date(semana.fechaInicio)) / (7 * 86400000)) + 1;
      return {
        finca: c.finca,
        lote: c.lote,
        semanaEmbolse: {
          uuid: semana.uuid,
          codigo: semana.codigo,
          anio: semana.anio,
          numeroSemana: semana.numeroSemana,
          color: semana.color,
        },
        edadSemanas,
        totalEmbolsado: c.totalEmbolsado,
        totalRepicado: c.totalRepicado,
        totalRecusado: c.totalRecusado,
        totalProcesado: c.totalProcesado,
        saldo: c.totalEmbolsado - c.totalRepicado - c.totalRecusado - c.totalProcesado,
      };
    });

    return {
      semanaActual: {
        uuid: semanaActual.uuid,
        codigo: semanaActual.codigo,
        anio: semanaActual.anio,
        numeroSemana: semanaActual.numeroSemana,
        color: semanaActual.color || calcularColorSemana(semanaActual.anio, semanaActual.numeroSemana),
      },
      semanasEmbolse: semanasEmbolse.map((s) => ({
        uuid: s.uuid,
        codigo: s.codigo,
        anio: s.anio,
        numeroSemana: s.numeroSemana,
        color: s.color,
      })),
      items,
    };
  },
};

export default racimoMovimientoService;

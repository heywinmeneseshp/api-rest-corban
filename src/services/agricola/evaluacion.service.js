import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Planta, User, TipoEvaluacion, Semana, Finca, Lote } from '../../database/associations.js';
import { evaluacionRepository } from '../../repositories/agricola/evaluacion.repository.js';
import { objetivoEvaluacionRepository } from '../../repositories/agricola/objetivoEvaluacion.repository.js';
import { objetivoEvaluacionService } from './objetivoEvaluacion.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { getFincaIdsPermitidas, assertFincaPermitida, expandirFincaIds } from '../../utils/fincaScope.js';
import { adjuntarTotales, adjuntarValoresPorHoja, calcularIndicadorHoja } from './sumaBrutaTotal.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { fracLimiteService } from './fracLimite.service.js';
import { mailService } from '../sistema/mail.service.js';
import { semanasEntre } from '../../utils/edadPlanta.js';
import { resolverDestinatarios } from '../../utils/resolverDestinatarios.js';

const HOJAS_INDICADOR = [3, 5];
import { calcularIndiceInfeccion } from './indiceInfeccion.js';

// Trae la planta con su loteId para poder validar la finca del usuario sin
// otra consulta.
const findPlantaConLoteByUuidOrFail = async (uuid) => {
  const planta = await Planta.findOne({ where: { uuid }, include: [{ model: Lote, as: 'lote', attributes: ['id', 'fincaId'] }] });
  if (!planta) throw ApiError.notFound('Planta no encontrada');
  return planta;
};

const findTipoEvaluacionByUuidOrFail = async (uuid) => {
  const tipo = await TipoEvaluacion.findOne({ where: { uuid } });
  if (!tipo) throw ApiError.notFound('Tipo de evaluación no encontrado');
  return tipo;
};

const findSemanaByUuidOrFail = async (uuid) => {
  const semana = await Semana.findOne({ where: { uuid } });
  if (!semana) throw ApiError.notFound('Semana no encontrada');
  return semana;
};

const findUsuarioByUuidOrFail = async (uuid) => {
  const usuario = await User.findOne({ where: { uuid } });
  if (!usuario) throw ApiError.notFound('Usuario evaluador no encontrado');
  return usuario;
};

const findFincaByUuidOrFail = async (uuid) => {
  const finca = await Finca.findOne({ where: { uuid } });
  if (!finca) throw ApiError.notFound('Finca no encontrada');
  return finca;
};

// `query.fincaUuid` puede traer varias fincas separadas por coma (mismo
// criterio que clima.service.js) — para sumarlas en una sola línea de
// comparación en vez de una por finca. Sin `fincaUuid`, usa las fincas
// permitidas del usuario (null = todas, sin restricción).
const resolverFincaIds = async (query, user) => {
  if (!query.fincaUuid) return getFincaIdsPermitidas(user);
  const uuids = query.fincaUuid.split(',');
  const fincasEncontradas = await Finca.findAll({ where: { uuid: uuids } });
  if (fincasEncontradas.length === 0) throw ApiError.notFound('Finca no encontrada');
  fincasEncontradas.forEach((f) => assertFincaPermitida(user, f.id));
  return expandirFincaIds(fincasEncontradas.map((f) => f.id));
};

const findLoteByUuidOrFail = async (uuid) => {
  const lote = await Lote.findOne({ where: { uuid } });
  if (!lote) throw ApiError.notFound('Lote no encontrado');
  return lote;
};

// Filtros comunes de las gráficas de Indicadores: finca, evaluador y hasta qué semana del año.
export async function filtrosIndicadores(query) {
  const fincaId = query.fincaUuid ? (await sequelize.query('SELECT id FROM fincas WHERE uuid = :u', { replacements: { u: query.fincaUuid }, type: QueryTypes.SELECT }))[0]?.id ?? -1 : null;
  const usuarioId = query.usuarioUuid ? (await sequelize.query('SELECT id FROM users WHERE uuid = :u', { replacements: { u: query.usuarioUuid }, type: QueryTypes.SELECT }))[0]?.id ?? -1 : null;
  const hasta = Number(query.hastaSemana) || null;
  return { fincaId, usuarioId, hasta };
}

// Semanas del periodo de una gráfica de Indicadores (también las que no tienen datos): las del año hasta la semana elegida
// (o hasta hoy), o con `ultimas52` las 52 semanas que terminan en la semana elegida (o en la actual). `mes` por el calendario
// de semanas: el de su jueves (en 2027 la semana que empieza en junio va en junio).
export async function semanasDelPeriodo(query, anio, hasta) {
  const finSemana = hasta ? (await sequelize.query('SELECT fecha_fin AS fin FROM semanas WHERE deleted_at IS NULL AND anio = :anio AND numero_semana = :hasta LIMIT 1', { replacements: { anio, hasta }, type: QueryTypes.SELECT }))[0]?.fin : null;
  const fin = finSemana ? ':finSemana' : 'CURDATE()';
  return sequelize.query(
    `SELECT s.id, s.codigo, s.numero_semana AS numeroSemana, s.fecha_fin AS fechaFin, IF(YEAR(s.fecha_inicio) = 2027 AND MONTH(s.fecha_inicio) = 6, '2027-06', DATE_FORMAT(DATE_ADD(s.fecha_inicio, INTERVAL 3 DAY), '%Y-%m')) AS mes FROM semanas s
      WHERE s.deleted_at IS NULL AND ${query.ultimas52 ? `s.fecha_inicio <= ${fin} AND s.fecha_fin > DATE_SUB(${fin}, INTERVAL 52 WEEK)` : `s.anio = :anio AND s.fecha_inicio <= ${fin}`}
      ORDER BY s.fecha_inicio`,
    { replacements: { anio, finSemana }, type: QueryTypes.SELECT },
  );
}

// Emisión foliar: hojas que emite una planta por semana. Por cada planta de seguimiento se toman sus evaluaciones seguidas
// y en cada tramo hojas nuevas / semanas transcurridas (así una evaluación cada 2 semanas también cuenta bien). El ritmo es
// la suma de hojas nuevas entre la suma de semanas (un tramo de 2 semanas pesa el doble). Solo cuentan las plantas vigentes:
// por finca y número de planta, la creada más recientemente (código ...-S<semana>-<año>-<n°>); se descartan los tramos en
// que las hojas bajan (error de digitación) o de más de 4 semanas. Ventana: las 4 semanas que terminan en `hasta`.
// Hojas de cada evaluación = hojas totales + candela (p. ej. 4 hojas y candela 0,4 = 4,4).
const SEMANAS_EMISION = 4;
const PATRON_PLANTA = /-S(\d+)-(\d{4})-(\d+)$/;
async function calcularEmisionFoliar({ fincaIds, loteId, hasta }) {
  if (Array.isArray(fincaIds) && !fincaIds.length) return null;
  const hastaD = new Date(`${String(hasta).slice(0, 10)}T00:00:00Z`);
  const desdeVentana = new Date(hastaD.getTime() - (SEMANAS_EMISION * 7 - 1) * 86400000).toISOString().slice(0, 10);
  // Se traen 4 semanas más atrás para tener la evaluación anterior del primer tramo.
  const desdeConsulta = new Date(hastaD.getTime() - (SEMANAS_EMISION * 2 * 7) * 86400000).toISOString().slice(0, 10);
  const filas = await sequelize.query(
    `SELECT p.id plantaId, p.codigo, l.id loteId, l.uuid loteUuid, l.nombre loteNombre, f.id fincaId, f.uuid fincaUuid, f.nombre fincaNombre, s.fecha_inicio fi, s.codigo semana, (ef.hojas_totales + COALESCE(ef.candela, 0)) hojas
       FROM emision_foliar ef
       JOIN evaluaciones e ON e.id = ef.evaluacion_id
       JOIN semanas s ON s.id = e.semana_id
       JOIN plantas p ON p.id = e.planta_id
       JOIN lotes l ON l.id = p.lote_id
       JOIN fincas f ON f.id = l.finca_id
      WHERE s.fecha_inicio BETWEEN :desde AND :hasta
        ${fincaIds ? 'AND f.id IN (:fincaIds)' : ''} ${loteId ? 'AND l.id = :loteId' : ''}
      ORDER BY p.id, s.fecha_inicio`,
    { replacements: { desde: desdeConsulta, hasta: String(hasta).slice(0, 10), fincaIds, loteId }, type: QueryTypes.SELECT },
  );
  // Planta vigente por finca + número.
  const vigente = new Map();
  for (const r of filas) {
    const m = PATRON_PLANTA.exec(r.codigo);
    if (!m) continue;
    const k = `${r.fincaId}|${m[3]}`;
    const orden = Number(m[2]) * 100 + Number(m[1]);
    const act = vigente.get(k);
    if (!act || orden > act.orden || (orden === act.orden && r.plantaId > act.id)) vigente.set(k, { orden, id: r.plantaId });
  }
  const vigentes = new Set([...vigente.values()].map((v) => v.id));
  const porPlanta = new Map();
  for (const r of filas) {
    if (PATRON_PLANTA.test(r.codigo) && !vigentes.has(r.plantaId)) continue;
    if (!porPlanta.has(r.plantaId)) porPlanta.set(r.plantaId, { ...r, ev: [] });
    porPlanta.get(r.plantaId).ev.push({ fi: String(r.fi).slice(0, 10), semana: r.semana, hojas: Number(r.hojas) });
  }
  const acum = () => ({ hojas: 0, semanas: 0, tramos: 0, plantas: new Set() });
  const total = acum();
  const porFinca = new Map();
  const porLote = new Map();
  let descartados = 0;
  // Detalle de cada tramo (las dos evaluaciones que se comparan), para mostrar de dónde sale el cálculo.
  const detalle = [];
  for (const p of porPlanta.values()) {
    for (let i = 1; i < p.ev.length; i++) {
      const a = p.ev[i - 1];
      const b = p.ev[i];
      if (b.fi < desdeVentana) continue;
      const ds = Math.round((new Date(`${b.fi}T00:00:00Z`) - new Date(`${a.fi}T00:00:00Z`)) / (7 * 86400000));
      const dh = Number((b.hojas - a.hojas).toFixed(2));
      if (ds <= 0) continue;
      const fila = { finca: p.fincaNombre, lote: p.loteNombre, planta: p.codigo, semanaAnterior: a.semana, semana: b.semana, hojasAnterior: a.hojas, hojas: b.hojas, hojasNuevas: dh, semanas: ds, ritmo: Number((dh / ds).toFixed(2)), descartado: null };
      if (ds > SEMANAS_EMISION || dh < 0) {
        descartados += 1;
        fila.descartado = dh < 0 ? 'Las hojas bajan (posible error de digitación)' : `Más de ${SEMANAS_EMISION} semanas entre evaluaciones`;
        detalle.push(fila);
        continue;
      }
      detalle.push(fila);
      for (const [mapa, clave] of [[null, null], [porFinca, p.fincaUuid], [porLote, p.loteUuid]]) {
        let x = total;
        if (mapa) {
          if (!mapa.has(clave)) mapa.set(clave, acum());
          x = mapa.get(clave);
        }
        x.hojas += dh;
        x.semanas += ds;
        x.tramos += 1;
        x.plantas.add(p.plantaId);
      }
    }
  }
  const salida = (x) => (x.semanas > 0 ? { ritmo: Number((x.hojas / x.semanas).toFixed(2)), plantas: x.plantas.size, tramos: x.tramos } : null);
  const aObjeto = (m) => Object.fromEntries([...m.entries()].map(([k, v]) => [k, salida(v)]));
  return {
    ...(salida(total) || { ritmo: null, plantas: 0, tramos: 0 }),
    descartados,
    desde: desdeVentana,
    hasta: String(hasta).slice(0, 10),
    porFinca: aObjeto(porFinca),
    porLote: aObjeto(porLote),
    detalle: detalle.sort((x, y) => String(x.finca).localeCompare(String(y.finca)) || String(x.lote).localeCompare(String(y.lote), 'es', { numeric: true }) || String(x.planta).localeCompare(String(y.planta)) || String(x.semana).localeCompare(String(y.semana))),
  };
}

export const evaluacionService = {
  // Fincas evaluadas por semana (Indicadores): cuántas fincas distintas tuvieron al menos una evaluación en cada semana del año
  // (por tipo de evaluación también), respetando las fincas que puede ver el usuario.
  // Hectáreas asperjadas por semana (Indicadores): de los comprobantes de aspersión no anulados, en la semana de la FECHA
  // PROGRAMADA de la aspersión (no la de registro de la ejecución, que a veces se hace días después). Con partes (ejecuciones
  // parciales), cada parte cuenta con la fecha programada de su aspersión.
  // Mapa de cobertura (Indicadores): fincas propias activas con coordenadas y estaciones meteorológicas activas. La estación no
  // guarda coordenadas: se ubica en la finca de su nombre («Estación Pantoja» → PANTOJA) o, si no, en su primera finca asignada.
  async mapaEstaciones(query, user) {
    const permitidas = getFincaIdsPermitidas(user);
    const fincas = await sequelize.query(
      `SELECT f.id, f.uuid, f.nombre, f.latitud AS lat, f.longitud AS lng
         FROM fincas f
        WHERE f.deleted_at IS NULL AND f.estado = 1 AND f.es_externa = 0 AND f.latitud IS NOT NULL AND f.longitud IS NOT NULL
          ${permitidas === null ? '' : permitidas.length ? 'AND f.id IN (:permitidas)' : 'AND 1 = 0'}
        ORDER BY f.nombre`,
      { replacements: { permitidas }, type: QueryTypes.SELECT },
    );
    const estaciones = await sequelize.query(
      `SELECT e.id, e.uuid, e.nombre, f.nombre AS finca, f.latitud AS lat, f.longitud AS lng
         FROM estaciones_meteorologicas e
         JOIN estacion_meteorologica_fincas ef ON ef.estacion_id = e.id
         JOIN fincas f ON f.id = ef.finca_id AND f.deleted_at IS NULL AND f.latitud IS NOT NULL
        WHERE e.deleted_at IS NULL AND e.estado = 1
        ORDER BY e.id, ef.id`,
      { type: QueryTypes.SELECT },
    );
    const sinTildes = (t) => String(t || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
    const porEstacion = new Map();
    for (const r of estaciones) {
      const actual = porEstacion.get(r.id);
      const coincide = sinTildes(r.nombre).includes(sinTildes(r.finca));
      if (!actual || (coincide && !actual.coincide)) porEstacion.set(r.id, { ...r, coincide });
    }
    const num = (v) => Number(v);
    // Celdas de la malla de Open-Meteo: la última celda de la que salió el dato de cada finca.
    const celdasFinca = await sequelize.query(
      `SELECT f.uuid AS fincaUuid, o.celda_latitud AS lat, o.celda_longitud AS lng
         FROM open_meteo_clima_diaria o
         JOIN fincas f ON f.id = o.finca_id
        JOIN (SELECT finca_id, MAX(id) AS id FROM open_meteo_clima_diaria WHERE celda_latitud IS NOT NULL GROUP BY finca_id) u ON u.id = o.id`,
      { type: QueryTypes.SELECT },
    );
    const permitidasUuid = new Set(fincas.map((f) => f.uuid));
    const celdas = new Map();
    for (const c of celdasFinca) {
      if (!permitidasUuid.has(c.fincaUuid)) continue;
      const clave = `${num(c.lat)},${num(c.lng)}`;
      const celda = celdas.get(clave) || { uuid: clave, lat: num(c.lat), lng: num(c.lng), fincaUuids: [] };
      if (!celda.fincaUuids.includes(c.fincaUuid)) celda.fincaUuids.push(c.fincaUuid);
      celdas.set(clave, celda);
    }
    return {
      celdas: [...celdas.values()].sort((a, b) => b.lat - a.lat).map((c, i) => ({ ...c, nombre: `Celda ${i + 1}` })),
      fincas: fincas.map((f) => ({ uuid: f.uuid, nombre: f.nombre, lat: num(f.lat), lng: num(f.lng) })),
      estaciones: [...porEstacion.values()].map((e) => ({ uuid: e.uuid, nombre: e.nombre, finca: e.finca, lat: num(e.lat), lng: num(e.lng) })),
    };
  },

  // Ciclos de aspersión por finca en las últimas 52 semanas: cada comprobante (no anulado) es un ciclo,
  // con la fecha programada de su última aspersión.
  async ciclosPorFinca(query, user) {
    const permitidas = getFincaIdsPermitidas(user);
    const filtro = permitidas === null ? '' : permitidas.length ? 'AND f.id IN (:permitidas)' : 'AND 1 = 0';
    // Con anio: las semanas de ese año (calendario de semanas); sin anio: las últimas 52 semanas hasta hoy.
    // Con hastaSemana (y anio): las 52 semanas que terminan en esa semana, o las de ese año hasta esa semana.
    const anio = Number(query.anio) || null;
    const { fincaId, hasta } = await filtrosIndicadores(query);
    const finSemana = hasta && anio ? (await sequelize.query('SELECT fecha_fin AS fin FROM semanas WHERE deleted_at IS NULL AND anio = :anio AND numero_semana = :hasta LIMIT 1', { replacements: { anio, hasta }, type: QueryTypes.SELECT }))[0]?.fin : null;
    const fin = finSemana ? ':finSemana' : 'CURDATE()';
    const rango = anio && !query.ultimas52
      ? `EXISTS (SELECT 1 FROM semanas s WHERE s.deleted_at IS NULL AND s.anio = :anio ${hasta ? 'AND s.numero_semana <= :hasta' : ''} AND DATE(y.fecha) BETWEEN s.fecha_inicio AND s.fecha_fin)`
      : `DATE(y.fecha) > DATE_SUB(${fin}, INTERVAL 52 WEEK) AND DATE(y.fecha) <= ${fin}`;
    const filas = await sequelize.query(
      `SELECT f.uuid, f.nombre, COUNT(*) AS ciclos, MAX(y.fecha) AS ultimo, MIN(y.fecha) AS primero
         FROM (
          SELECT x.comprobanteId, x.finca_id, MAX(x.fecha) AS fecha
          FROM (
           SELECT c.id AS comprobanteId, ap.fecha, ap.finca_id
             FROM comprobante_aspersion_partes p JOIN comprobantes_aspersion c ON c.id = p.comprobante_id
             JOIN aspersion_programaciones ap ON ap.id = COALESCE(p.aspersion_programacion_id, c.aspersion_programacion_id)
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
           UNION ALL
           SELECT c.id, a2.fecha, a2.finca_id
             FROM comprobantes_aspersion c JOIN aspersion_programaciones a2 ON a2.id = c.aspersion_programacion_id
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
              AND NOT EXISTS (SELECT 1 FROM comprobante_aspersion_partes p2 WHERE p2.comprobante_id = c.id)
          ) x
          GROUP BY x.comprobanteId, x.finca_id
         ) y
         JOIN fincas f ON f.id = y.finca_id
        WHERE ${rango} ${filtro} ${fincaId ? 'AND f.id = :fincaId' : ''}
          AND f.id IN (SELECT COALESCE(o.finca_id, lo.finca_id) FROM objetivos_evaluacion o LEFT JOIN lotes lo ON lo.id = o.lote_id WHERE o.deleted_at IS NULL AND o.estado = 1)
        GROUP BY f.id
        ORDER BY ciclos DESC, f.nombre`,
      { replacements: { permitidas, anio, hasta, fincaId, finSemana }, type: QueryTypes.SELECT },
    );
    // Solo las fincas con objetivos de evaluación activos; también las que no tienen ciclos en el periodo (en 0).
    const todas = await sequelize.query(
      `SELECT f.uuid, f.nombre FROM fincas f
        WHERE f.deleted_at IS NULL AND f.estado = 1 AND f.es_externa = 0 ${filtro} ${fincaId ? 'AND f.id = :fincaId' : ''}
          AND f.id IN (SELECT COALESCE(o.finca_id, lo.finca_id) FROM objetivos_evaluacion o LEFT JOIN lotes lo ON lo.id = o.lote_id WHERE o.deleted_at IS NULL AND o.estado = 1)`,
      { replacements: { permitidas, fincaId }, type: QueryTypes.SELECT },
    );
    const conCiclos = new Set(filas.map((r) => r.uuid));
    return [
      ...filas.map((r) => ({ uuid: r.uuid, finca: r.nombre, ciclos: Number(r.ciclos), ultimo: r.ultimo, primero: r.primero })),
      ...todas
        .filter((f) => !conCiclos.has(f.uuid))
        .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))
        .map((f) => ({ uuid: f.uuid, finca: f.nombre, ciclos: 0, ultimo: null })),
    ];
  },

  async areasAsperjadasPorSemana(query, user) {
    const anio = Number(query.anio) || new Date().getFullYear();
    const { fincaId, hasta } = await filtrosIndicadores(query);
    const permitidas = getFincaIdsPermitidas(user);
    const filtro = permitidas === null ? '' : permitidas.length ? 'AND a.finca_id IN (:permitidas)' : 'AND 1 = 0';
    const semanasPeriodo = await semanasDelPeriodo(query, anio, hasta);
    if (!semanasPeriodo.length) return [];
    const semanaIds = semanasPeriodo.map((x) => x.id);
    const filas = await sequelize.query(
      `SELECT s.codigo, s.numero_semana AS numeroSemana, IF(YEAR(s.fecha_inicio) = 2027 AND MONTH(s.fecha_inicio) = 6, '2027-06', DATE_FORMAT(DATE_ADD(s.fecha_inicio, INTERVAL 3 DAY), '%Y-%m')) AS mes, f.nombre AS finca, SUM(x.ha) AS ha
         FROM (
           SELECT ap.fecha, p.hectareas AS ha, c.aspersion_programacion_id AS aspId
             FROM comprobante_aspersion_partes p JOIN comprobantes_aspersion c ON c.id = p.comprobante_id
             JOIN aspersion_programaciones ap ON ap.id = COALESCE(p.aspersion_programacion_id, c.aspersion_programacion_id)
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
           UNION ALL
           SELECT a2.fecha, COALESCE(c.hectareas_aplicadas, c.hectareas_programadas), c.aspersion_programacion_id
             FROM comprobantes_aspersion c JOIN aspersion_programaciones a2 ON a2.id = c.aspersion_programacion_id
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
              AND NOT EXISTS (SELECT 1 FROM comprobante_aspersion_partes p2 WHERE p2.comprobante_id = c.id)
         ) x
         JOIN aspersion_programaciones a ON a.id = x.aspId
         JOIN fincas f ON f.id = a.finca_id
         JOIN semanas s ON s.deleted_at IS NULL AND DATE(x.fecha) BETWEEN s.fecha_inicio AND s.fecha_fin
        WHERE s.id IN (:semanaIds) ${filtro} ${fincaId ? 'AND f.id = :fincaId' : ''}
        GROUP BY s.id, f.id
        ORDER BY s.fecha_inicio, f.nombre`,
      { replacements: { semanaIds, permitidas, fincaId }, type: QueryTypes.SELECT },
    );
    const porSemana = new Map(semanasPeriodo.map((x) => [x.codigo, { semanaCodigo: x.codigo, numeroSemana: x.numeroSemana, mes: x.mes, hectareas: 0, porFinca: [] }]));
    for (const r of filas) {
      const w = porSemana.get(r.codigo) || { semanaCodigo: r.codigo, numeroSemana: r.numeroSemana, mes: r.mes, hectareas: 0, porFinca: [] };
      const ha = Math.round(Number(r.ha) * 100) / 100;
      w.hectareas = Math.round((w.hectareas + ha) * 100) / 100;
      w.porFinca.push({ finca: r.finca, hectareas: ha });
      porSemana.set(r.codigo, w);
    }
    return [...porSemana.values()];
  },

  async fincasEvaluadasPorSemana(query, user) {
    const anio = Number(query.anio) || new Date().getFullYear();
    const { fincaId, usuarioId, hasta } = await filtrosIndicadores(query);
    const permitidas = getFincaIdsPermitidas(user);
    const filtro = permitidas === null ? '' : permitidas.length ? 'AND l.finca_id IN (:permitidas)' : 'AND 1 = 0';
    const semanasPeriodo = await semanasDelPeriodo(query, anio, hasta);
    if (!semanasPeriodo.length) return [];
    const semanaIds = semanasPeriodo.map((x) => x.id);
    const filas = await sequelize.query(
      `SELECT s.codigo, s.numero_semana AS numeroSemana, s.fecha_inicio AS fechaInicio, l.finca_id AS fincaId, f.nombre AS finca,
              te.nombre AS tipo, COUNT(*) AS n
         FROM evaluaciones e
         JOIN semanas s ON s.id = e.semana_id
         JOIN plantas p ON p.id = e.planta_id
         JOIN lotes l ON l.id = p.lote_id
         JOIN fincas f ON f.id = l.finca_id
         LEFT JOIN tipos_evaluacion te ON te.id = e.tipo_evaluacion_id
        WHERE e.estado = 1 AND s.id IN (:semanaIds) ${filtro} ${fincaId ? 'AND l.finca_id = :fincaId' : ''} ${usuarioId ? 'AND e.usuario_id = :usuarioId' : ''}
        GROUP BY s.id, l.finca_id, te.id
        ORDER BY s.fecha_inicio`,
      { replacements: { semanaIds, permitidas, fincaId, usuarioId }, type: QueryTypes.SELECT },
    );
    // Fincas con objetivos de evaluación activos (por finca o por alguno de sus lotes) que puede ver el usuario:
    // las que no aparecen en una semana quedan «sin evaluar».
    const todas = await sequelize.query(
      `SELECT DISTINCT f.nombre
         FROM objetivos_evaluacion o
         LEFT JOIN lotes lo ON lo.id = o.lote_id
         JOIN fincas f ON f.id = COALESCE(o.finca_id, lo.finca_id)
        WHERE o.deleted_at IS NULL AND o.estado = 1 AND f.deleted_at IS NULL AND f.estado = 1
          ${permitidas === null ? '' : permitidas.length ? 'AND f.id IN (:permitidas)' : 'AND 1 = 0'} ${fincaId ? 'AND f.id = :fincaId' : ''}`,
      { replacements: { permitidas, fincaId }, type: QueryTypes.SELECT },
    );
    const porSemana = new Map(
      semanasPeriodo.map((x) => [x.codigo, { semanaCodigo: x.codigo, numeroSemana: x.numeroSemana, fincas: new Set(), nombres: new Set(), porTipo: {}, evaluaciones: 0 }]),
    );
    for (const r of filas) {
      const w = porSemana.get(r.codigo) || { semanaCodigo: r.codigo, numeroSemana: r.numeroSemana, fincas: new Set(), nombres: new Set(), porTipo: {}, evaluaciones: 0 };
      w.fincas.add(r.fincaId);
      w.nombres.add(r.finca);
      const tipo = r.tipo || 'Otro';
      w.porTipo[tipo] = w.porTipo[tipo] || new Set();
      w.porTipo[tipo].add(r.fincaId);
      w.evaluaciones += Number(r.n);
      porSemana.set(r.codigo, w);
    }
    return [...porSemana.values()].map((w) => ({
      semanaCodigo: w.semanaCodigo,
      numeroSemana: w.numeroSemana,
      fincas: w.fincas.size,
      nombres: [...w.nombres].sort((a, b) => a.localeCompare(b, 'es')),
      sinEvaluar: todas
        .map((f) => f.nombre)
        .filter((n) => !w.nombres.has(n))
        .sort((a, b) => a.localeCompare(b, 'es')),
      porTipo: Object.fromEntries(Object.entries(w.porTipo).map(([k, v]) => [k, v.size])),
      evaluaciones: w.evaluaciones,
    }));
  },

  async listEvaluaciones(query, user) {
    const { page, limit, offset } = getPagination(query);

    const fincaId = query.fincaUuid ? (await findFincaByUuidOrFail(query.fincaUuid)).id : undefined;
    if (fincaId) assertFincaPermitida(user, fincaId);
    // Si pidió una finca puntual, se expande a su Grupo de Finca (ver
    // utils/fincaScope.js); si no, se usa el alcance normal del usuario.
    const fincaIds = fincaId ? await expandirFincaIds([fincaId]) : getFincaIdsPermitidas(user);
    const loteId = query.loteUuid ? (await findLoteByUuidOrFail(query.loteUuid)).id : undefined;
    const semanaId = query.semanaUuid ? (await findSemanaByUuidOrFail(query.semanaUuid)).id : undefined;
    const usuarioId = query.usuarioUuid ? (await findUsuarioByUuidOrFail(query.usuarioUuid)).id : undefined;
    const tipoEvaluacionId = query.tipoEvaluacionUuid
      ? (await findTipoEvaluacionByUuidOrFail(query.tipoEvaluacionUuid)).id
      : undefined;

    const { rows, count } = await evaluacionRepository.findAndCountAll({
      limit,
      offset,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
      fincaIds,
      loteId,
      semanaId,
      usuarioId,
      tipoEvaluacionId,
    });

    // Suma Bruta calculada en el momento de la lectura (no se persiste), para
    // que los cambios de valores en `estadios_sigatoka` se reflejen al instante.
    const sumasBruta = rows.map((ev) => ev.sumaBruta).filter(Boolean);
    const hidratadas = await adjuntarTotales(sumasBruta);

    const items = rows.map((ev) => {
      const plano = ev.toJSON ? ev.toJSON() : ev;
      if (plano.sumaBruta) {
        const idx = sumasBruta.indexOf(ev.sumaBruta);
        if (idx !== -1) plano.sumaBruta = hidratadas[idx];
      }
      if (plano.infeccion) {
        plano.infeccion.indiceInfeccion = calcularIndiceInfeccion(plano.infeccion.hojas);
      }
      return plano;
    });
    return { items, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  async getEvaluacionByUuid(uuid, user) {
    const evaluacion = await evaluacionRepository.findByUuid(uuid, { fincaIds: getFincaIdsPermitidas(user) });
    if (!evaluacion) throw ApiError.notFound('Evaluación no encontrada');

    const plano = evaluacion.toJSON ? evaluacion.toJSON() : evaluacion;
    if (plano.sumaBruta) {
      const [hidratada] = await adjuntarTotales([evaluacion.sumaBruta]);
      plano.sumaBruta = hidratada;
    }
    if (plano.infeccion) {
      plano.infeccion.indiceInfeccion = calcularIndiceInfeccion(plano.infeccion.hojas);
    }
    return plano;
  },

  async createEvaluacion(payload, actorId, user) {
    const plantaConLote = await findPlantaConLoteByUuidOrFail(payload.plantaUuid);
    assertFincaPermitida(user, plantaConLote.lote?.fincaId);
    const planta = plantaConLote;
    const tipoEvaluacion = await findTipoEvaluacionByUuidOrFail(payload.tipoEvaluacionUuid);
    const semana = await findSemanaByUuidOrFail(payload.semanaUuid);
    const usuario = payload.usuarioUuid
      ? await findUsuarioByUuidOrFail(payload.usuarioUuid)
      : { id: actorId };

    return sequelize.transaction((transaction) =>
      evaluacionRepository.create(
        {
          plantaId: planta.id,
          usuarioId: usuario.id,
          tipoEvaluacionId: tipoEvaluacion.id,
          semanaId: semana.id,
          fecha: payload.fecha,
          capturadoEn: payload.capturadoEn || null,
          observacion: payload.observacion,
          estado: payload.estado ?? true,
          createdBy: actorId,
        },
        { transaction },
      ),
    );
  },

  async updateEvaluacion(uuid, payload, actorId, user) {
    const evaluacion = await this.getEvaluacionByUuid(uuid, user);
    const data = { updatedBy: actorId };

    if (payload.plantaUuid) {
      const plantaConLote = await findPlantaConLoteByUuidOrFail(payload.plantaUuid);
      assertFincaPermitida(user, plantaConLote.lote?.fincaId);
      data.plantaId = plantaConLote.id;
    }
    if (payload.tipoEvaluacionUuid) {
      data.tipoEvaluacionId = (await findTipoEvaluacionByUuidOrFail(payload.tipoEvaluacionUuid)).id;
    }
    if (payload.semanaUuid) data.semanaId = (await findSemanaByUuidOrFail(payload.semanaUuid)).id;
    if (payload.usuarioUuid) data.usuarioId = (await findUsuarioByUuidOrFail(payload.usuarioUuid)).id;
    if (payload.fecha !== undefined) data.fecha = payload.fecha;
    if (payload.observacion !== undefined) data.observacion = payload.observacion;
    if (payload.estado !== undefined) data.estado = payload.estado;

    return evaluacionRepository.update(evaluacion, data);
  },

  async deleteEvaluacion(uuid, actorId, user) {
    const evaluacion = await this.getEvaluacionByUuid(uuid, user);
    await evaluacionRepository.softDelete(evaluacion, actorId);
  },

  // Promedio de Suma Bruta por semana. Con `fincaUuid` se calcula solo para
  // esa finca; sin él, para todas las fincas permitidas. El total de cada
  // evaluación se calcula al vuelo con la configuración vigente de estadios.
  // Promedio = (Σ SB de las plantas evaluadas) / (N.° de lotes evaluados),
  // no de plantas — un lote con más plantas evaluadas no pesa más que uno
  // con menos.
  async promedioSumaBrutaPorSemana(query, user) {
    const fincaIds = await resolverFincaIds(query, user);
    const anio = query.anio ? Number(query.anio) : undefined;

    const evaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      anio,
      solo: ['sumaBruta'],
    });

    const conSuma = evaluaciones.filter((ev) => ev.sumaBruta && ev.planta?.lote);
    const hidratadas = await adjuntarTotales(conSuma.map((ev) => ev.sumaBruta));

    const porSemana = new Map();
    conSuma.forEach((ev, i) => {
      const semana = ev.semana;
      if (!semana) return;
      const entry = porSemana.get(semana.id) || {
        semanaCodigo: semana.codigo,
        numeroSemana: semana.numeroSemana,
        anio: semana.anio,
        cinta: semana.color,
        suma: 0,
        lotes: new Set(),
      };
      entry.suma += hidratadas[i].total;
      entry.lotes.add(ev.planta.lote.id);
      porSemana.set(semana.id, entry);
    });

    return [...porSemana.values()]
      .map((e) => ({
        semanaCodigo: e.semanaCodigo,
        numeroSemana: e.numeroSemana,
        anio: e.anio,
        cinta: e.cinta,
        promedio: Number((e.suma / e.lotes.size).toFixed(2)),
        n: e.lotes.size,
      }))
      .sort((a, b) => a.anio - b.anio || a.numeroSemana - b.numeroSemana);
  },

  // Indicadores SB_H3 y SB_H5 por semana (ver calcularIndicadorHoja en
  // sumaBrutaTotal.js para la fórmula completa). A diferencia de
  // promedioSumaBrutaPorSemana (que promedia por LOTE), acá el grupo es
  // directamente todas las plantas evaluadas de la semana (dentro del
  // filtro de finca recibido) — N_plantas es la cantidad real de esas
  // plantas, nunca una constante fija.
  async promedioSumaBrutaPorHoja(query, user) {
    const fincaIds = await resolverFincaIds(query, user);
    const anio = query.anio ? Number(query.anio) : undefined;

    const evaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      anio,
      solo: ['sumaBruta'],
    });

    const conSuma = evaluaciones.filter((ev) => ev.sumaBruta && ev.semana);
    const hidratadas = await adjuntarValoresPorHoja(conSuma.map((ev) => ev.sumaBruta));

    // Agrupa las plantas (con su sumaBruta ya hidratada) por semana.
    const porSemana = new Map();
    conSuma.forEach((ev, i) => {
      const semana = ev.semana;
      const entry = porSemana.get(semana.id) || {
        semanaCodigo: semana.codigo,
        numeroSemana: semana.numeroSemana,
        anio: semana.anio,
        plantas: [],
      };
      entry.plantas.push(hidratadas[i]);
      porSemana.set(semana.id, entry);
    });

    const items = [];
    porSemana.forEach((grupo) => {
      HOJAS_INDICADOR.forEach((hoja) => {
        items.push({
          semanaCodigo: grupo.semanaCodigo,
          numeroSemana: grupo.numeroSemana,
          anio: grupo.anio,
          hoja,
          promedio: calcularIndicadorHoja(grupo.plantas, hoja),
          n: grupo.plantas.length,
        });
      });
    });

    return items.sort((a, b) => a.anio - b.anio || a.numeroSemana - b.numeroSemana);
  },

  // Promedio de hojas funcionales (Conteo de Hojas) por semana de registro y
  // edad de la planta (semanas transcurridas desde su semana de embolse).
  // Emisión foliar por semana (Gráficos): por cada planta, cada tramo entre dos evaluaciones seguidas se asigna a la semana de
  // la evaluación más reciente; el valor de la semana es Σ hojas nuevas ÷ Σ semanas de sus tramos. Mismos descartes que el
  // indicador: hojas que bajan o más de 4 semanas entre evaluaciones.
  async emisionFoliarPorSemana(query, user) {
    const fincaIds = await resolverFincaIds(query, user);
    if (Array.isArray(fincaIds) && !fincaIds.length) return [];
    const anio = query.anio ? Number(query.anio) : new Date().getFullYear();
    const filas = await sequelize.query(
      `SELECT e.planta_id plantaId, s.id semanaId, s.uuid semanaUuid, s.codigo, s.numero_semana numeroSemana, s.anio, s.fecha_inicio fi, (ef.hojas_totales + COALESCE(ef.candela, 0)) hojas
         FROM emision_foliar ef
         JOIN evaluaciones e ON e.id = ef.evaluacion_id
         JOIN semanas s ON s.id = e.semana_id
         JOIN plantas p ON p.id = e.planta_id
         JOIN lotes l ON l.id = p.lote_id
        WHERE s.fecha_inicio BETWEEN :desde AND :hasta ${fincaIds ? 'AND l.finca_id IN (:fincaIds)' : ''}
        ORDER BY e.planta_id, s.fecha_inicio`,
      { replacements: { desde: `${anio - 1}-11-15`, hasta: `${anio}-12-31`, fincaIds }, type: QueryTypes.SELECT },
    );
    const porSemana = new Map();
    for (let i = 1; i < filas.length; i++) {
      const a = filas[i - 1];
      const b = filas[i];
      if (a.plantaId !== b.plantaId || Number(b.anio) !== anio) continue;
      const ds = Math.round((new Date(b.fi) - new Date(a.fi)) / (7 * 86400000));
      const dh = Number((Number(b.hojas) - Number(a.hojas)).toFixed(2));
      if (ds <= 0 || ds > SEMANAS_EMISION || dh < 0) continue;
      const x = porSemana.get(b.semanaId) || { semanaCodigo: b.codigo, semanaUuid: b.semanaUuid, numeroSemana: b.numeroSemana, anio, hojas: 0, semanas: 0, plantas: new Set() };
      x.hojas += dh;
      x.semanas += ds;
      x.plantas.add(b.plantaId);
      porSemana.set(b.semanaId, x);
    }
    return [...porSemana.values()]
      .map((x) => ({ semanaCodigo: x.semanaCodigo, semanaUuid: x.semanaUuid, numeroSemana: x.numeroSemana, anio: x.anio, promedio: Number((x.hojas / x.semanas).toFixed(2)), plantas: x.plantas.size }))
      .sort((p, q) => p.numeroSemana - q.numeroSemana);
  },

  async promedioConteoPorSemana(query, user) {
    const fincaIds = await resolverFincaIds(query, user);
    const anio = query.anio ? Number(query.anio) : undefined;

    const evaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      anio,
      solo: ['conteoHojas'],
    });

    const porSemana = new Map();
    evaluaciones.forEach((ev) => {
      const semana = ev.semana;
      const embolse = ev.conteoHojas?.semanaEmbolse;
      if (!semana || !ev.conteoHojas || !embolse) return;
      const edad = semanasEntre(embolse.fechaInicio, semana.fechaInicio);
      if (edad === null) return;
      const key = `${semana.id}|${edad}`;
      const entry = porSemana.get(key) || {
        semanaCodigo: semana.codigo,
        numeroSemana: semana.numeroSemana,
        anio: semana.anio,
        cinta: semana.color,
        cintaEmbolse: embolse.color,
        semanaEmbolseCodigo: embolse.codigo,
        edad,
        suma: 0,
        n: 0,
      };
      entry.suma += Number(ev.conteoHojas.hojasFuncionales) || 0;
      entry.n += 1;
      porSemana.set(key, entry);
    });

    return [...porSemana.values()]
      .map((e) => ({
        semanaCodigo: e.semanaCodigo,
        numeroSemana: e.numeroSemana,
        anio: e.anio,
        cinta: e.cinta,
        cintaEmbolse: e.cintaEmbolse,
        semanaEmbolseCodigo: e.semanaEmbolseCodigo,
        edad: e.edad,
        promedio: Number((e.suma / e.n).toFixed(2)),
        n: e.n,
      }))
      .sort((a, b) => a.anio - b.anio || a.numeroSemana - b.numeroSemana);
  },

  // Promedio de YLI, YLS, hojas totales e Índice de Infección por semana.
  // El promedio del índice se calcula aparte (sumaIndice/nIndice): solo
  // cuentan las evaluaciones que tienen al menos una hoja evaluada, así una
  // evaluación sin datos de hojas no arrastra el promedio hacia abajo.
  async promedioInfeccionPorSemana(query, user) {
    const fincaIds = await resolverFincaIds(query, user);
    const anio = query.anio ? Number(query.anio) : undefined;

    const evaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      anio,
      solo: ['infeccion'],
    });

    const porSemana = new Map();
    evaluaciones.forEach((ev) => {
      const semana = ev.semana;
      if (!semana || !ev.infeccion) return;
      const entry = porSemana.get(semana.id) || {
        semanaCodigo: semana.codigo,
        numeroSemana: semana.numeroSemana,
        anio: semana.anio,
        sumaYli: 0,
        sumaYls: 0,
        sumaHojas: 0,
        sumaIndice: 0,
        nIndice: 0,
        n: 0,
      };
      entry.sumaYli += Number(ev.infeccion.yli) || 0;
      entry.sumaYls += Number(ev.infeccion.yls) || 0;
      entry.sumaHojas += Number(ev.infeccion.hojasTotales) || 0;
      const indice = calcularIndiceInfeccion(ev.infeccion.hojas);
      if (indice !== null) {
        entry.sumaIndice += indice;
        entry.nIndice += 1;
      }
      entry.n += 1;
      porSemana.set(semana.id, entry);
    });

    return [...porSemana.values()]
      .map((e) => ({
        semanaCodigo: e.semanaCodigo,
        numeroSemana: e.numeroSemana,
        anio: e.anio,
        promedioYli: Number((e.sumaYli / e.n).toFixed(2)),
        promedioYls: Number((e.sumaYls / e.n).toFixed(2)),
        promedioHojasTotales: Number((e.sumaHojas / e.n).toFixed(2)),
        promedioIndiceInfeccion: e.nIndice > 0 ? Number((e.sumaIndice / e.nIndice).toFixed(2)) : null,
        n: e.n,
      }))
      .sort((a, b) => a.anio - b.anio || a.numeroSemana - b.numeroSemana);
  },

  // Alertas por finca de la última semana ya cerrada (fechaFin < hoy):
  // YLI promedio por debajo de 8, o Índice de Infección promedio por
  // encima de 33%. No hay cron/notificaciones en el proyecto — se calcula
  // on-demand al abrir la pantalla, mismo patrón que
  // precipitacionDiaria.listInconsistencias().
  async alertasSemanaCerrada(query, user) {
    let semana;
    if (query.semanaUuid) {
      semana = await findSemanaByUuidOrFail(query.semanaUuid);
    } else {
      const hoyIso = new Date().toISOString().slice(0, 10);
      semana = await Semana.findOne({
        where: { fechaFin: { [Op.lt]: hoyIso } },
        order: [['fechaFin', 'DESC']],
      });
    }
    if (!semana) return { semana: null, alertas: [] };

    const fincaIds = getFincaIdsPermitidas(user);
    const evaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      semanaId: semana.id,
    });

    const porFinca = new Map();
    evaluaciones.forEach((ev) => {
      const finca = ev.planta?.lote?.finca;
      if (!finca) return;
      const entry = porFinca.get(finca.id) || {
        fincaUuid: finca.uuid,
        fincaNombre: finca.nombre,
        sumaYli: 0,
        sumaIndice: 0,
        nIndice: 0,
        n: 0,
        sumasBruta: [],
      };
      if (ev.infeccion) {
        entry.sumaYli += Number(ev.infeccion.yli) || 0;
        const indice = calcularIndiceInfeccion(ev.infeccion.hojas);
        if (indice !== null) {
          entry.sumaIndice += indice;
          entry.nIndice += 1;
        }
        entry.n += 1;
      }
      if (ev.sumaBruta) entry.sumasBruta.push(ev.sumaBruta);
      porFinca.set(finca.id, entry);
    });

    const UMBRAL_YLI = 8;
    const UMBRAL_INDICE = 33;
    const umbralesSb = await configuracionService.getSbHojaUmbrales();
    const alertas = [];
    for (const e of porFinca.values()) {
      const promedioYli = e.n > 0 ? Number((e.sumaYli / e.n).toFixed(2)) : null;
      const promedioIndice = e.nIndice > 0 ? Number((e.sumaIndice / e.nIndice).toFixed(2)) : null;
      const motivos = [];
      if (promedioYli !== null && promedioYli < UMBRAL_YLI) {
        motivos.push({ tipo: 'yli_bajo', mensaje: `YLI promedio (${promedioYli}) por debajo de ${UMBRAL_YLI}` });
      }
      if (promedioIndice !== null && promedioIndice > UMBRAL_INDICE) {
        motivos.push({ tipo: 'indice_alto', mensaje: `Índice de Infección promedio (${promedioIndice}%) por encima de ${UMBRAL_INDICE}%` });
      }

      let promedioSbH3 = null;
      let promedioSbH5 = null;
      if (e.sumasBruta.length > 0) {
        const hidratadas = await adjuntarValoresPorHoja(e.sumasBruta);
        promedioSbH3 = calcularIndicadorHoja(hidratadas, 3);
        promedioSbH5 = calcularIndicadorHoja(hidratadas, 5);
        if (promedioSbH3 !== null && promedioSbH3 > umbralesSb.alerta) {
          motivos.push({
            tipo: 'sb_h3_alto',
            mensaje: `Suma Bruta Hoja 3 promedio (${promedioSbH3}) por encima de ${umbralesSb.alerta}`,
          });
        }
        if (promedioSbH5 !== null && promedioSbH5 > umbralesSb.alerta) {
          motivos.push({
            tipo: 'sb_h5_alto',
            mensaje: `Suma Bruta Hoja 5 promedio (${promedioSbH5}) por encima de ${umbralesSb.alerta}`,
          });
        }
      }

      if (motivos.length > 0) {
        alertas.push({
          fincaUuid: e.fincaUuid,
          fincaNombre: e.fincaNombre,
          promedioYli,
          promedioIndice,
          promedioSbH3,
          promedioSbH5,
          motivos,
        });
      }
    }

    return {
      semana: { uuid: semana.uuid, codigo: semana.codigo, numeroSemana: semana.numeroSemana, anio: semana.anio, fechaInicio: semana.fechaInicio, fechaFin: semana.fechaFin },
      alertas: alertas.sort((a, b) => a.fincaNombre.localeCompare(b.fincaNombre)),
    };
  },

  // Resuelve la config de destinatarios (correos sueltos + roles + usuarios
  // puntuales) a una lista real de emails. Delega en el helper compartido
  // resolverDestinatarios — que además normaliza uuids que hayan quedado
  // guardados como objetos { uuid, label, sublabel } por el TagPicker del
  // panel (sin eso, Sequelize revienta con "Invalid value { uuid, ... }" al
  // armar el WHERE y el envío nunca sale).
  async resolverDestinatariosAlertas() {
    const config = await configuracionService.getAlertasSanidadDestinatarios();
    const personas = await resolverDestinatarios(config);
    return personas.map((p) => p.email).filter(Boolean);
  },

  // Calcula las alertas de la última semana cerrada (sin restricción de
  // finca — `user` null equivale a "administrador", ver
  // fincaScope.js#getFincaIdsPermitidas) y le manda el resumen por correo a
  // los destinatarios configurados. Usado tanto por el cron semanal como
  // por el botón "Enviar ahora" del panel. No manda nada si no hay
  // destinatarios configurados o si la semana no tuvo ninguna alerta.
  async enviarAlertasSemanaCerrada(query = {}) {
    const resultado = await this.alertasSemanaCerrada(query, null);
    // Alertas por superar el límite de aplicaciones de un grupo FRAC (últimos 12 meses).
    const alertasFrac = await fracLimiteService.alertas(null);
    const hayAlertasSanidad = Boolean(resultado.semana) && resultado.alertas.length > 0;
    if (!hayAlertasSanidad && alertasFrac.length === 0) {
      return { ...resultado, alertasFrac, destinatarios: [], enviado: false };
    }

    const destinatarios = await this.resolverDestinatariosAlertas();
    if (destinatarios.length === 0) {
      return { ...resultado, alertasFrac, destinatarios: [], enviado: false };
    }

    await mailService.sendAlertasSemana({
      destinatarios,
      semana: resultado.semana,
      alertas: hayAlertasSanidad ? resultado.alertas : [],
      alertasFrac,
    });
    return { ...resultado, alertasFrac, destinatarios, enviado: true };
  },

  // Indicadores de una semana puntual (o año, si no llega semanaUuid):
  // cuántas evaluaciones hizo cada usuario de cada tipo en cada finca, más
  // los promedios semanales de índice de infección, suma bruta y hojas por
  // edad de la planta. Es el "tablero" de la página de evaluaciones.
  async indicadoresPorSemana(query, user) {
    const fincaId = query.fincaUuid ? (await findFincaByUuidOrFail(query.fincaUuid)).id : undefined;
    if (fincaId) assertFincaPermitida(user, fincaId);
    const fincaIds = fincaId ? await expandirFincaIds([fincaId]) : getFincaIdsPermitidas(user);
    // Mensual: con `mes` y `anio` se toman las semanas del mes (la semana es del mes en que cae su jueves).
    const mesNum = query.mes ? Number(query.mes) : null;
    const semana = !mesNum && query.semanaUuid ? await findSemanaByUuidOrFail(query.semanaUuid) : undefined;
    const anio = query.anio ? Number(query.anio) : semana?.anio;
    let periodoMes = null;
    if (mesNum) {
      if (!anio) throw ApiError.badRequest('Para ver un mes indica también el año');
      const mesTxt = `${anio}-${String(mesNum).padStart(2, '0')}`;
      const sems = await sequelize.query(
        `SELECT id, codigo, fecha_inicio AS fechaInicio, fecha_fin AS fechaFin FROM semanas
          WHERE deleted_at IS NULL AND IF(YEAR(fecha_inicio) = 2027 AND MONTH(fecha_inicio) = 6, '2027-06', DATE_FORMAT(DATE_ADD(fecha_inicio, INTERVAL 3 DAY), '%Y-%m')) = :mesTxt
          ORDER BY fecha_inicio`,
        { replacements: { mesTxt }, type: QueryTypes.SELECT },
      );
      periodoMes = {
        anio,
        mes: mesNum,
        ids: sems.map((x) => x.id),
        semanas: sems.map((x) => x.codigo),
        desde: sems[0]?.fechaInicio || null,
        hasta: sems[sems.length - 1]?.fechaFin || null,
      };
    }
    const usuarioId = query.usuarioUuid ? (await findUsuarioByUuidOrFail(query.usuarioUuid)).id : undefined;
    const lote = query.loteUuid ? await findLoteByUuidOrFail(query.loteUuid) : undefined;
    if (lote) assertFincaPermitida(user, lote.fincaId);

    // Solo cuentan las fincas que tienen objetivos de evaluación (de la finca o de alguno de sus lotes).
    const objetivos = await objetivoEvaluacionRepository.findActivosConDetalle();
    const fincasConObjetivos = new Map(); // uuid -> id
    for (const o of objetivos) {
      const f = o.finca || o.lote?.finca;
      if (f?.uuid) fincasConObjetivos.set(f.uuid, f.id);
    }
    const idsConObjetivos = new Set(fincasConObjetivos.values());
    // Lo que le falta a cada finca para cumplir sus objetivos de la semana, por tipo de evaluación: { fincaUuid: { tipo: faltan } }.
    const faltantesPorFinca = {};
    const estacionesPorFinca = {}; // { fincaUuid: { estaciones, pendientes: { tipo: n } } }
    if (semana?.id) {
      const { todas } = await objetivoEvaluacionService.cumplimientoSemana({ id: semana.id, codigo: semana.codigo });
      for (const f of todas) {
        const porTipo = {};
        const estPorTipo = {};
        for (const x of f.faltantes) {
          if (!x.tipo) continue;
          porTipo[x.tipo] = (porTipo[x.tipo] || 0) + x.faltan;
          if (x.estacionesPendientes != null) estPorTipo[x.tipo] = Math.max(estPorTipo[x.tipo] || 0, x.estacionesPendientes);
        }
        faltantesPorFinca[f.fincaUuid] = porTipo;
        estacionesPorFinca[f.fincaUuid] = { estaciones: f.estaciones, pendientes: estPorTipo };
      }
    }

    // Mensual: % de cumplimiento de objetivos del mes por finca y tipo = (meta − faltante) ÷ meta, sumando las semanas del mes.
    let cumplimientoMes = null;
    if (periodoMes?.ids.length) {
      const acum = {}; // { fincaUuid: { tipo: { meta, hecho } } }
      const sems = await Semana.findAll({ where: { id: { [Op.in]: periodoMes.ids } }, attributes: ['id', 'codigo'] });
      for (const s of sems) {
        const { todas } = await objetivoEvaluacionService.cumplimientoSemana({ id: s.id, codigo: s.codigo });
        for (const f of todas) {
          for (const m of f.metas || []) {
            if (!m.tipo || !(m.meta > 0)) continue;
            const x = ((acum[f.fincaUuid] ??= {})[m.tipo] ??= { meta: 0, hecho: 0 });
            x.meta += m.meta;
            x.hecho += m.meta - m.faltan;
          }
        }
      }
      cumplimientoMes = Object.fromEntries(
        Object.entries(acum).map(([u, tipos]) => [u, Object.fromEntries(Object.entries(tipos).map(([t, x]) => [t, Number(((x.hecho / x.meta) * 100).toFixed(1))]))]),
      );
    }

    const todasEvaluaciones = await evaluacionRepository.findAllPorSemana({
      fincaIds,
      anio,
      semanaId: semana?.id,
      semanaIds: periodoMes ? (periodoMes.ids.length ? periodoMes.ids : [0]) : undefined,
      loteId: lote?.id,
    });
    const evaluaciones = todasEvaluaciones.filter((ev) => idsConObjetivos.has(ev.planta?.lote?.finca?.id));

    // Evaluadores con registros en el período (semana o año) ya limitado por
    // finca — alimentan el selector de usuario del panel; no depende del
    // filtro de usuario elegido.
    const evaluadores = [];
    const vistos = new Set();
    evaluaciones.forEach((ev) => {
      const u = ev.usuario;
      if (!u?.uuid || vistos.has(u.uuid)) return;
      vistos.add(u.uuid);
      evaluadores.push({
        uuid: u.uuid,
        usuario: u.usuario,
        nombre: u.nombre,
        apellido: u.apellido,
      });
    });
    evaluadores.sort((a, b) => `${a.nombre || ''} ${a.apellido || ''}`.localeCompare(`${b.nombre || ''} ${b.apellido || ''}`));

    const filtradas = usuarioId ? evaluaciones.filter((ev) => ev.usuario?.id === usuarioId) : evaluaciones;

    // Suma Bruta calculada en el momento de la lectura (no se persiste).
    const conSuma = filtradas.filter((ev) => ev.sumaBruta);
    const hidratadas = await adjuntarTotales(conSuma.map((ev) => ev.sumaBruta));
    const totalPorSumaId = new Map(hidratadas.map((h) => [h.id, h.total]));
    // Suma Bruta en hoja 3 y hoja 5 (mismo cálculo que la gráfica «Promedio de Suma Bruta por Hoja»), con las plantas filtradas.
    const porHoja = conSuma.length ? await adjuntarValoresPorHoja(conSuma.map((ev) => ev.sumaBruta)) : [];
    const sbHoja = (hoja) => (porHoja.length ? Number(Number(calcularIndicadorHoja(porHoja, hoja)).toFixed(2)) : null);

        // Árbol para el drill-down: finca → lote, con los conteos por tipo en
    // cada nivel. La finca llega anidada en planta -> lote -> finca; un
    // registro sin finca no cuenta (datos viejos).
    const arbol = new Map();
    let sumaIndice = 0;
    let nIndice = 0;
    let sumaYli = 0;
    let sumaYls = 0;
    let sumaHojasTotales = 0;
    let nInfeccion = 0;
    let sumaBruta = 0;
    let nBruta = 0;
    const porEdad = new Map();

    for (let i = 0; i < filtradas.length; i++) {
      const ev = filtradas[i];
      const fincaNombre = ev.planta?.lote?.finca?.nombre;
      if (fincaNombre) {
        const tipo = ev.tipoEvaluacion?.nombre || 'Sin tipo';
        const loteNombre = ev.planta?.lote?.nombre || 'Sin lote';

        let nodoFinca = arbol.get(fincaNombre);
        if (!nodoFinca) {
          nodoFinca = { finca: fincaNombre, uuid: ev.planta?.lote?.finca?.uuid, total: 0, tipos: new Map(), lotes: new Map() };
          arbol.set(fincaNombre, nodoFinca);
        }
        let nodoLote = nodoFinca.lotes.get(loteNombre);
        if (!nodoLote) {
          nodoLote = { lote: loteNombre, uuid: ev.planta?.lote?.uuid, total: 0, tipos: new Map() };
          nodoFinca.lotes.set(loteNombre, nodoLote);
        }
        nodoFinca.total += 1;
        nodoLote.total += 1;
        nodoFinca.tipos.set(tipo, (nodoFinca.tipos.get(tipo) || 0) + 1);
        nodoLote.tipos.set(tipo, (nodoLote.tipos.get(tipo) || 0) + 1);
      }

      // Promedios semanales.
      if (ev.infeccion) {
        const indice = calcularIndiceInfeccion(ev.infeccion.hojas);
        if (indice !== null) {
          sumaIndice += indice;
          nIndice += 1;
        }
        sumaYli += Number(ev.infeccion.yli) || 0;
        sumaYls += Number(ev.infeccion.yls) || 0;
        sumaHojasTotales += Number(ev.infeccion.hojasTotales) || 0;
        nInfeccion += 1;
      }
      if (ev.sumaBruta && ev.semana) {
        const total = totalPorSumaId.get(ev.sumaBruta.id);
        if (total !== undefined) {
          sumaBruta += total;
          nBruta += 1;
        }
      }
      if (ev.conteoHojas?.hojasFuncionales !== null && ev.conteoHojas?.hojasFuncionales !== undefined && ev.semana && ev.conteoHojas.semanaEmbolse) {
        const edad = semanasEntre(ev.conteoHojas.semanaEmbolse.fechaInicio, ev.semana.fechaInicio);
        if (edad !== null) {
          const entry = porEdad.get(edad) || {
            edad,
            semanaEmbolseCodigo: ev.conteoHojas.semanaEmbolse.codigo,
            cintaEmbolse: ev.conteoHojas.semanaEmbolse.color,
            suma: 0,
            n: 0,
            evaluaciones: [],
          };
          entry.suma += Number(ev.conteoHojas.hojasFuncionales) || 0;
          entry.n += 1;
          entry.evaluaciones.push({
            uuid: ev.uuid,
            fecha: ev.fecha,
            hojas: Number(ev.conteoHojas.hojasFuncionales) || 0,
            lote: ev.planta?.lote?.nombre,
            finca: ev.planta?.lote?.finca?.nombre,
          });
          porEdad.set(edad, entry);
        }
      }
    }

    const aPlano = (tipos) => Object.fromEntries([...tipos.entries()].sort((a, b) => a[0].localeCompare(b[0])));

    // Precipitación acumulada (mm) de los días de la semana, de las fincas
    // del alcance (la finca puntual ya viene expandida a su Grupo de Finca
    // en `fincaIds`). Se toma exclusivamente de la tabla `clima`.
    let precipitacion = null;
    const rango = semana ? { desde: semana.fechaInicio, hasta: semana.fechaFin } : periodoMes?.desde ? { desde: periodoMes.desde, hasta: periodoMes.hasta } : null;
    if (rango) {
      const fincaUuids = fincaIds
        ? (await Finca.findAll({ where: { id: { [Op.in]: fincaIds } }, attributes: ['uuid'] })).map((f) => f.uuid)
        : null;
      const replacements = { ...rango };
      let whereFinca = '';
      if (fincaUuids?.length) {
        whereFinca = ' AND finca_uuid IN (:fincaUuids)';
        replacements.fincaUuids = fincaUuids;
      }
      const [fila] = await sequelize.query(
        `SELECT COALESCE(SUM(mm), 0) AS total
           FROM clima
          WHERE fecha BETWEEN :desde AND :hasta${whereFinca}`,
        { replacements, type: 'SELECT' },
      );
      precipitacion = Number(fila?.total) || 0;
    }

    const emision = await calcularEmisionFoliar({
      fincaIds: fincaIds ? fincaIds.filter((id) => idsConObjetivos.has(id)) : [...idsConObjetivos],
      loteId: lote?.id,
      hasta: semana?.fechaFin || periodoMes?.hasta || new Date().toISOString().slice(0, 10),
    });

    const porFinca = [...arbol.values()]
      .map((f) => ({
        finca: f.finca,
        uuid: f.uuid,
        total: f.total,
        tipos: aPlano(f.tipos),
        lotes: [...f.lotes.values()]
          .map((l) => ({
            lote: l.lote,
            uuid: l.uuid,
            total: l.total,
            tipos: aPlano(l.tipos),
          }))
          .sort((a, b) => a.lote.localeCompare(b.lote)),
      }))
      .sort((a, b) => a.finca.localeCompare(b.finca));

    return {
      semana: semana
        ? { uuid: semana.uuid, codigo: semana.codigo, numeroSemana: semana.numeroSemana, anio: semana.anio }
        : null,
      mes: periodoMes ? { anio: periodoMes.anio, mes: periodoMes.mes, desde: periodoMes.desde, hasta: periodoMes.hasta, semanas: periodoMes.semanas } : null,
      totalEvaluaciones: filtradas.length,
      fincasConObjetivos: [...fincasConObjetivos.keys()],
      faltantesPorFinca,
      estacionesPorFinca,
      cumplimientoMes,
      evaluadores,
      porFinca,
      precipitacion,
      emisionFoliar: emision,
      promedios: {
        indiceInfeccion: nIndice > 0 ? Number((sumaIndice / nIndice).toFixed(2)) : null,
        yli: nInfeccion > 0 ? Number((sumaYli / nInfeccion).toFixed(2)) : null,
        yls: nInfeccion > 0 ? Number((sumaYls / nInfeccion).toFixed(2)) : null,
        hojasTotales: nInfeccion > 0 ? Number((sumaHojasTotales / nInfeccion).toFixed(2)) : null,
        sumaBruta: nBruta > 0 ? Number((sumaBruta / nBruta).toFixed(2)) : null,
        sumaBrutaH3: sbHoja(3),
        sumaBrutaH5: sbHoja(5),
        hojasPorEdad: [...porEdad.values()]
          .map((e) => ({
            edad: e.edad,
            semanaEmbolseCodigo: e.semanaEmbolseCodigo,
            cintaEmbolse: e.cintaEmbolse,
            promedio: Number((e.suma / e.n).toFixed(2)),
            n: e.n,
            evaluaciones: e.evaluaciones.sort((a, b) => (a.fecha < b.fecha ? -1 : 1)),
          }))
          .sort((a, b) => a.edad - b.edad),
      },
    };
  },
};

export default evaluacionService;

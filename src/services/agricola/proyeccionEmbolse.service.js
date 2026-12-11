// Proyección de embolses (semanal y mensual). Mismo cálculo que el embolse estimado de la Proyección semanal de cajas:
// hectáreas productivas de la finca × embolse por hectárea esperado de esa semana (comportamiento de años pasados ajustado
// al nivel de este año, ver embolsePorHectarea.js). Las semanas ya pasadas muestran el embolse real.
import { Op } from 'sequelize';
import { Finca, Semana } from '../../database/associations.js';
import { racimoMovimientoRepository } from '../../repositories/agricola/racimoMovimiento.repository.js';
import { semanaRepository } from '../../repositories/agricola/semana.repository.js';
import { hectareasPorFincaYSemana } from './dashboard.service.js';
import { crearEstimadorEmbolsePorHa } from './embolsePorHectarea.js';
import { getFincaIdsPermitidas } from '../../utils/fincaScope.js';
import { ApiError } from '../../utils/ApiError.js';

const MS_SEMANA = 7 * 24 * 60 * 60 * 1000;
const ANIOS_HISTORIA = 4;
const SEMANAS_AJUSTE = 8;
const MIN_SEMANAS_AJUSTE = 3;
const iso = (d) => d.toISOString().slice(0, 10);
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

async function resolverFincas(fincaUuidsCsv, user) {
  const permitidas = getFincaIdsPermitidas(user);
  const where = { estado: true };
  const uuids = String(fincaUuidsCsv || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (uuids.length) where.uuid = { [Op.in]: uuids };
  let fincas = await Finca.findAll({ where, attributes: ['id', 'uuid', 'codigo', 'nombre'], order: [['nombre', 'ASC']] });
  if (permitidas !== null) {
    const set = new Set(permitidas);
    fincas = fincas.filter((f) => set.has(f.id));
  }
  if (!fincas.length) throw ApiError.notFound('No hay fincas disponibles para esa selección');
  return fincas;
}

/**
 * @param {object} query  fincaUuids (csv), anio (para la vista mensual), semanas (cuántas semanas proyectar, vista semanal)
 */
async function calcular(query, user) {
  const fincas = await resolverFincas(query.fincaUuids, user);
  const hoy = await semanaRepository.findByFecha(iso(new Date()));
  if (!hoy) throw ApiError.notFound('No hay una semana de calendario registrada para la fecha actual');
  const anio = Number(query.anio) || hoy.anio;
  const semanasProyectar = Math.max(1, Math.min(53, Number(query.semanas) || 12));

  const hoyFecha = new Date(hoy.fechaInicio);
  const desde = iso(new Date(Date.UTC(Math.min(anio, hoy.anio) - ANIOS_HISTORIA, 0, 1)));
  const hastaSemanal = new Date(hoyFecha.getTime() + (semanasProyectar + 1) * MS_SEMANA);
  const hastaAnio = new Date(Date.UTC(anio, 11, 31));
  const hasta = iso(hastaSemanal > hastaAnio ? hastaSemanal : hastaAnio);
  const semanas = await Semana.findAll({
    where: { fechaInicio: { [Op.gte]: desde, [Op.lte]: hasta } },
    attributes: ['id', 'uuid', 'codigo', 'anio', 'numeroSemana', 'fechaInicio', 'fechaFin'],
    order: [['fechaInicio', 'ASC']],
    raw: true,
  });
  const fincaIds = fincas.map((f) => f.id);
  // El comportamiento global (respaldo de fincas sin historial propio) sale de todas las fincas activas que el usuario puede ver.
  const todas = await resolverFincas('', user);
  const idsGlobal = todas.map((f) => f.id);
  const embolseMap = await racimoMovimientoRepository.getEmbolsePorFincaYSemana({ fincaIds: idsGlobal, semanaEmbolseIds: semanas.map((s) => s.id) });
  const haMap = await hectareasPorFincaYSemana(idsGlobal, semanas);
  const embolse = (fid, s) => embolseMap.get(`${fid}-${s.id}`) || 0;
  const ha = (fid, s) => haMap.get(fid)?.get(s.id) || 0;
  const esReal = (s) => String(s.fechaInicio) <= String(hoy.fechaInicio);
  let hoyIdx = -1;
  semanas.forEach((s, i) => { if (esReal(s)) hoyIdx = i; });

  // Estimador por finca (y uno global para fincas sin historial propio).
  const estimadores = new Map();
  const estimador = (clave, ids) => {
    if (estimadores.has(clave)) return estimadores.get(clave);
    const puntos = [];
    semanas.forEach((s, idx) => {
      // Las 2 últimas semanas reales se excluyen: el embolse se carga con rezago.
      if (!esReal(s) || idx > hoyIdx - 2) return;
      let e = 0;
      let h = 0;
      for (const fid of ids) {
        e += embolse(fid, s);
        h += ha(fid, s);
      }
      if (e > 0 && h > 0) puntos.push({ idx, numero: s.numeroSemana, anio: s.anio, v: e / h });
    });
    const est = puntos.length ? crearEstimadorEmbolsePorHa({ puntos, anioReferencia: hoy.anio, semanasAjuste: SEMANAS_AJUSTE, minSemanas: MIN_SEMANAS_AJUSTE }) : null;
    estimadores.set(clave, est);
    return est;
  };
  // Finca sin historial propio (o sin dato para esa semana del año): usa el embolse por hectárea global × sus hectáreas productivas.
  const estimado = (fid, s) => {
    const h = ha(fid, s);
    if (!(h > 0)) return 0;
    const propio = estimador(`f${fid}`, [fid]);
    let porHa = propio ? propio.estimar(s.numeroSemana) : null;
    if (porHa === null) {
      const global = estimador('global', idsGlobal);
      porHa = global ? global.estimar(s.numeroSemana) : null;
    }
    return porHa !== null ? h * porHa : 0;
  };
  // Mismo número de semana del año anterior (para comparar).
  const porAnioNumero = new Map(semanas.map((s) => [`${s.anio}-${s.numeroSemana}`, s]));

  // Semana real con embolse cargado; las recientes sin datos aún (se cargan con rezago) se proyectan.
  const tieneEmbolse = (s) => fincaIds.some((fid) => embolse(fid, s) > 0);
  const fila = (s) => {
    const real = esReal(s) && tieneEmbolse(s);
    let hectareas = 0;
    let embolseReal = 0;
    let proyectado = 0;
    let anterior = 0;
    const previa = porAnioNumero.get(`${s.anio - 1}-${s.numeroSemana}`);
    for (const fid of fincaIds) {
      hectareas += ha(fid, s);
      if (real) embolseReal += embolse(fid, s);
      else proyectado += estimado(fid, s);
      if (previa) anterior += embolse(fid, previa);
    }
    const valor = real ? embolseReal : Math.round(proyectado);
    return {
      semanaUuid: s.uuid,
      semana: s.codigo,
      anio: s.anio,
      numeroSemana: s.numeroSemana,
      fechaInicio: s.fechaInicio,
      tipo: real ? 'REAL' : 'PROYECTADO',
      hectareas: Math.round(hectareas * 100) / 100,
      embolse: valor,
      embolsePorHa: hectareas > 0 ? Math.round((valor / hectareas) * 100) / 100 : null,
      anioAnterior: previa ? anterior : null,
      diferencia: previa && anterior > 0 ? valor - anterior : null,
    };
  };

  // Semanal: las 4 últimas semanas reales y las próximas `semanasProyectar`.
  const semanasVista = semanas.slice(Math.max(0, hoyIdx - 3), hoyIdx + 1 + semanasProyectar);
  const semanal = semanasVista.map(fila);
  // Por finca: cada finca con su embolse por semana (real si esa semana ya tiene embolse cargado; si no, proyectado).
  const porFinca = fincas.map((f) => {
    const valores = semanasVista.map((s) => {
      const real = esReal(s) && tieneEmbolse(s);
      return { semanaUuid: s.uuid, tipo: real ? 'REAL' : 'PROYECTADO', embolse: real ? embolse(f.id, s) : Math.round(estimado(f.id, s)), hectareas: Math.round(ha(f.id, s) * 100) / 100 };
    });
    return { fincaUuid: f.uuid, finca: f.nombre, valores, total: valores.reduce((a, v) => a + v.embolse, 0) };
  }).filter((f) => f.total > 0);

  // Mensual del año elegido: cada semana cuenta en el mes de su jueves (así la semana 1 que empieza en diciembre no cae en diciembre).
  const jueves = (s) => new Date(new Date(`${s.fechaInicio}T00:00:00Z`).getTime() + 3 * 24 * 60 * 60 * 1000);
  const meses = MESES.map((nombre, i) => ({ mes: i + 1, nombre, real: 0, proyectado: 0, anioAnterior: 0, semanas: 0, hectareas: 0 }));
  for (const s of semanas.filter((x) => jueves(x).getUTCFullYear() === anio)) {
    const m = meses[jueves(s).getUTCMonth()];
    const f = fila(s);
    if (f.tipo === 'REAL') m.real += f.embolse;
    else m.proyectado += f.embolse;
    m.anioAnterior += f.anioAnterior || 0;
    m.hectareas = Math.max(m.hectareas, f.hectareas);
    m.semanas += 1;
  }
  const mensual = meses.map((m) => ({ ...m, total: m.real + m.proyectado, diferencia: m.anioAnterior > 0 ? m.real + m.proyectado - m.anioAnterior : null }));

  return { anio, fincas: fincas.map((f) => ({ uuid: f.uuid, nombre: f.nombre })), semanal, porFinca, mensual };
}

export const proyeccionEmbolseService = { calcular };
export default proyeccionEmbolseService;

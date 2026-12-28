import { Op } from 'sequelize';
import { Colaborador, Finca, AsistenciaLugar, Semana } from '../../database/associations.js';
import { asistenciaService } from './asistencia.service.js';
import { asistenciaNovedadService, whereColaboradores } from './asistenciaNovedad.service.js';
import { esFestivo } from '../../utils/festivosColombia.js';
import { ApiError } from '../../utils/ApiError.js';

// Informe semanal o mensual de asistencia: horas laboradas, jornadas incompletas, ausentismo injustificado (día que debía trabajar,
// sin marcaciones y sin novedad que lo cubra), novedades y calidad de las marcaciones. Los días que debe trabajar cada colaborador
// salen de `dias_laborales` (lunes→domingo, por defecto lunes a sábado) sin festivos, desde su fecha de ingreso. Los colaboradores
// con «No marca asistencia» no cuentan para el ausentismo.

export const DIAS_PREDETERMINADOS = '1111110'; // lunes a sábado
const MS_DIA = 86400000;
const HORAS_JORNADA = 8;
// Puesta en marcha de la asistencia con rostro: antes de esta fecha no hay marcaciones y no se cuenta ausentismo.
const INICIO_ASISTENCIA = '2026-11-05';
const r1 = (n) => Math.round(n * 10) / 10;
const pct = (a, b) => (b > 0 ? r1((a / b) * 100) : null);
const diaBogota = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10);
const sumarDias = (f, n) => new Date(new Date(`${f}T12:00:00Z`).getTime() + n * MS_DIA).toISOString().slice(0, 10);
const diasDe = (desde, hasta) => {
  const out = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) out.push(f);
  return out;
};
// 0 = lunes ... 6 = domingo
const diaSemana = (f) => (new Date(`${f}T12:00:00Z`).getUTCDay() + 6) % 7;
const nombre = (c) => `${c.nombre} ${c.apellido || ''}`.trim();
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export const normalizarDias = (d) => (typeof d === 'string' && /^[01]{7}$/.test(d) ? d : DIAS_PREDETERMINADOS);

// Periodo pedido: semana del calendario de la empresa o mes calendario. Devuelve también el periodo anterior (para comparar).
async function resolverPeriodo(query) {
  if (query.periodo === 'mes') {
    const anio = Number(query.anio);
    const mes = Number(query.mes);
    if (!anio || !mes) throw ApiError.badRequest('Indica el año y el mes');
    const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
    const hasta = sumarDias(mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`, -1);
    const pAnio = mes === 1 ? anio - 1 : anio;
    const pMes = mes === 1 ? 12 : mes - 1;
    const pDesde = `${pAnio}-${String(pMes).padStart(2, '0')}-01`;
    return { tipo: 'mes', etiqueta: `${MESES[mes - 1]} ${anio}`, desde, hasta, anterior: { etiqueta: `${MESES[pMes - 1]} ${pAnio}`, desde: pDesde, hasta: sumarDias(desde, -1) } };
  }
  const semana = query.semanaUuid ? await Semana.findOne({ where: { uuid: query.semanaUuid } }) : null;
  if (!semana) throw ApiError.badRequest('Indica la semana');
  const dia = (f) => String(f).slice(0, 10);
  const previa = await Semana.findOne({ where: { fechaFin: { [Op.lt]: semana.fechaInicio } }, order: [['fechaFin', 'DESC']] });
  return {
    tipo: 'semana',
    etiqueta: semana.codigo,
    desde: dia(semana.fechaInicio),
    hasta: dia(semana.fechaFin),
    anterior: previa ? { etiqueta: previa.codigo, desde: dia(previa.fechaInicio), hasta: dia(previa.fechaFin) } : null,
  };
}

async function todasLasJornadas(query, user) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const r = await asistenciaService.jornadas({ ...query, page, limit: 500 }, user);
    out.push(...r.items);
    if (page >= (r.meta?.totalPages || 1)) break;
  }
  return out;
}

async function calcular(query, user, desde, hasta) {
  const hoy = diaBogota(Date.now());
  const ayer = sumarDias(hoy, -1);
  const filtro = { modulo: query.modulo, search: query.search, fincaUuid: query.fincaUuid, lugarUuid: query.lugarUuid, colaboradorUuid: query.colaboradorUuid, desde, hasta };
  const jornadas = desde > hoy ? [] : await todasLasJornadas({ ...filtro, hasta: hasta > hoy ? hoy : hasta }, user);

  // Colaboradores activos del alcance (y del sitio pedido como lugar habitual) más los que tienen jornadas en el periodo.
  const where = { ...whereColaboradores({ modulo: query.modulo, search: query.search }, user), estado: true };
  if (query.colaboradorUuid) where.uuid = query.colaboradorUuid;
  const colaboradores = await Colaborador.findAll({
    where,
    attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'cargo', 'fechaIngreso', 'fincaId', 'lugarId', 'diasLaborales', 'marcaAsistencia'],
    include: [
      { model: Finca, as: 'finca', attributes: ['uuid', 'nombre'], required: false },
      { model: AsistenciaLugar, as: 'lugar', attributes: ['uuid', 'nombre'], required: false, paranoid: false },
    ],
  });
  const conJornada = new Set(jornadas.map((j) => j.colaborador.uuid));
  const enSitio = (c) => {
    if (query.fincaUuid) return c.finca?.uuid === query.fincaUuid;
    if (query.lugarUuid) return c.lugar?.uuid === query.lugarUuid;
    return true;
  };
  const lista = colaboradores.filter((c) => conJornada.has(c.uuid) || (enSitio(c) && c.marcaAsistencia));

  const ausencias = await asistenciaNovedadService.ausenciasEn(desde, hasta);
  const jornadasDe = new Map();
  for (const j of jornadas) {
    if (!jornadasDe.has(j.colaborador.uuid)) jornadasDe.set(j.colaborador.uuid, new Map());
    jornadasDe.get(j.colaborador.uuid).set(j.fecha, j);
  }
  const dias = diasDe(desde, hasta);

  const items = lista.map((c) => {
    const patron = normalizarDias(c.diasLaborales);
    const ingreso = c.fechaIngreso ? String(c.fechaIngreso).slice(0, 10) : null;
    const js = jornadasDe.get(c.uuid) || new Map();
    const x = {
      colaborador: { uuid: c.uuid, nombre: nombre(c), documento: c.documento, cargo: c.cargo || null },
      sitio: c.finca?.nombre || c.lugar?.nombre || null,
      diasLaborales: patron,
      marcaAsistencia: c.marcaAsistencia,
      diasProgramados: 0,
      diasTrabajados: 0,
      diasTrabajadosProgramados: 0,
      minutos: 0,
      horasExtra: 0,
      diasLargos: 0,
      domingosFestivos: 0,
      horasDomingosFestivos: 0,
      incompletas: 0,
      fechasIncompletas: [],
      novedades: {},
      diasNovedad: 0,
      esperados: 0, // días que debía trabajar, ya pasados y sin novedad
      injustificados: 0,
      fechasInjustificadas: [],
      rachaMaxima: 0,
      fueraPerimetro: 0,
      sinGps: 0,
      dias: [],
    };
    let racha = 0;
    for (const f of dias) {
      const j = js.get(f);
      const trabajo = Boolean(j && j.tramos?.length);
      const novedad = ausencias.get(`${c.id}|${f}`)?.tipo || null;
      const festivo = esFestivo(f);
      const programado = x.marcaAsistencia && patron[diaSemana(f)] === '1' && !festivo && (!ingreso || f >= ingreso) && f >= INICIO_ASISTENCIA && f <= hasta;
      const min = j?.minutosEnFincas || 0;
      if (programado) x.diasProgramados += 1;
      if (trabajo) {
        x.diasTrabajados += 1;
        if (programado) x.diasTrabajadosProgramados += 1;
        x.minutos += min;
        if (min > HORAS_JORNADA * 60) {
          x.horasExtra += (min - HORAS_JORNADA * 60) / 60;
          x.diasLargos += 1;
        }
        if (festivo || diaSemana(f) === 6) {
          x.domingosFestivos += 1;
          x.horasDomingosFestivos += min / 60;
        }
        for (const t of j.tramos.filter((t) => t.tipo === 'ESTANCIA')) {
          if (t.entradaGps?.fueraDelArea) x.fueraPerimetro += 1;
          if (t.salidaGps?.fueraDelArea) x.fueraPerimetro += 1;
          if (t.entrada !== null && !t.entradaGps) x.sinGps += 1;
          if (t.salida !== null && !t.salidaGps) x.sinGps += 1;
        }
      }
      if (j?.incompleta && !j.enCurso && !novedad) {
        x.incompletas += 1;
        x.fechasIncompletas.push(f);
      }
      if (programado && f <= ayer && !novedad) x.esperados += 1;
      if (novedad && programado) {
        x.novedades[novedad] = (x.novedades[novedad] || 0) + 1;
        x.diasNovedad += 1;
      }
      // Ausencia injustificada: debía trabajar, el día ya pasó, no marcó y no tiene novedad.
      const injustificado = programado && f <= ayer && !trabajo && !novedad;
      if (injustificado) {
        x.injustificados += 1;
        x.fechasInjustificadas.push(f);
        racha += 1;
        x.rachaMaxima = Math.max(x.rachaMaxima, racha);
      } else if (programado && f <= ayer) racha = 0;
      x.dias.push({ fecha: f, programado, festivo, horas: trabajo ? r1(min / 60) : null, incompleta: Boolean(j?.incompleta && !j.enCurso), novedad, injustificado });
    }
    const esperados = x.esperados;
    x.horas = r1(x.minutos / 60);
    x.horasExtra = r1(x.horasExtra);
    x.horasDomingosFestivos = r1(x.horasDomingosFestivos);
    x.horasPorDia = x.diasTrabajados ? r1(x.minutos / 60 / x.diasTrabajados) : null;
    x.pctAsistencia = x.marcaAsistencia ? pct(Math.min(x.diasTrabajadosProgramados, esperados), esperados) : null;
    x.pctAusentismo = x.marcaAsistencia ? pct(x.injustificados, esperados) : null;
    x.alerta = x.rachaMaxima >= 2 || x.injustificados >= 3;
    delete x.minutos;
    return x;
  });
  items.sort((a, b) => a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es'));

  const marcan = items.filter((i) => i.marcaAsistencia);
  const suma = (arr, k) => arr.reduce((t, i) => t + (i[k] || 0), 0);
  const esperadosTotal = suma(marcan, 'esperados');
  const novedadesTotal = {};
  for (const i of items) for (const [k, v] of Object.entries(i.novedades)) novedadesTotal[k] = (novedadesTotal[k] || 0) + v;
  const resumen = {
    colaboradores: items.length,
    noMarcan: colaboradores.filter((c) => !c.marcaAsistencia && enSitio(c)).length,
    asistieron: items.filter((i) => i.diasTrabajados > 0).length,
    horas: r1(suma(items, 'horas')),
    horasPorColaborador: items.length ? r1(suma(items, 'horas') / Math.max(1, items.filter((i) => i.diasTrabajados > 0).length)) : null,
    horasExtra: r1(suma(items, 'horasExtra')),
    jornadas: suma(items, 'diasTrabajados'),
    incompletas: suma(items, 'incompletas'),
    injustificados: suma(marcan, 'injustificados'),
    conAlerta: items.filter((i) => i.alerta).length,
    diasNovedad: suma(items, 'diasNovedad'),
    novedades: novedadesTotal,
    pctAsistencia: pct(suma(marcan, 'diasTrabajadosProgramados'), esperadosTotal),
    pctAusentismo: pct(suma(marcan, 'injustificados'), esperadosTotal),
    fueraPerimetro: suma(items, 'fueraPerimetro'),
    sinGps: suma(items, 'sinGps'),
    domingosFestivos: suma(items, 'domingosFestivos'),
  };

  // Por sitio habitual del colaborador.
  const porSitio = new Map();
  for (const i of items) {
    const k = i.sitio || 'Sin sitio asignado';
    const s = porSitio.get(k) || { sitio: k, colaboradores: 0, horas: 0, incompletas: 0, injustificados: 0, trabajados: 0, esperados: 0, diasNovedad: 0 };
    s.colaboradores += 1;
    s.horas += i.horas;
    s.incompletas += i.incompletas;
    s.injustificados += i.marcaAsistencia ? i.injustificados : 0;
    s.diasNovedad += i.diasNovedad;
    if (i.marcaAsistencia) {
      s.trabajados += i.diasTrabajadosProgramados;
      s.esperados += i.esperados;
    }
    porSitio.set(k, s);
  }
  const sitios = [...porSitio.values()]
    .map((s) => ({ sitio: s.sitio, colaboradores: s.colaboradores, horas: r1(s.horas), incompletas: s.incompletas, injustificados: s.injustificados, diasNovedad: s.diasNovedad, pctAsistencia: pct(s.trabajados, s.esperados), pctAusentismo: pct(s.injustificados, s.esperados) }))
    .sort((a, b) => a.sitio.localeCompare(b.sitio, 'es'));

  return { resumen, items, sitios };
}

export const asistenciaInformeService = {
  async informe(query, user) {
    const p = await resolverPeriodo(query);
    const actual = await calcular(query, user, p.desde, p.hasta);
    const anterior = p.anterior ? (await calcular(query, user, p.anterior.desde, p.anterior.hasta)).resumen : null;
    return {
      periodo: { tipo: p.tipo, etiqueta: p.etiqueta, desde: p.desde, hasta: p.hasta },
      anterior: p.anterior ? { ...p.anterior, resumen: anterior } : null,
      horasJornada: HORAS_JORNADA,
      ...actual,
    };
  },

  // Días laborales y «marca asistencia» de varios colaboradores a la vez.
  async configurarColaboradores({ colaboradorUuids, diasLaborales, marcaAsistencia }, actorId, user) {
    const where = { ...whereColaboradores({}, user), uuid: { [Op.in]: colaboradorUuids } };
    const data = { updatedBy: actorId };
    if (diasLaborales !== undefined) data.diasLaborales = diasLaborales === null || diasLaborales === DIAS_PREDETERMINADOS ? null : diasLaborales;
    if (marcaAsistencia !== undefined) data.marcaAsistencia = marcaAsistencia;
    const [n] = await Colaborador.update(data, { where });
    return { actualizados: n };
  },

  async listarConfiguracion(query, user) {
    const where = { ...whereColaboradores({ modulo: query.modulo, search: query.search }, user), estado: true };
    const filas = await Colaborador.findAll({
      where,
      attributes: ['uuid', 'nombre', 'apellido', 'documento', 'cargo', 'diasLaborales', 'marcaAsistencia'],
      include: [
        { model: Finca, as: 'finca', attributes: ['nombre'], required: false },
        { model: AsistenciaLugar, as: 'lugar', attributes: ['nombre'], required: false, paranoid: false },
      ],
      order: [['nombre', 'ASC'], ['apellido', 'ASC']],
    });
    return filas.map((c) => ({ uuid: c.uuid, nombre: nombre(c), documento: c.documento, cargo: c.cargo, sitio: c.finca?.nombre || c.lugar?.nombre || null, diasLaborales: normalizarDias(c.diasLaborales), marcaAsistencia: c.marcaAsistencia }));
  },
};

export default asistenciaInformeService;

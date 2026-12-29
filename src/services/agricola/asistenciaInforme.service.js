import { Op } from 'sequelize';
import { Colaborador, Finca, AsistenciaLugar, AsistenciaAvisoJornada, Semana, User, Role } from '../../database/associations.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';
import { mailService } from '../sistema/mail.service.js';
import { pushService } from '../sistema/push.service.js';
import { logger } from '../../utils/logger.js';
import { asistenciaService } from './asistencia.service.js';
import { asistenciaNovedadService, whereColaboradores } from './asistenciaNovedad.service.js';
import { esFestivo } from '../../utils/festivosColombia.js';
import { ApiError } from '../../utils/ApiError.js';
import { horarioEfectivo, normalizarHorarioEntrada, parseHorario, totalSemana, HORARIO_PREDETERMINADO } from '../../utils/horarioAsistencia.js';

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

// Resumen y tabla por sitio a partir de las filas por colaborador (sirve también para el subconjunto de cada destinatario).
function agregar(items, noMarcan = 0) {
  const marcan = items.filter((i) => i.marcaAsistencia);
  const suma = (arr, k) => arr.reduce((t, i) => t + (i[k] || 0), 0);
  const esperadosTotal = suma(marcan, 'esperados');
  const novedadesTotal = {};
  for (const i of items) for (const [k, v] of Object.entries(i.novedades)) novedadesTotal[k] = (novedadesTotal[k] || 0) + v;
  const resumen = {
    colaboradores: items.length,
    noMarcan,
    asistieron: items.filter((i) => i.diasTrabajados > 0).length,
    horas: r1(suma(items, 'horas')),
    horasPorColaborador: items.length ? r1(suma(items, 'horas') / Math.max(1, items.filter((i) => i.diasTrabajados > 0).length)) : null,
    horasExtra: r1(suma(items, 'horasExtra')),
    horasProgramadas: r1(suma(marcan, 'horasProgramadas')),
    pctCumplimientoHoras: pct(suma(marcan, 'horas'), suma(marcan, 'horasProgramadas')),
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

  return { resumen, sitios };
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
    attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'cargo', 'fechaIngreso', 'fincaId', 'lugarId', 'horario', 'marcaAsistencia'],
    include: [
      { model: Finca, as: 'finca', attributes: ['uuid', 'nombre', 'horarioAsistencia'], required: false },
      { model: AsistenciaLugar, as: 'lugar', attributes: ['uuid', 'nombre', 'horario'], required: false, paranoid: false },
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
    // Horas que debe trabajar cada día de la semana (su horario propio, o el de su finca o lugar).
    const { horas: horario, origen: origenHorario } = horarioEfectivo(c, c.finca, c.lugar);
    const patron = horario.map((h) => (h > 0 ? '1' : '0')).join('');
    const ingreso = c.fechaIngreso ? String(c.fechaIngreso).slice(0, 10) : null;
    const js = jornadasDe.get(c.uuid) || new Map();
    const x = {
      colaborador: { uuid: c.uuid, nombre: nombre(c), documento: c.documento, cargo: c.cargo || null },
      sitio: c.finca?.nombre || c.lugar?.nombre || null,
      _fincaId: c.fincaId,
      _lugarId: c.lugarId,
      diasLaborales: patron,
      horario,
      origenHorario,
      horasSemana: totalSemana(horario),
      horasProgramadas: 0, // horas que debía hacer en el periodo (días laborales ya pasados, sin novedad ni festivo)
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
      const horasDia = horario[diaSemana(f)] || 0;
      if (programado) x.diasProgramados += 1;
      if (programado && f <= ayer && !novedad) x.horasProgramadas += horasDia;
      if (trabajo) {
        x.diasTrabajados += 1;
        if (programado) x.diasTrabajadosProgramados += 1;
        x.minutos += min;
        // Extra: lo que pase de las horas de su horario ese día (en un día sin horas, todo es extra).
        const limite = (festivo ? 0 : horasDia) * 60;
        if (min > limite) {
          x.horasExtra += (min - limite) / 60;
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
    x.horasProgramadas = r1(x.horasProgramadas);
    x.horasDomingosFestivos = r1(x.horasDomingosFestivos);
    x.horasPorDia = x.diasTrabajados ? r1(x.minutos / 60 / x.diasTrabajados) : null;
    x.pctAsistencia = x.marcaAsistencia ? pct(Math.min(x.diasTrabajadosProgramados, esperados), esperados) : null;
    x.pctAusentismo = x.marcaAsistencia ? pct(x.injustificados, esperados) : null;
    x.alerta = x.rachaMaxima >= 2 || x.injustificados >= 3;
    delete x.minutos;
    return x;
  });
  items.sort((a, b) => a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es'));

  const noMarcan = colaboradores.filter((c) => !c.marcaAsistencia && enSitio(c)).length;
  return { ...agregar(items, noMarcan), items };
}

// Usuarios activos de un grupo de la configuración (roles + usuarios), con sus fincas y lugares asignados.
async function usuariosDe(cfg) {
  const asignaciones = [
    { model: Finca, as: 'fincas', attributes: ['id'], through: { attributes: [] } },
    { model: AsistenciaLugar, as: 'lugares', attributes: ['id'], through: { attributes: [] }, paranoid: false },
  ];
  const attributes = ['id', 'nombre', 'apellido', 'usuario', 'email'];
  const porRol = cfg.rolesUuids?.length
    ? await User.findAll({
        where: { estado: true },
        attributes,
        include: [{ model: Role, as: 'roles', attributes: ['id'], required: true, where: { uuid: cfg.rolesUuids }, through: { attributes: [] } }, ...asignaciones],
      })
    : [];
  const porUsuario = cfg.usuariosUuids?.length ? await User.findAll({ where: { estado: true, uuid: cfg.usuariosUuids }, attributes, include: asignaciones }) : [];
  return [...new Map([...porRol, ...porUsuario].map((u) => [u.id, u])).values()];
}

// ¿Le toca a este usuario el colaborador? Según sus fincas y lugares asignados; sin ninguno, todos.
const leToca = (u, fincaId, lugarId) => (!u.fincas.length && !u.lugares.length) || u.fincas.some((f) => f.id === fincaId) || u.lugares.some((l) => l.id === lugarId);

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
      items: actual.items.map(({ _fincaId, _lugarId, ...i }) => i),
    };
  },

  // Envía el informe (semanal o mensual) a los usuarios y roles de la configuración de asistencia (tuerca → informe semanal / mensual).
  // Cada uno recibe solo los colaboradores cuyo sitio habitual es una de sus fincas u oficinas asignadas; sin ninguna asignada, todos.
  async enviarInformes(query) {
    const p = await resolverPeriodo(query);
    const sistema = { id: null, roles: ['Administrador'], permissions: [], fincaIds: null, lugarIds: null };
    const actual = await calcular({}, sistema, p.desde, p.hasta);
    const previo = p.anterior ? await calcular({}, sistema, p.anterior.desde, p.anterior.hasta) : null;

    const config = await configuracionService.getAsistenciaAlertasDestinatarios();
    const cfg = p.tipo === 'mes' ? config.informeMensual : config.informeSemanal;
    const usuarios = (await usuariosDe(cfg)).filter((u) => u.email?.trim());

    const r = { periodo: p.etiqueta, destinatarios: usuarios.length, enviados: 0, sinColaboradores: 0, fallidos: 0, correos: [] };
    for (const u of usuarios) {
      const fincas = new Set(u.fincas.map((f) => f.id));
      const lugares = new Set(u.lugares.map((l) => l.id));
      const veTodo = !fincas.size && !lugares.size;
      const suyo = (i) => veTodo || fincas.has(i._fincaId) || lugares.has(i._lugarId);
      const items = actual.items.filter(suyo);
      if (!items.length) {
        r.sinColaboradores += 1;
        continue;
      }
      const { resumen, sitios } = agregar(items);
      const anterior = previo ? agregar(previo.items.filter(suyo)).resumen : null;
      try {
        await mailService.sendInformeAsistencia({
          destinatario: u.email.trim(),
          nombre: `${u.nombre || ''} ${u.apellido || ''}`.trim() || u.usuario,
          periodo: { tipo: p.tipo, etiqueta: p.etiqueta, desde: p.desde, hasta: p.hasta },
          anteriorEtiqueta: p.anterior?.etiqueta || null,
          resumen,
          anterior,
          sitios,
          alertas: items.filter((i) => i.alerta).sort((a, b) => b.injustificados - a.injustificados),
          incompletas: items.filter((i) => i.incompletas).sort((a, b) => b.incompletas - a.incompletas),
        });
        r.enviados += 1;
        r.correos.push(u.email.trim());
      } catch (error) {
        r.fallidos += 1;
        logger.error('No se pudo enviar el informe de asistencia', { userId: u.id, message: error.message });
      }
    }
    return r;
  },

  // Aviso de ausencia del día anterior: debía trabajar (días laborales, sin festivo), no marcó y no tiene novedad. Solo si está activado
  // en la tuerca de asistencia; al colaborador (correo y/o app) y en copia los roles y usuarios elegidos. Un aviso por colaborador y día.
  async enviarAvisosAusencia(fecha) {
    const config = await configuracionService.getAsistenciaAlertasDestinatarios();
    const cfg = config.ausencia;
    const r = { fecha, ausentes: 0, enviados: 0, notificados: 0, sinDestinatario: 0, fallidos: 0 };
    if (!cfg.activo) return r;
    const sistema = { id: null, roles: ['Administrador'], permissions: [], fincaIds: null, lugarIds: null };
    const { items } = await calcular({}, sistema, fecha, fecha);
    const exentos = new Set(config.exentos.colaboradoresUuids);
    const ausentes = items.filter((i) => i.fechasInjustificadas.includes(fecha) && !exentos.has(i.colaborador.uuid));
    r.ausentes = ausentes.length;
    if (!ausentes.length) return r;

    const fichas = new Map(
      (await Colaborador.findAll({ where: { uuid: ausentes.map((i) => i.colaborador.uuid) }, attributes: ['id', 'uuid', 'email', 'userId'] })).map((c) => [c.uuid, c]),
    );
    const avisados = new Set((await AsistenciaAvisoJornada.findAll({ where: { fecha, tipo: 'AUSENCIA' }, attributes: ['colaboradorId'] })).map((a) => a.colaboradorId));
    const copiaUsuarios = await usuariosDe(cfg);
    const fechaTxt = new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

    for (const i of ausentes) {
      const c = fichas.get(i.colaborador.uuid);
      if (!c || avisados.has(c.id)) continue;
      const copias = [...new Set(copiaUsuarios.filter((u) => leToca(u, i._fincaId, i._lugarId)).map((u) => u.email?.trim()).filter(Boolean))];
      const correoColaborador = cfg.alColaborador.correo ? c.email?.trim() : null;
      const porApp = cfg.alColaborador.app && c.userId;
      const [para, ...resto] = correoColaborador ? [correoColaborador, ...copias.filter((x) => x !== correoColaborador)] : copias;
      if (!para && !porApp) {
        r.sinDestinatario += 1;
        continue;
      }
      try {
        if (para) await mailService.sendAusenciaAsistencia({ destinatario: para, cc: resto, nombre: i.colaborador.nombre, fecha, sitio: i.sitio });
        if (porApp) {
          await pushService.enviarAUsuarios([c.userId], {
            titulo: 'Ausencia sin registrar',
            cuerpo: `No tienes marcaciones el ${fechaTxt}. Si faltaste por una novedad (incapacidad, permiso...), avísale a tu superior.`,
            data: { tipo: 'ASISTENCIA_AUSENCIA', fecha },
          });
          r.notificados += 1;
        }
        await AsistenciaAvisoJornada.create({ colaboradorId: c.id, fecha, tipo: 'AUSENCIA', email: para || null });
        if (para) r.enviados += 1;
      } catch (error) {
        r.fallidos += 1;
        logger.error('No se pudo enviar el aviso de ausencia', { colaboradorId: c.id, fecha, message: error.message });
      }
    }
    return r;
  },

  // Job: el semanal sale el lunes desde las 7:00 a. m. (semana anterior) y el mensual el día 1 (mes anterior). Queda anotado lo enviado
  // en la configuración para no repetirlo.
  async enviarProgramados() {
    const bogota = new Date(Date.now() - 5 * 3600000);
    if (bogota.getUTCHours() < 7) return [];
    const hoy = bogota.toISOString().slice(0, 10);
    const hechos = [];
    if (bogota.getUTCDay() === 1) {
      const semana = await Semana.findOne({ where: { fechaFin: { [Op.lt]: hoy } }, order: [['fechaFin', 'DESC']] });
      const clave = 'asistencia_informe_semanal_enviado';
      if (semana && (await configuracionRepository.findByClave(clave))?.valor !== semana.codigo) {
        await configuracionRepository.upsert(clave, semana.codigo, null);
        hechos.push(await this.enviarInformes({ periodo: 'semana', semanaUuid: semana.uuid }));
      }
    }
    if (bogota.getUTCDate() <= 3) {
      const anio = bogota.getUTCMonth() === 0 ? bogota.getUTCFullYear() - 1 : bogota.getUTCFullYear();
      const mes = bogota.getUTCMonth() === 0 ? 12 : bogota.getUTCMonth();
      const marca = `${anio}-${String(mes).padStart(2, '0')}`;
      const clave = 'asistencia_informe_mensual_enviado';
      if ((await configuracionRepository.findByClave(clave))?.valor !== marca) {
        await configuracionRepository.upsert(clave, marca, null);
        hechos.push(await this.enviarInformes({ periodo: 'mes', anio, mes }));
      }
    }
    return hechos;
  },

  // Días laborales y «marca asistencia» de varios colaboradores a la vez.
  async configurarColaboradores({ colaboradorUuids, diasLaborales, horario, marcaAsistencia }, actorId, user) {
    const where = { ...whereColaboradores({}, user), uuid: { [Op.in]: colaboradorUuids } };
    const data = { updatedBy: actorId };
    // Horario propio (7 horas) o null para volver al de su finca o lugar. `diasLaborales` (versión anterior): 8 h en cada día marcado.
    if (horario !== undefined) {
      try {
        data.horario = normalizarHorarioEntrada(horario);
      } catch (e) {
        throw ApiError.badRequest(e.message);
      }
    } else if (diasLaborales !== undefined) {
      data.horario = diasLaborales === null ? null : JSON.stringify(diasLaborales.split('').map((d) => (d === '1' ? 8 : 0)));
    }
    if (marcaAsistencia !== undefined) data.marcaAsistencia = marcaAsistencia;
    const [n] = await Colaborador.update(data, { where });
    return { actualizados: n };
  },

  async listarConfiguracion(query, user) {
    const where = { ...whereColaboradores({ modulo: query.modulo, search: query.search }, user), estado: true };
    const filas = await Colaborador.findAll({
      where,
      attributes: ['uuid', 'nombre', 'apellido', 'documento', 'cargo', 'fincaId', 'lugarId', 'horario', 'marcaAsistencia'],
      include: [
        { model: Finca, as: 'finca', attributes: ['nombre', 'horarioAsistencia'], required: false },
        { model: AsistenciaLugar, as: 'lugar', attributes: ['nombre', 'horario'], required: false, paranoid: false },
      ],
      order: [['nombre', 'ASC'], ['apellido', 'ASC']],
    });
    return filas.map((c) => {
      const ef = horarioEfectivo(c, c.finca, c.lugar);
      return {
        uuid: c.uuid,
        nombre: nombre(c),
        documento: c.documento,
        cargo: c.cargo,
        sitio: c.finca?.nombre || c.lugar?.nombre || null,
        horario: ef.horas,
        origenHorario: ef.origen,
        horasSemana: totalSemana(ef.horas),
        diasLaborales: ef.horas.map((h) => (h > 0 ? '1' : '0')).join(''),
        marcaAsistencia: c.marcaAsistencia,
      };
    });
  },

  // Horarios de las fincas y lugares (los colaboradores sin horario propio usan el de su sitio habitual).
  async horariosSitios() {
    const fincas = await Finca.findAll({ where: { estado: true }, attributes: ['uuid', 'nombre', 'horarioAsistencia'], order: [['nombre', 'ASC']] });
    const lugares = await AsistenciaLugar.findAll({ attributes: ['uuid', 'nombre', 'horario'], order: [['nombre', 'ASC']] });
    const fila = (tipo, x, valor) => {
      const h = parseHorario(valor);
      return { tipo, uuid: x.uuid, nombre: x.nombre, horario: h || HORARIO_PREDETERMINADO, propio: Boolean(h), horasSemana: totalSemana(h || HORARIO_PREDETERMINADO) };
    };
    return [...fincas.map((f) => fila('FINCA', f, f.horarioAsistencia)), ...lugares.map((l) => fila('LUGAR', l, l.horario))];
  },

  async guardarHorarioSitio({ tipo, uuid, horario }) {
    let valor;
    try {
      valor = normalizarHorarioEntrada(horario);
    } catch (e) {
      throw ApiError.badRequest(e.message);
    }
    const Modelo = tipo === 'LUGAR' ? AsistenciaLugar : Finca;
    const sitio = await Modelo.findOne({ where: { uuid } });
    if (!sitio) throw ApiError.notFound(tipo === 'LUGAR' ? 'Lugar no encontrado' : 'Finca no encontrada');
    await sitio.update(tipo === 'LUGAR' ? { horario: valor } : { horarioAsistencia: valor });
    return { tipo, uuid, horario: parseHorario(valor) || HORARIO_PREDETERMINADO, propio: Boolean(valor) };
  },
};

export default asistenciaInformeService;

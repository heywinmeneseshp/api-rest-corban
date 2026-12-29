import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Colaborador, ColaboradorRostro, ColaboradorRostroSolicitud, AsistenciaMarcacion, AsistenciaLugar, AsistenciaAvisoJornada, AsistenciaAvisoSuperior, Finca, User, Role, Permiso, Semana } from '../../database/associations.js';
import { mailService } from '../sistema/mail.service.js';
import { pushService } from '../sistema/push.service.js';
import { horarioEfectivo, totalSemana } from '../../utils/horarioAsistencia.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { asistenciaNovedadService, whereColaboradores } from './asistenciaNovedad.service.js';
import { logger } from '../../utils/logger.js';
import { alcanceColaboradores, enAlcance, MODULO_SANIDAD, MODULOS_COLABORADOR, puedeColaboradoresSanidad } from './colaborador.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { assertFincaPermitida, getFincaIdsPermitidas, getLugarIdsPermitidas } from '../../utils/fincaScope.js';
import { ROLES } from '../../constants/roles.constants.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';

// Asistencia por reconocimiento facial. El servidor NO procesa imágenes: recibe el vector (128 números) que el
// dispositivo calculó con face-api y lo compara con los vectores enrolados (distancia euclidiana). No se guarda ni
// una foto ni el vector de cada marcación, solo la distancia.
export const DESCRIPTOR_LEN = 128;
const MAX_MUESTRAS = 8;
const MARGEN_AMBIGUEDAD = 0.05; // el mejor candidato debe superar al segundo por al menos esto
const MINUTOS_ENTRE_MARCAS = 2;

const umbral = () => {
  const n = Number(process.env.FACE_MATCH_THRESHOLD);
  return Number.isFinite(n) && n > 0 ? n : 0.5;
};

const esAdmin = (user) => (user?.roles || []).includes(ROLES.ADMINISTRADOR);
const tienePermiso = (user, codigo) => esAdmin(user) || (user?.permissions || []).includes(codigo);
// Marca la asistencia de otros: la cuadrilla y quien solo registra asistencia.
const marcaOtros = (user) => tienePermiso(user, PERMISSIONS.ASISTENCIA_MARCAR_CUADRILLA) || tienePermiso(user, PERMISSIONS.ASISTENCIA_REGISTRAR);

export const descriptorValido = (d) =>
  Array.isArray(d) && d.length === DESCRIPTOR_LEN && d.every((x) => typeof x === 'number' && Number.isFinite(x));

export const distancia = (a, b) => {
  let suma = 0;
  for (let i = 0; i < DESCRIPTOR_LEN; i += 1) {
    const diff = a[i] - b[i];
    suma += diff * diff;
  }
  return Math.sqrt(suma);
};

// La BD guarda DATETIME en UTC y mysql2 lo entrega como texto sin zona (dateStrings): se devuelve en ISO con «Z» para que
// el navegador no lo tome como hora local (salía 5 horas adelantado en Colombia).
const isoUtc = (v) => (typeof v === 'string' && !v.includes('T') ? new Date(`${v.replace(' ', 'T')}Z`).toISOString() : new Date(v).toISOString());
const redondear = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const inicioDiaBogota = (fecha) => new Date(`${fecha}T00:00:00-05:00`);
const finDiaBogota = (fecha) => new Date(`${fecha}T23:59:59.999-05:00`);

// Colaboradores enrolados que pueden aparecer en una finca (los de esa finca y los que no tienen finca asignada),
// con todos sus vectores.
async function cargarCandidatos() {
  const colaboradores = await Colaborador.findAll({
    where: { estado: true }, // la finca del colaborador es solo su predeterminada: puede marcar en cualquier finca
    attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'userId'],
    include: [{ model: ColaboradorRostro, as: 'rostros', attributes: ['descriptor'], required: true }],
  });
  return colaboradores.map((c) => ({
    id: c.id,
    uuid: c.uuid,
    nombre: nombreCompleto(c),
    documento: c.documento,
    userId: c.userId,
    vectores: c.rostros.map((r) => (typeof r.descriptor === 'string' ? JSON.parse(r.descriptor) : r.descriptor)),
  }));
}

// Identificación 1:N: la distancia de cada colaborador es la MÍNIMA entre sus vectores (varias poses). Se acepta al
// mejor si está dentro del umbral y supera claramente al segundo; si no, queda como ambigua o no reconocida.
export function identificar(descriptor, candidatos) {
  const ranking = candidatos
    .map((c) => ({ candidato: c, distancia: Math.min(...c.vectores.map((v) => distancia(descriptor, v))) }))
    .sort((a, b) => a.distancia - b.distancia);
  const mejor = ranking[0];
  const segundo = ranking[1];
  const u = umbral();
  if (!mejor || mejor.distancia > u) return { estado: 'NO_RECONOCIDA', mejor, segundo, umbral: u };
  if (segundo && segundo.distancia - mejor.distancia < MARGEN_AMBIGUEDAD) return { estado: 'AMBIGUA', mejor, segundo, umbral: u };
  return { estado: 'VERIFICADA', mejor, segundo, umbral: u };
}

const nombreCompleto = (c) => `${c.nombre} ${c.apellido || ''}`.trim();

const resumenCandidato = (r) => (r ? { uuid: r.candidato.uuid, nombre: nombreCompleto(r.candidato), distancia: redondear(r.distancia) } : null);

async function findColaboradorOrFail(uuid) {
  const colaborador = await Colaborador.findOne({ where: { uuid } });
  if (!colaborador) throw ApiError.notFound('Colaborador no encontrado');
  return colaborador;
}

async function findLugarOrFail(uuid) {
  const lugar = await AsistenciaLugar.findOne({ where: { uuid }, attributes: ['id', 'uuid', 'nombre', 'tipo', 'estado'] });
  if (!lugar) throw ApiError.badRequest('Lugar de asistencia no encontrado');
  return lugar;
}

// Dónde se marcó: finca o lugar de asistencia, con una clave única para agrupar estancias (f12 / l3).
const ubicacionDe = (m) =>
  m.finca
    ? { id: `f${m.finca.id}`, uuid: m.finca.uuid, nombre: m.finca.nombre, tipo: 'FINCA' }
    : m.lugar
      ? { id: `l${m.lugar.id}`, uuid: m.lugar.uuid, nombre: m.lugar.nombre, tipo: m.lugar.tipo }
      : null;

// Filtro por texto: nombre, apellido o identificación del colaborador.
async function aplicarBusqueda(where, search) {
  const texto = String(search || '').trim();
  if (!texto) return;
  const like = { [Op.like]: `%${texto}%` };
  const filas = await Colaborador.findAll({
    where: { [Op.or]: [{ nombre: like }, { apellido: like }, { documento: like }, sequelize.where(sequelize.fn('CONCAT_WS', ' ', sequelize.col('nombre'), sequelize.col('apellido')), like)] },
    attributes: ['id'],
    paranoid: false,
    raw: true,
  });
  where.colaboradorId = { [Op.in]: filas.length ? filas.map((f) => f.id) : [0] };
}

// ─── Marcación fuera del área ───
function perimetroDe(valor) {
  let datos = valor;
  if (typeof datos === 'string') {
    try {
      datos = JSON.parse(datos);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(datos)) return null;
  const puntos = datos.filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
  return puntos.length > 2 ? puntos.map(([lat, lng]) => [Number(lat), Number(lng)]) : null;
}

// Punto en polígono (ray casting) con pares [lat, lng].
export function puntoEnPoligono(lat, lng, poligono) {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i, i += 1) {
    const [yi, xi] = poligono[i];
    const [yj, xj] = poligono[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

function metrosEntre(lat1, lng1, lat2, lng2) {
  const rad = (g) => (g * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Devuelve una función que dice si una marcación quedó fuera de su finca o lugar. Una finca sin perímetro (KML) usa su latitud/longitud y el
// radio configurado en Asistencia. Sin GPS o sin perímetro ni coordenadas no se puede saber y da false. Los perímetros se consultan una vez, no por cada marcación.
async function evaluadorFueraDelArea(rows) {
  const fincaIds = [...new Set(rows.map((r) => r.fincaId).filter(Boolean))];
  const lugarIds = [...new Set(rows.map((r) => r.lugarId).filter(Boolean))];
  const fincas = fincaIds.length ? await Finca.findAll({ where: { id: fincaIds }, attributes: ['id', 'perimetro', 'latitud', 'longitud'], paranoid: false }) : [];
  const radioFinca = fincas.length ? await configuracionService.getAsistenciaRadioFinca() : 0;
  const centros = new Map(fincas.map((f) => [f.id, f.latitud !== null && f.longitud !== null ? { lat: Number(f.latitud), lng: Number(f.longitud) } : null]));
  const lugares = lugarIds.length ? await AsistenciaLugar.findAll({ where: { id: lugarIds }, attributes: ['id', 'lat', 'lng', 'radioMetros'], paranoid: false }) : [];
  const perimetros = new Map(fincas.map((f) => [f.id, perimetroDe(f.perimetro)]));
  const puntos = new Map(lugares.map((l) => [l.id, l]));
  return (m) => {
    if (m.lat === null || m.lng === null) return false;
    const lat = Number(m.lat);
    const lng = Number(m.lng);
    if (m.fincaId) {
      const poligono = perimetros.get(m.fincaId);
      if (poligono) return !puntoEnPoligono(lat, lng, poligono);
      const centro = centros.get(m.fincaId);
      return centro ? metrosEntre(lat, lng, centro.lat, centro.lng) > radioFinca : false;
    }
    const lugar = puntos.get(m.lugarId);
    if (!lugar || lugar.lat === null || lugar.lng === null) return false;
    return metrosEntre(lat, lng, Number(lugar.lat), Number(lugar.lng)) > lugar.radioMetros;
  };
}

// Alcance por fincas asignadas: el usuario ve las marcaciones de sus fincas y todas las de lugares (oficinas, etc.).
// Marcaciones que ve el usuario según sus fincas y lugares asignados (ver utils/fincaScope.js#condicionUbicaciones).
// Regla: quien tiene asignadas fincas o lugares solo ve a los colaboradores cuyo lugar predeterminado (finca u oficina) está entre ellos
// (más su propia ficha), sin importar dónde marcaron. Sin asignaciones ve todo.
const whereAlcance = (user) => {
  const fincaIds = getFincaIdsPermitidas(user);
  const lugarIds = getLugarIdsPermitidas(user);
  if (!fincaIds && !lugarIds) return {};
  const ids = (l) => (l && l.length ? l.map(Number).join(',') : 'NULL');
  const partes = [];
  if (fincaIds) partes.push(`finca_id IN (${ids(fincaIds)})`);
  if (lugarIds) partes.push(`lugar_id IN (${ids(lugarIds)})`);
  if (user?.id) partes.push(`user_id = ${Number(user.id)}`);
  return { [Op.and]: [{ colaboradorId: { [Op.in]: sequelize.literal(`(SELECT id FROM colaboradores WHERE ${partes.join(' OR ')})`) } }] };
};

const LUGAR_ATTRS = ['id', 'uuid', 'nombre', 'tipo'];
const mapLugar = (l) => ({
  uuid: l.uuid,
  nombre: l.nombre,
  tipo: l.tipo,
  direccion: l.direccion ?? null,
  lat: l.lat === null || l.lat === undefined ? null : Number(l.lat),
  lng: l.lng === null || l.lng === undefined ? null : Number(l.lng),
  radioMetros: l.radioMetros,
  estado: l.estado,
});

async function findFincaOrFail(uuid) {
  const finca = await Finca.findOne({ where: { uuid }, attributes: ['id', 'uuid', 'nombre'] });
  if (!finca) throw ApiError.badRequest('Finca no encontrada');
  return finca;
}

// ─── Jornadas ───
// Una jornada es lo que hizo un colaborador en un día (Bogotá): estancias en cada finca (ENTRADA → SALIDA en la misma finca) y
// el tránsito entre la salida de una y la entrada de la siguiente.
const MAX_TURNO_MS = 16 * 3600 * 1000; // una SALIDA cierra la ENTRADA abierta si está a 16 h o menos (turnos que cruzan medianoche)
const DIAS_MAX_JORNADAS = 126;
const MS_DIA = 86400000;
const diaBogota = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10);
const minutosEntre = (a, b) => Math.round((b - a) / 60000);

// `marcaciones`: [{ colaborador: { id, ... }, finca: { id, uuid, nombre }, tipo, ms, gps: { lat, lng } | null }] (cualquier orden).
// Cada estancia lleva el GPS de su entrada y de su salida (`entradaGps` / `salidaGps`) para verlos en el mapa.
// Devuelve las jornadas sin filtrar, con tiempos en ms (los convierte a ISO quien responde).
export function armarJornadas(marcaciones, hoy = diaBogota(Date.now())) {
  const porColaborador = new Map();
  for (const m of [...marcaciones].sort((a, b) => a.ms - b.ms)) {
    if (!porColaborador.has(m.colaborador.id)) porColaborador.set(m.colaborador.id, []);
    porColaborador.get(m.colaborador.id).push(m);
  }

  const jornadas = [];
  for (const marcas of porColaborador.values()) {
    const colaborador = marcas[0].colaborador;
    const porDia = new Map();
    const agregar = (estancia) => {
      const fecha = diaBogota(estancia.entrada ?? estancia.salida);
      if (!porDia.has(fecha)) porDia.set(fecha, []);
      porDia.get(fecha).push(estancia);
    };
    let abierta = null;
    const cerrarSinSalida = () => {
      if (abierta) agregar({ finca: abierta.finca, entrada: abierta.ms, salida: null, entradaGps: abierta.gps, salidaGps: null, entradaManual: abierta.manual, salidaManual: null, estado: 'SIN_SALIDA' });
      abierta = null;
    };

    for (const m of marcas) {
      const mismaAbierta = abierta && abierta.finca.id === m.finca.id && m.ms - abierta.ms <= MAX_TURNO_MS;
      if (m.tipo === 'ENTRADA') {
        if (mismaAbierta) continue; // entrada repetida: cuenta la primera
        cerrarSinSalida();
        abierta = { finca: m.finca, ms: m.ms, gps: m.gps ?? null, manual: m.manual ?? null };
      } else if (mismaAbierta) {
        agregar({ finca: m.finca, entrada: abierta.ms, salida: m.ms, entradaGps: abierta.gps, salidaGps: m.gps ?? null, entradaManual: abierta.manual, salidaManual: m.manual ?? null, estado: 'COMPLETA' });
        abierta = null;
      } else {
        cerrarSinSalida();
        agregar({ finca: m.finca, entrada: null, salida: m.ms, entradaGps: null, salidaGps: m.gps ?? null, entradaManual: null, salidaManual: m.manual ?? null, estado: 'SIN_ENTRADA' });
      }
    }
    cerrarSinSalida();

    for (const [fecha, estancias] of porDia) {
      estancias.sort((a, b) => (a.entrada ?? a.salida) - (b.entrada ?? b.salida));
      const tramos = [];
      estancias.forEach((e, i) => {
        const anterior = estancias[i - 1];
        if (anterior && anterior.salida !== null && e.entrada !== null && e.entrada >= anterior.salida) {
          tramos.push({
            tipo: 'TRANSITO',
            desde: anterior.finca,
            hasta: e.finca,
            salida: anterior.salida,
            entrada: e.entrada,
            minutos: minutosEntre(anterior.salida, e.entrada),
            mismaFinca: anterior.finca.id === e.finca.id,
          });
        }
        const enCurso = e.estado === 'SIN_SALIDA' && fecha === hoy && i === estancias.length - 1;
        tramos.push({
          tipo: 'ESTANCIA',
          ...e,
          estado: enCurso ? 'EN_CURSO' : e.estado,
          minutos: e.estado === 'COMPLETA' ? minutosEntre(e.entrada, e.salida) : null,
        });
      });
      const est = tramos.filter((t) => t.tipo === 'ESTANCIA');
      const tra = tramos.filter((t) => t.tipo === 'TRANSITO');
      const conEntrada = est.filter((t) => t.entrada !== null);
      const conSalida = est.filter((t) => t.salida !== null);
      const primera = conEntrada.reduce((a, t) => (!a || t.entrada < a.entrada ? t : a), null);
      const ultima = conSalida.reduce((a, t) => (!a || t.salida > a.salida ? t : a), null);
      jornadas.push({
        fecha,
        colaborador,
        primeraEntrada: primera ? primera.entrada : null,
        ultimaSalida: ultima ? ultima.salida : null,
        primeraEntradaGps: primera ? primera.entradaGps : null,
        ultimaSalidaGps: ultima ? ultima.salidaGps : null,
        // Marcación ingresada a mano: { por, motivo, registrada } (quién la ingresó); null si fue con rostro.
        primeraEntradaManual: primera ? primera.entradaManual || null : null,
        ultimaSalidaManual: ultima ? ultima.salidaManual || null : null,
        manual: est.some((t) => t.entradaManual || t.salidaManual),
        // Lugar (finca u oficina) de la primera entrada y de la última salida, para el mapa (perímetro de la finca).
        primeraEntradaLugar: primera ? { uuid: primera.finca.uuid, nombre: primera.finca.nombre, tipo: primera.finca.tipo } : null,
        ultimaSalidaLugar: ultima ? { uuid: ultima.finca.uuid, nombre: ultima.finca.nombre, tipo: ultima.finca.tipo } : null,
        minutosEnFincas: est.reduce((s, t) => s + (t.minutos || 0), 0),
        minutosTransito: tra.filter((t) => !t.mismaFinca).reduce((s, t) => s + t.minutos, 0),
        minutosFuera: tra.filter((t) => t.mismaFinca).reduce((s, t) => s + t.minutos, 0),
        lugares: new Set(est.map((t) => t.finca.id)).size,
        incompleta: est.some((t) => t.estado === 'SIN_SALIDA' || t.estado === 'SIN_ENTRADA'),
        enCurso: est.some((t) => t.estado === 'EN_CURSO'),
        tramos,
      });
    }
  }
  return jornadas;
}

// Módulo de colaboradores pedido en la asistencia: Sanidad Vegetal → Colaboradores pide `modulo=SANIDAD_VEGETAL`. Quien solo tiene
// los permisos de Sanidad Vegetal (sin «Ver asistencia») siempre ve únicamente la de ese módulo.
function moduloAsistencia(query, user) {
  if (!tienePermiso(user, PERMISSIONS.ASISTENCIA_VER) && puedeColaboradoresSanidad(user, 'ver')) return MODULO_SANIDAD;
  return MODULOS_COLABORADOR.includes(query.modulo) ? query.modulo : null;
}

// Condición sobre las marcaciones para quedarse con las de los colaboradores de un módulo.
const whereModulo = (modulo) => ({
  colaboradorId: { [Op.in]: sequelize.literal(`(SELECT id FROM colaboradores WHERE modulo = ${sequelize.escape(modulo)})`) },
});

// Sin el permiso de ver la asistencia de otros se ve solo la de su propia ficha, aunque el usuario haya marcado a otras personas
// desde su cuenta. Devuelve el id de su ficha (-1 si no tiene), o null si ve todo lo de su alcance. Con los permisos de Sanidad
// Vegetal ve la de los colaboradores de ese módulo.
async function soloPropio(user, modulo = null) {
  if (tienePermiso(user, PERMISSIONS.ASISTENCIA_VER)) return null;
  if (modulo === MODULO_SANIDAD && puedeColaboradoresSanidad(user, 'ver')) return null;
  const c = await Colaborador.findOne({ where: { userId: user?.id ?? -1 }, attributes: ['id'] });
  return { id: c?.id ?? -1 };
}

const wherePropio = (propio) => ({ colaboradorId: propio.id });

const datosLugar = (d) => {
  const out = {};
  for (const k of ['nombre', 'tipo', 'direccion', 'lat', 'lng', 'radioMetros', 'estado']) if (d[k] !== undefined) out[k] = k === 'nombre' ? String(d[k]).trim() : d[k];
  return out;
};

async function validarNombreLugar(nombre, exceptoId = null) {
  const otro = await AsistenciaLugar.findOne({ where: { nombre: String(nombre).trim() }, attributes: ['id'] });
  if (otro && otro.id !== exceptoId) throw ApiError.conflict('Ya existe un lugar con ese nombre');
}

// Resumen diario a los superiores: los roles y usuarios de Configuración de avisos → Jornadas incompletas, según el lugar
// PREDETERMINADO del colaborador. Sin fincas ni lugares asignados reciben todos.
async function enviarResumenesSuperiores(fecha, incompletas, detalle, r) {
  const { jornadaIncompleta: cfg } = await configuracionService.getAsistenciaAlertasDestinatarios();
  const asignaciones = [
    { model: Finca, as: 'fincas', attributes: ['id'], through: { attributes: [] } },
    { model: AsistenciaLugar, as: 'lugares', attributes: ['id'], through: { attributes: [] }, paranoid: false },
  ];
  const attributes = ['id', 'nombre', 'apellido', 'email'];
  const porRol = cfg.rolesUuids.length
    ? await User.findAll({ where: { estado: true }, attributes, include: [{ model: Role, as: 'roles', attributes: ['id'], required: true, where: { uuid: cfg.rolesUuids }, through: { attributes: [] } }, ...asignaciones] })
    : [];
  const porUsuario = cfg.usuariosUuids.length ? await User.findAll({ where: { estado: true, uuid: cfg.usuariosUuids }, attributes, include: asignaciones }) : [];
  const superiores = [...new Map([...porRol, ...porUsuario].map((u) => [u.id, u])).values()];
  if (!superiores.length) return;
  const avisados = new Set((await AsistenciaAvisoSuperior.findAll({ where: { fecha }, attributes: ['usuarioId'] })).map((a) => a.usuarioId));
  const fincaIds = [...new Set(incompletas.map((j) => j.colaborador.fincaId).filter(Boolean))];
  const lugarIds = [...new Set(incompletas.map((j) => j.colaborador.lugarId).filter(Boolean))];
  const nombresFinca = new Map((await Finca.findAll({ where: { id: fincaIds }, attributes: ['id', 'nombre'] })).map((f) => [f.id, f.nombre]));
  const nombresLugar = new Map((await AsistenciaLugar.findAll({ where: { id: lugarIds }, attributes: ['id', 'nombre'], paranoid: false })).map((l) => [l.id, l.nombre]));

  for (const s of superiores) {
    const email = s.email?.trim();
    if (!email || avisados.has(s.id)) continue;
    const fincas = new Set(s.fincas.map((f) => f.id));
    const lugares = new Set(s.lugares.map((l) => l.id));
    const veTodo = !fincas.size && !lugares.size;
    const filas = incompletas
      .filter((j) => veTodo || fincas.has(j.colaborador.fincaId) || lugares.has(j.colaborador.lugarId))
      .map((j) => ({
        colaborador: j.colaborador.nombre,
        lugar: nombresFinca.get(j.colaborador.fincaId) || nombresLugar.get(j.colaborador.lugarId) || 'Sin lugar predeterminado',
        detalle: detalle.get(j).map((t) => `${t.lugar}: ${t.detalle}`).join(' · '),
      }));
    if (!filas.length) continue;
    try {
      await mailService.sendResumenJornadasIncompletas({ destinatario: email, nombre: nombreCompleto(s), fecha, filas });
      await AsistenciaAvisoSuperior.create({ usuarioId: s.id, fecha, email });
      r.resumenes += 1;
    } catch (error) {
      r.fallidos += 1;
      logger.error('No se pudo enviar el resumen de jornadas incompletas', { usuarioId: s.id, fecha, message: error.message });
    }
  }
}

export const asistenciaService = {
  // Vectores faciales de un colaborador para que el celular lo reconozca sin internet. Solo los de quien ESTE usuario ya marcó (o su propia
  // ficha), para que nadie descargue rostros de gente que no ha marcado en su celular. Devuelve también el umbral y el margen del servidor.
  async descriptoresDe(colaboradorUuid, user) {
    const colaborador = await Colaborador.findOne({ where: { uuid: colaboradorUuid, estado: true }, attributes: ['id', 'uuid', 'nombre', 'apellido', 'userId'] });
    if (!colaborador) throw ApiError.notFound('Colaborador no encontrado');
    const esPropio = Boolean(user?.id) && colaborador.userId === user.id;
    if (!esPropio) {
      const marcado = await AsistenciaMarcacion.count({ where: { colaboradorId: colaborador.id, createdBy: user?.id ?? -1 } });
      if (!marcado) throw ApiError.forbidden('Solo puedes descargar el rostro de colaboradores que ya marcaste');
    }
    const rostros = await ColaboradorRostro.findAll({ where: { colaboradorId: colaborador.id }, attributes: ['descriptor', 'createdAt'] });
    if (!rostros.length) throw ApiError.notFound('El colaborador no tiene rostro registrado');
    const muestras = rostros.map((r) => (typeof r.descriptor === 'string' ? JSON.parse(r.descriptor) : r.descriptor));
    const actualizado = rostros.reduce((max, r) => (r.createdAt && new Date(r.createdAt) > max ? new Date(r.createdAt) : max), new Date(0));
    return {
      colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) },
      muestras,
      umbral: umbral(),
      margen: MARGEN_AMBIGUEDAD,
      actualizado: actualizado.toISOString(),
    };
  },

  // Correo a cada colaborador con jornada incompleta en `fecha` (por defecto ayer). Una vez por colaborador y día.
  async enviarAvisosJornadaIncompleta(fecha = diaBogota(Date.now() - MS_DIA)) {
    const rows = await AsistenciaMarcacion.findAll({
      where: { fechaHora: { [Op.between]: [new Date(inicioDiaBogota(fecha).getTime() - MAX_TURNO_MS), new Date(finDiaBogota(fecha).getTime() + MAX_TURNO_MS)] } },
      attributes: ['tipo', 'fechaHora'],
      include: [
        { model: Colaborador, as: 'colaborador', attributes: ['id', 'uuid', 'userId', 'nombre', 'apellido', 'email', 'estado', 'fincaId', 'lugarId'] },
        { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugar', attributes: LUGAR_ATTRS, paranoid: false },
      ],
    });
    const marcaciones = rows
      .filter((r) => r.colaborador && (r.finca || r.lugar))
      .map((r) => ({
        tipo: r.tipo,
        ms: new Date(isoUtc(r.fechaHora)).getTime(),
        finca: ubicacionDe(r),
        colaborador: {
          id: r.colaborador.id,
          uuid: r.colaborador.uuid,
          userId: r.colaborador.userId,
          nombre: nombreCompleto(r.colaborador),
          email: r.colaborador.email,
          estado: r.colaborador.estado,
          fincaId: r.colaborador.fincaId,
          lugarId: r.colaborador.lugarId,
        },
      }));
    // Quien tiene una novedad ese día (vacaciones, incapacidad...) no recibe la alerta.
    const ausencias = await asistenciaNovedadService.ausenciasEn(fecha, fecha);
    const config = await configuracionService.getAsistenciaAlertasDestinatarios();
    const jornadaIncompleta = config.jornadaIncompleta;
    // Los colaboradores exentos (tuerca de asistencia) no generan avisos.
    const exentos = new Set(config.exentos.colaboradoresUuids);
    const incompletas = armarJornadas(marcaciones).filter(
      (j) => j.fecha === fecha && j.incompleta && j.colaborador.estado && !ausencias.has(`${j.colaborador.id}|${fecha}`) && !exentos.has(j.colaborador.uuid),
    );
    const avisados = await AsistenciaAvisoJornada.findAll({ where: { fecha, tipo: 'INCOMPLETA' }, attributes: ['colaboradorId'] });
    const yaAvisados = new Set(avisados.map((a) => a.colaboradorId));
    const hora = (ms) => new Date(ms).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit' });

    const r = { fecha, incompletas: incompletas.length, enviados: 0, sinEmail: 0, resumenes: 0, fallidos: 0 };
    const detalle = new Map(); // jornada → tramos, también para el resumen de los superiores
    // En copia: los usuarios de los roles elegidos y los usuarios elegidos uno a uno.
    const asignaciones = [
      { model: Finca, as: 'fincas', attributes: ['id'], through: { attributes: [] } },
      { model: AsistenciaLugar, as: 'lugares', attributes: ['id'], through: { attributes: [] }, paranoid: false },
    ];
    const porRol = jornadaIncompleta.rolesUuids?.length
      ? await User.findAll({
          where: { estado: true },
          attributes: ['id', 'email'],
          include: [
            { model: Role, as: 'roles', attributes: ['id'], required: true, where: { uuid: jornadaIncompleta.rolesUuids }, through: { attributes: [] } },
            ...asignaciones,
          ],
        })
      : [];
    const porUsuario = jornadaIncompleta.usuariosUuids?.length
      ? await User.findAll({ where: { estado: true, uuid: jornadaIncompleta.usuariosUuids }, attributes: ['id', 'email'], include: asignaciones })
      : [];
    const usuariosCopia = [...new Map([...porRol, ...porUsuario].map((u) => [u.id, u])).values()];
    // Copia según el lugar predeterminado del colaborador: sus fincas y lugares asignados; sin ninguno asignado, todos.
    const copiasDe = (colaborador) => [
      ...new Set(
        usuariosCopia
          .filter((u) => {
            const veTodo = !u.fincas.length && !u.lugares.length;
            return veTodo || u.fincas.some((f) => f.id === colaborador.fincaId) || u.lugares.some((l) => l.id === colaborador.lugarId);
          })
          .map((u) => u.email?.trim())
          .filter(Boolean),
      ),
    ];
    for (const j of incompletas) {
      const tramos = j.tramos
        .filter((t) => t.tipo === 'ESTANCIA' && (t.estado === 'SIN_SALIDA' || t.estado === 'SIN_ENTRADA'))
        .map((t) =>
          t.estado === 'SIN_SALIDA'
            ? { lugar: t.finca.nombre, detalle: `Entrada a las ${hora(t.entrada)}: falta la salida` }
            : { lugar: t.finca.nombre, detalle: `Salida a las ${hora(t.salida)}: falta la entrada` },
        );
      detalle.set(j, tramos);
      if (yaAvisados.has(j.colaborador.id)) continue;
      // Según la tuerca de asistencia: al colaborador (correo y/o app) y en copia los roles y usuarios elegidos.
      const copias = copiasDe(j.colaborador);
      const correoColaborador = jornadaIncompleta.alColaborador.correo ? j.colaborador.email?.trim() : null;
      const porApp = jornadaIncompleta.alColaborador.app && j.colaborador.userId;
      const [para, ...resto] = correoColaborador ? [correoColaborador, ...copias.filter((c) => c !== correoColaborador)] : copias;
      if (!para && !porApp) {
        r.sinEmail += 1; // sin nadie a quien avisar
        logger.info('Jornada incompleta sin destinatarios', { colaboradorId: j.colaborador.id, fecha });
        continue;
      }
      try {
        if (para) await mailService.sendJornadaIncompleta({ destinatario: para, cc: resto, nombre: j.colaborador.nombre, fecha, tramos });
        if (porApp) {
          await pushService.enviarAUsuarios([j.colaborador.userId], {
            titulo: 'Jornada incompleta',
            cuerpo: `Tu jornada del ${new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })} quedó incompleta: ${tramos.map((t) => `${t.lugar}, ${t.detalle.toLowerCase()}`).join(' · ')}.`,
            data: { tipo: 'ASISTENCIA_JORNADA_INCOMPLETA', fecha },
          });
          r.notificados = (r.notificados || 0) + 1;
        }
        await AsistenciaAvisoJornada.create({ colaboradorId: j.colaborador.id, fecha, tipo: 'INCOMPLETA', email: para || null });
        if (para) r.enviados += 1;
      } catch (error) {
        r.fallidos += 1;
        logger.error('No se pudo enviar el aviso de jornada incompleta', { colaboradorId: j.colaborador.id, fecha, message: error.message });
      }
    }
    if (incompletas.length) await enviarResumenesSuperiores(fecha, incompletas, detalle, r);
    return r;
  },

  // ─── Enrolamiento ───
  // `muestras`: [{ pose, descriptor }] — una por ángulo. Con `reforzar` se agregan a las existentes (tope MAX_MUESTRAS);
  // si no, reemplazan todo. Los vectores anteriores se borran de verdad (no soft delete): es un dato biométrico.
  // Reglas: primer registro directo (su propia ficha, o quien crea/edita colaboradores dentro de sus fincas); reforzar (agregar capturas)
  // sin aprobación; reemplazar un rostro ya registrado → queda como solicitud que aprueba OTRO usuario con permiso.
  async enrolarRostro(colaboradorUuid, { muestras, consentimiento, reforzar = false }, actorId, user) {
    const colaborador = await findColaboradorOrFail(colaboradorUuid);
    const esPropio = Boolean(user?.id) && colaborador.userId === user.id;
    if (!esPropio) {
      const general = tienePermiso(user, PERMISSIONS.COLABORADOR_EDITAR) || tienePermiso(user, PERMISSIONS.COLABORADOR_CREAR);
      // Con los permisos de Sanidad Vegetal, solo los colaboradores de ese módulo.
      const sanidad = (puedeColaboradoresSanidad(user, 'editar') || puedeColaboradoresSanidad(user, 'crear')) && colaborador.modulo === MODULO_SANIDAD;
      // «Registrar asistencia»: solo el primer registro de rostro de un colaborador nuevo (sin rostro). Volver a registrar o
      // reforzar queda para quien administra colaboradores o aprueba rostros.
      const soloNuevos = !general && !sanidad && tienePermiso(user, PERMISSIONS.ASISTENCIA_REGISTRAR);
      if (!general && !sanidad && !soloNuevos) throw ApiError.forbidden('Solo puedes registrar tu propio rostro');
      if (soloNuevos) {
        if (reforzar || (await ColaboradorRostro.count({ where: { colaboradorId: colaborador.id } })) > 0) {
          throw ApiError.forbidden('Este colaborador ya tiene rostro registrado: solo puedes registrar el de colaboradores nuevos');
        }
        if (!enAlcance(colaborador, user, 'ver')) throw ApiError.forbidden('No tienes acceso a este colaborador');
      } else if (!enAlcance(colaborador, user, general ? 'ver' : 'editar') && !(sanidad && enAlcance(colaborador, user, 'crear'))) {
        throw ApiError.forbidden('No tienes acceso a este colaborador');
      }
    }
    if (!consentimiento && !colaborador.rostroConsentimientoAt) {
      throw ApiError.badRequest('Se requiere la autorización del colaborador para registrar su rostro');
    }
    for (const m of muestras) {
      if (!descriptorValido(m.descriptor)) throw ApiError.badRequest(`La muestra "${m.pose || ''}" no es un vector facial válido (128 números)`);
    }

    const actuales = await ColaboradorRostro.findAll({ where: { colaboradorId: colaborador.id }, attributes: ['descriptor'] });
    if (actuales.length > 0 && !reforzar) {
      // Ya tiene rostro: las capturas nuevas esperan aprobación; el rostro actual sigue funcionando.
      const vectores = actuales.map((r) => (typeof r.descriptor === 'string' ? JSON.parse(r.descriptor) : r.descriptor));
      const parecido = Math.min(...muestras.flatMap((m) => vectores.map((v) => distancia(m.descriptor, v))));
      const solicitud = await sequelize.transaction(async (transaction) => {
        // Una sola pendiente por colaborador: la nueva reemplaza a la anterior.
        await ColaboradorRostroSolicitud.update(
          { estado: 'RECHAZADA', muestras: null, nota: 'Reemplazada por una solicitud más reciente', resueltoAt: new Date() },
          { where: { colaboradorId: colaborador.id, estado: 'PENDIENTE' }, transaction },
        );
        return ColaboradorRostroSolicitud.create(
          { colaboradorId: colaborador.id, muestras: muestras.map((m) => ({ pose: m.pose || null, descriptor: m.descriptor })), parecido: redondear(parecido), solicitadoPor: actorId },
          { transaction },
        );
      });
      return { colaboradorUuid, muestras: actuales.length, solicitud: { uuid: solicitud.uuid, estado: 'PENDIENTE', parecido: redondear(parecido) } };
    }

    return sequelize.transaction(async (transaction) => {
      if (!reforzar) await ColaboradorRostro.destroy({ where: { colaboradorId: colaborador.id }, force: true, transaction });
      const existentes = reforzar ? await ColaboradorRostro.count({ where: { colaboradorId: colaborador.id }, transaction }) : 0;
      if (existentes + muestras.length > MAX_MUESTRAS) {
        throw ApiError.badRequest(`Máximo ${MAX_MUESTRAS} muestras por colaborador (ya tiene ${existentes})`);
      }
      await ColaboradorRostro.bulkCreate(
        muestras.map((m) => ({ colaboradorId: colaborador.id, pose: m.pose || null, descriptor: m.descriptor, createdBy: actorId })),
        { transaction },
      );
      if (!colaborador.rostroConsentimientoAt) await colaborador.update({ rostroConsentimientoAt: new Date() }, { transaction });
      return { colaboradorUuid, muestras: existentes + muestras.length };
    });
  },

  async borrarRostro(colaboradorUuid, user) {
    const colaborador = await findColaboradorOrFail(colaboradorUuid);
    if (!tienePermiso(user, PERMISSIONS.ASISTENCIA_APROBAR_ROSTRO)) throw ApiError.forbidden('Quitar un rostro registrado requiere autorización');
    if (!enAlcance(colaborador, user)) throw ApiError.forbidden('No tienes acceso a este colaborador');
    await sequelize.transaction(async (transaction) => {
      await ColaboradorRostro.destroy({ where: { colaboradorId: colaborador.id }, force: true, transaction });
      await colaborador.update({ rostroConsentimientoAt: null }, { transaction });
    });
  },

  // Colaboradores y cuántas muestras faciales tiene cada uno (para las pantallas de enrolamiento).
  async rostrosEstado(query, user) {
    const fincaIds = getFincaIdsPermitidas(user);
    // Quien no administra colaboradores (solo marca) ve únicamente su propia ficha; los demás, los de su alcance.
    const veOtros = [
      PERMISSIONS.COLABORADOR_VER,
      PERMISSIONS.COLABORADOR_CREAR,
      PERMISSIONS.COLABORADOR_EDITAR,
      PERMISSIONS.ASISTENCIA_MARCAR_CUADRILLA,
      PERMISSIONS.ASISTENCIA_REGISTRAR,
      PERMISSIONS.SV_COLABORADOR_VER,
      PERMISSIONS.SV_COLABORADOR_CREAR,
      PERMISSIONS.SV_COLABORADOR_EDITAR,
    ].some((c) => tienePermiso(user, c));
    // Quien marca la cuadrilla ve a todos los de su alcance (de cualquier módulo); los demás según sus permisos de colaboradores.
    const moduloPedido = MODULOS_COLABORADOR.includes(query.modulo) ? query.modulo : null;
    const alcance = alcanceColaboradores(user, 'ver', moduloPedido, { porPermisos: !marcaOtros(user) });
    const where = { estado: true, ...(veOtros ? (alcance ? { [Op.and]: [alcance] } : {}) : { userId: user?.id ?? -1 }) };
    if (query.fincaUuid) assertFincaPermitida(user, (await findFincaOrFail(query.fincaUuid)).id);
    const colaboradores = await Colaborador.findAll({
      where,
      attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'fincaId', 'userId', 'rostroConsentimientoAt'],
      include: [
        { model: Finca, as: 'finca', attributes: ['uuid', 'nombre'] },
        { model: User, as: 'usuario', attributes: ['uuid'] },
      ],
      order: [['nombre', 'ASC']],
    });
    const conteos = await ColaboradorRostro.findAll({
      attributes: ['colaboradorId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      where: { colaboradorId: { [Op.in]: colaboradores.map((c) => c.id) } },
      group: ['colaboradorId'],
      raw: true,
    });
    const porId = new Map(conteos.map((c) => [c.colaboradorId, Number(c.n)]));
    const fincas = await Finca.findAll({
      where: { permiteAsistencia: true, ...(query.fincaUuid ? { uuid: query.fincaUuid } : fincaIds && !user?.esApp ? { id: { [Op.in]: fincaIds } } : {}) },
      attributes: ['uuid', 'nombre'],
      order: [['nombre', 'ASC']],
    });
    const lugares = await AsistenciaLugar.findAll({ where: { estado: true }, attributes: LUGAR_ATTRS, order: [['nombre', 'ASC']] });
    return {
      fincas: fincas.map((f) => ({ uuid: f.uuid, nombre: f.nombre })),
      // Oficinas y otros lugares donde también se marca (visibles para todos).
      lugares: lugares.map((l) => ({ uuid: l.uuid, nombre: l.nombre, tipo: l.tipo })),
      colaboradores: colaboradores.map((c) => ({
        uuid: c.uuid,
        nombre: nombreCompleto(c),
        documento: c.documento,
        userUuid: c.usuario?.uuid ?? null,
        finca: c.finca ? { uuid: c.finca.uuid, nombre: c.finca.nombre } : null,
        muestras: porId.get(c.id) || 0,
        enrolado: (porId.get(c.id) || 0) > 0,
        consentimiento: Boolean(c.rostroConsentimientoAt),
      })),
    };
  },

  // Prueba de reconocimiento (piloto): identifica sin guardar nada y devuelve los dos mejores candidatos con su distancia.
  async probar({ fincaUuid, descriptor }, user) {
    // La finca es opcional: el reconocimiento compara contra todos los colaboradores con rostro registrado.
    if (fincaUuid) assertFincaPermitida(user, (await findFincaOrFail(fincaUuid)).id);
    if (!descriptorValido(descriptor)) throw ApiError.badRequest('El vector facial no es válido (128 números)');
    const candidatos = await cargarCandidatos();
    if (candidatos.length === 0) return { estado: 'SIN_ENROLADOS', umbral: umbral(), mejor: null, segundo: null };
    const r = identificar(descriptor, candidatos);
    return { estado: r.estado, umbral: r.umbral, margen: MARGEN_AMBIGUEDAD, mejor: resumenCandidato(r.mejor), segundo: resumenCandidato(r.segundo) };
  },

  // ─── Marcaciones ───
  // Lote desde la app (cola offline). Idempotente por `uuid`. Devuelve el resultado de cada elemento.
  async registrarMarcaciones(items, actorId, user) {
    const puedeCuadrilla = marcaOtros(user);
    const puedePropia = tienePermiso(user, PERMISSIONS.ASISTENCIA_MARCAR);
    if (!puedeCuadrilla && !puedePropia) throw ApiError.forbidden('No tienes permiso para marcar asistencia');

    const fincaUuids = [...new Set(items.map((i) => i.fincaUuid).filter(Boolean))];
    const lugarUuids = [...new Set(items.map((i) => i.lugarUuid).filter(Boolean))];
    const fincas = fincaUuids.length ? await Finca.findAll({ where: { uuid: { [Op.in]: fincaUuids } }, attributes: ['id', 'uuid', 'permiteAsistencia'] }) : [];
    const lugares = lugarUuids.length ? await AsistenciaLugar.findAll({ where: { uuid: { [Op.in]: lugarUuids } }, attributes: ['id', 'uuid', 'estado'] }) : [];
    const fincaPorUuid = new Map(fincas.map((f) => [f.uuid, f]));
    const lugarPorUuid = new Map(lugares.map((l) => [l.uuid, l]));
    // Cualquier colaborador con rostro registrado puede marcar en cualquier finca: se cargan una sola vez.
    const candidatos = await cargarCandidatos();
    const ya = await AsistenciaMarcacion.findAll({ where: { uuid: { [Op.in]: items.map((i) => i.uuid) } }, attributes: ['uuid'], paranoid: false, raw: true });
    const yaRegistradas = new Set(ya.map((m) => m.uuid));

    const resultados = [];
    for (const item of items) {
      const res = (estado, extra = {}) => resultados.push({ uuid: item.uuid, estado, ...extra });
      if (yaRegistradas.has(item.uuid)) {
        res('DUPLICADA');
        continue;
      }
      // Marca en una finca (respeta las fincas asignadas) o en un lugar de asistencia activo (abierto a todos).
      const finca = item.fincaUuid ? fincaPorUuid.get(item.fincaUuid) : null;
      const lugar = item.lugarUuid ? lugarPorUuid.get(item.lugarUuid) : null;
      if (item.fincaUuid && !finca) {
        res('ERROR', { mensaje: 'Finca no encontrada' });
        continue;
      }
      if (finca && !finca.permiteAsistencia) {
        res('ERROR', { mensaje: 'En esta finca no se toma asistencia' });
        continue;
      }
      if (item.lugarUuid && (!lugar || !lugar.estado)) {
        res('ERROR', { mensaje: lugar ? 'Ese lugar está desactivado' : 'Lugar no encontrado' });
        continue;
      }
      if (!finca && !lugar) {
        res('ERROR', { mensaje: 'Falta la finca o el lugar' });
        continue;
      }
      const lugaresUsuario = user?.esApp ? null : getLugarIdsPermitidas(user);
      if (lugaresUsuario && ((lugar && !lugaresUsuario.includes(lugar.id)) || (finca && !getFincaIdsPermitidas(user)))) {
        res('ERROR', { mensaje: lugar ? 'No tienes acceso a ese lugar' : 'No tienes acceso a esa finca' });
        continue;
      }
      if (finca && !user?.esApp) {
        try {
          assertFincaPermitida(user, finca.id);
        } catch {
          res('ERROR', { mensaje: 'No tienes acceso a esa finca' });
          continue;
        }
      }
      if (!descriptorValido(item.descriptor)) {
        res('ERROR', { mensaje: 'Vector facial inválido' });
        continue;
      }
      if (candidatos.length === 0) {
        res('ERROR', { mensaje: 'No hay colaboradores con rostro registrado' });
        continue;
      }

      const r = identificar(item.descriptor, candidatos);
      if (r.estado !== 'VERIFICADA') {
        res(r.estado, { mejor: resumenCandidato(r.mejor), segundo: resumenCandidato(r.segundo) });
        continue;
      }
      // Kiosco: el rostro identifica a quién se le registra, sea quien sea el usuario de la sesión (queda en «Marcó»).
      const colaborador = r.mejor.candidato;

      const fechaHora = new Date(item.fechaHora);
      const ventana = MINUTOS_ENTRE_MARCAS * 60 * 1000;
      // AUTO: si la última marcación de la persona en las 16 h anteriores es una ENTRADA, esta es la SALIDA; si no, es una ENTRADA.
      // Evita las dos entradas seguidas o la salida marcada en lugar de la entrada. Se decide con la hora de la marcación (sirve offline).
      let tipo = item.tipo;
      if (tipo === 'AUTO') {
        const ultima = await AsistenciaMarcacion.findOne({
          where: { colaboradorId: colaborador.id, fechaHora: { [Op.between]: [new Date(fechaHora.getTime() - MAX_TURNO_MS), fechaHora] } },
          attributes: ['tipo', 'fechaHora'],
          order: [['fechaHora', 'DESC']],
        });
        // Marcó hace menos de 2 minutos: es la misma marcación repetida, no la salida.
        if (ultima && fechaHora.getTime() - new Date(ultima.fechaHora).getTime() < ventana) {
          res('DUPLICADA', { tipo: ultima.tipo, colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) }, mensaje: 'Ya hay una marcación hace menos de 2 minutos' });
          continue;
        }
        tipo = ultima?.tipo === 'ENTRADA' ? 'SALIDA' : 'ENTRADA';
      } else if (tipo === 'ENTRADA') {
        // Dos entradas seguidas el mismo día (hora Colombia): si la anterior fue hace menos de 2 h es un toque repetido y no se
        // registra; si fue antes, la persona se está yendo y marcó «Entrada» por error: se guarda como SALIDA.
        const inicioDia = new Date(Date.UTC(...new Date(fechaHora.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10).split('-').map((n, k) => (k === 1 ? Number(n) - 1 : Number(n)))) + 5 * 3600 * 1000);
        const ultima = await AsistenciaMarcacion.findOne({
          where: { colaboradorId: colaborador.id, fechaHora: { [Op.between]: [inicioDia, fechaHora] } },
          attributes: ['tipo', 'fechaHora'],
          order: [['fechaHora', 'DESC']],
        });
        if (ultima?.tipo === 'ENTRADA') {
          if (fechaHora.getTime() - new Date(ultima.fechaHora).getTime() < 2 * 3600 * 1000) {
            res('DUPLICADA', { tipo: 'ENTRADA', colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) }, mensaje: `${nombreCompleto(colaborador)} ya tiene una entrada registrada hoy` });
            continue;
          }
          tipo = 'SALIDA';
        }
      }
      const cercana = await AsistenciaMarcacion.findOne({
        where: {
          colaboradorId: colaborador.id,
          tipo,
          fechaHora: { [Op.between]: [new Date(fechaHora.getTime() - ventana), new Date(fechaHora.getTime() + ventana)] },
        },
        attributes: ['id'],
      });
      if (cercana) {
        res('DUPLICADA', { tipo, colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) }, mensaje: 'Ya hay una marcación igual hace menos de 2 minutos' });
        continue;
      }

      // Una SALIDA necesita una ENTRADA abierta (su última marcación en las 16 h anteriores es una entrada). Si no la hay, no se
      // registra: se pide confirmar y solo con `confirmarSinEntrada` se guarda igual.
      if (tipo === 'SALIDA' && item.tipo !== 'AUTO' && !item.confirmarSinEntrada) {
        const ultima = await AsistenciaMarcacion.findOne({
          where: { colaboradorId: colaborador.id, fechaHora: { [Op.between]: [new Date(fechaHora.getTime() - MAX_TURNO_MS), fechaHora] } },
          attributes: ['tipo'],
          order: [['fechaHora', 'DESC']],
        });
        if (!ultima || ultima.tipo !== 'ENTRADA') {
          res('SIN_ENTRADA_PREVIA', {
            colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) },
            mensaje: `${nombreCompleto(colaborador)} no tiene una entrada registrada antes de esta salida`,
          });
          continue;
        }
      }

      const creada = await AsistenciaMarcacion.create({
        uuid: item.uuid,
        colaboradorId: colaborador.id,
        fincaId: finca ? finca.id : null,
        lugarId: lugar ? lugar.id : null,
        tipo,
        fechaHora,
        lat: item.lat ?? null,
        lng: item.lng ?? null,
        distancia: redondear(r.mejor.distancia),
        createdBy: actorId,
      });
      yaRegistradas.add(item.uuid);
      // La app avisa en pantalla si marcó fuera del sitio (solo cuando marca con internet y recibe esta respuesta).
      const fueraDelPerimetro = (await evaluadorFueraDelArea([creada]))(creada);
      res('CREADA', { tipo, colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) }, distancia: redondear(r.mejor.distancia), fueraDelPerimetro });
    }

    const cuenta = (e) => resultados.filter((x) => x.estado === e).length;
    return {
      total: items.length,
      creadas: cuenta('CREADA'),
      duplicadas: cuenta('DUPLICADA'),
      noReconocidas: cuenta('NO_RECONOCIDA'),
      ambiguas: cuenta('AMBIGUA'),
      sinEntradaPrevia: cuenta('SIN_ENTRADA_PREVIA'),
      errores: cuenta('ERROR'),
      resultados,
    };
  },

  async listar(query, user) {
    const { page, limit, offset } = getPagination(query);
    const where = {};
    if (query.fincaUuid) {
      const finca = await findFincaOrFail(query.fincaUuid);
      assertFincaPermitida(user, finca.id);
      where.fincaId = finca.id;
    } else if (query.lugarUuid) {
      where.lugarId = (await findLugarOrFail(query.lugarUuid)).id;
    }
    Object.assign(where, whereAlcance(user));
    if (query.colaboradorUuid) {
      const c = await findColaboradorOrFail(query.colaboradorUuid);
      where.colaboradorId = c.id;
    }
    await aplicarBusqueda(where, query.search);
    const modulo = moduloAsistencia(query, user);
    if (modulo) Object.assign(where, { [Op.and]: [...(where[Op.and] || []), whereModulo(modulo)] });
    const propio = await soloPropio(user, modulo);
    if (propio) where[Op.and] = [...(where[Op.and] || []), wherePropio(propio)];
    if (query.desde || query.hasta) {
      where.fechaHora = {
        ...(query.desde ? { [Op.gte]: inicioDiaBogota(query.desde) } : {}),
        ...(query.hasta ? { [Op.lte]: finDiaBogota(query.hasta) } : {}),
      };
    }
    if (query.tipo) where.tipo = query.tipo;
    if (query.alerta === 'SIN_GPS') where[Op.or] = [{ lat: null }, { lng: null }];
    if (query.alerta === 'FUERA') {
      // «Fuera del área» se calcula con el perímetro: se evalúan las que cumplen los demás filtros y se pagina sobre esas.
      const candidatas = await AsistenciaMarcacion.findAll({ where, attributes: ['id', 'fincaId', 'lugarId', 'lat', 'lng'] });
      const fuera = await evaluadorFueraDelArea(candidatas);
      const ids = candidatas.filter(fuera).map((m) => m.id);
      where.id = { [Op.in]: ids.length ? ids : [0] };
    }

    const { rows, count } = await AsistenciaMarcacion.findAndCountAll({
      where,
      limit,
      offset,
      order: [['fechaHora', 'DESC']],
      include: [
        { model: Colaborador, as: 'colaborador', attributes: ['uuid', 'nombre', 'apellido', 'documento', 'cargo'] },
        { model: Finca, as: 'finca', attributes: ['uuid', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugar', attributes: LUGAR_ATTRS, paranoid: false },
      ],
    });
    const autores = await User.findAll({
      where: { id: { [Op.in]: [...new Set(rows.map((r) => r.createdBy).filter(Boolean))] } },
      attributes: ['id', 'nombre', 'apellido'],
      raw: true,
    });
    const nombreAutor = new Map(autores.map((u) => [u.id, `${u.nombre} ${u.apellido || ''}`.trim()]));

    const fueraDelArea = await evaluadorFueraDelArea(rows);
    const items = rows.map((m) => ({
      uuid: m.uuid,
      fueraDelArea: fueraDelArea(m),
      colaborador: m.colaborador ? { uuid: m.colaborador.uuid, nombre: nombreCompleto(m.colaborador), documento: m.colaborador.documento, cargo: m.colaborador.cargo || null } : null,
      finca: m.finca ? { uuid: m.finca.uuid, nombre: m.finca.nombre } : null,
      lugar: m.lugar ? { uuid: m.lugar.uuid, nombre: m.lugar.nombre, tipo: m.lugar.tipo } : null,
      tipo: m.tipo,
      fechaHora: isoUtc(m.fechaHora),
      lat: m.lat === null ? null : Number(m.lat),
      lng: m.lng === null ? null : Number(m.lng),
      distancia: m.distancia === null ? null : Number(m.distancia),
      marcadoPor: nombreAutor.get(m.createdBy) || '',
    }));
    return { items, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  // Informe de horas trabajadas por semana y colaborador (semanas del calendario de la empresa). Suma el tiempo en lugares de
  // cada jornada; una jornada incompleta no suma horas y se cuenta aparte.
  async horasSemanales(query, user) {
    // El rango se ensancha a semanas completas (de la semana de «Desde» a la de «Hasta») para que los promedios no salgan de semanas cortadas.
    if (query.desde && query.hasta) {
      const dia = (f) => String(f).slice(0, 10);
      const primera = await Semana.findOne({ where: { fechaInicio: { [Op.lte]: query.desde }, fechaFin: { [Op.gte]: query.desde } }, attributes: ['fechaInicio'], raw: true });
      const ultima = await Semana.findOne({ where: { fechaInicio: { [Op.lte]: query.hasta }, fechaFin: { [Op.gte]: query.hasta } }, attributes: ['fechaFin'], raw: true });
      query = { ...query, desde: primera ? dia(primera.fechaInicio) : query.desde, hasta: ultima ? dia(ultima.fechaFin) : query.hasta };
    }
    const jornadas = [];
    let rango = null;
    for (let page = 1; ; page += 1) {
      const r = await this.jornadas({ ...query, page, limit: 500 }, user);
      rango = { desde: r.desde, hasta: r.hasta };
      jornadas.push(...r.items);
      if (page >= (r.meta?.totalPages || 1)) break;
    }
    const semanas = await Semana.findAll({
      where: { fechaFin: { [Op.gte]: rango.desde }, fechaInicio: { [Op.lte]: rango.hasta } },
      attributes: ['codigo', 'fechaInicio', 'fechaFin'],
      order: [['fechaInicio', 'ASC']],
      raw: true,
    });
    const semanaDe = (fecha) => semanas.find((s) => fecha >= String(s.fechaInicio).slice(0, 10) && fecha <= String(s.fechaFin).slice(0, 10))?.codigo || 'Sin semana';
    const porColaborador = new Map();
    for (const j of jornadas) {
      const x = porColaborador.get(j.colaborador.uuid) || { colaborador: j.colaborador, semanas: {}, transitoSemanas: {}, novedadesSemanas: {}, novedadTipos: {}, minutos: 0, transito: 0, dias: 0, incompletas: 0, novedades: 0 };
      const codigo = semanaDe(j.fecha);
      x.semanas[codigo] = (x.semanas[codigo] || 0) + (j.minutosEnFincas || 0);
      x.minutos += j.minutosEnFincas || 0;
      x.transitoSemanas[codigo] = (x.transitoSemanas[codigo] || 0) + (j.minutosTransito || 0);
      x.transito += j.minutosTransito || 0;
      if (j.tramos.length) x.dias += 1;
      if (j.incompleta && !j.novedad) x.incompletas += 1;
      if (j.novedad) {
        x.novedades += 1;
        x.novedadesSemanas[codigo] = (x.novedadesSemanas[codigo] || 0) + 1;
        x.novedadTipos[j.novedad] = (x.novedadTipos[j.novedad] || 0) + 1;
      }
      porColaborador.set(j.colaborador.uuid, x);
    }
    const columnas = semanas.map((s) => ({ codigo: s.codigo, desde: String(s.fechaInicio).slice(0, 10), hasta: String(s.fechaFin).slice(0, 10) }));
    if ([...porColaborador.values()].some((x) => x.semanas['Sin semana'])) columnas.push({ codigo: 'Sin semana', desde: null, hasta: null });
    // Meta de cada colaborador: las horas semanales de su horario (propio, de su finca o de su lugar); si usa el predeterminado, la meta general.
    const metaHoras = await configuracionService.getAsistenciaMetaHoras();
    const uuids = [...porColaborador.keys()];
    const fichas = uuids.length
      ? await Colaborador.findAll({
          where: { uuid: uuids },
          attributes: ['uuid', 'fincaId', 'lugarId', 'horario'],
          include: [
            { model: Finca, as: 'finca', attributes: ['horarioAsistencia'], required: false },
            { model: AsistenciaLugar, as: 'lugar', attributes: ['horario'], required: false, paranoid: false },
          ],
        })
      : [];
    for (const c of fichas) {
      const ef = horarioEfectivo(c, c.finca, c.lugar);
      const x = porColaborador.get(c.uuid);
      if (x) x.metaHoras = ef.origen === 'PREDETERMINADO' ? metaHoras : totalSemana(ef.horas);
    }
    return {
      ...rango,
      metaHoras,
      semanas: columnas,
      items: [...porColaborador.values()].sort((a, b) => a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es')),
    };
  },

  async jornadas(query, user) {
    const { page, limit, offset } = getPagination(query);
    const hoy = diaBogota(Date.now());
    const hasta = query.hasta || hoy;
    const desde = query.desde || diaBogota(new Date(`${hasta}T12:00:00Z`).getTime() - 6 * MS_DIA);
    if (desde > hasta) throw ApiError.badRequest('La fecha Desde no puede ser mayor que Hasta');
    if ((new Date(hasta) - new Date(desde)) / MS_DIA + 1 > DIAS_MAX_JORNADAS) {
      throw ApiError.badRequest(`El rango de fechas no puede pasar de ${DIAS_MAX_JORNADAS} días`);
    }

    // Filtro por una finca o un lugar: se queda con las jornadas que pasan por ahí.
    let filtroId = null;
    if (query.fincaUuid) {
      const f = await findFincaOrFail(query.fincaUuid);
      assertFincaPermitida(user, f.id);
      filtroId = `f${f.id}`;
    } else if (query.lugarUuid) {
      filtroId = `l${(await findLugarOrFail(query.lugarUuid)).id}`;
    }
    // Se traen TODAS las fincas permitidas (no solo la filtrada) para no perder el tránsito hacia/desde otras fincas, y 16 h antes y
    // después del rango para emparejar turnos que cruzan medianoche.
    const where = {
      fechaHora: { [Op.between]: [new Date(inicioDiaBogota(desde).getTime() - MAX_TURNO_MS), new Date(finDiaBogota(hasta).getTime() + MAX_TURNO_MS)] },
    };
    Object.assign(where, whereAlcance(user));
    if (query.colaboradorUuid) where.colaboradorId = (await findColaboradorOrFail(query.colaboradorUuid)).id;
    await aplicarBusqueda(where, query.search);
    const modulo = moduloAsistencia(query, user);
    if (modulo) Object.assign(where, { [Op.and]: [...(where[Op.and] || []), whereModulo(modulo)] });
    const propio = await soloPropio(user, modulo);
    if (propio) where[Op.and] = [...(where[Op.and] || []), wherePropio(propio)];

    const rows = await AsistenciaMarcacion.findAll({
      where,
      attributes: ['tipo', 'fechaHora', 'lat', 'lng', 'fincaId', 'lugarId', 'manual', 'motivo', 'createdAt'],
      include: [
        { model: Colaborador, as: 'colaborador', attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'cargo'] },
        { model: User, as: 'creador', attributes: ['nombre'], required: false },
        { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugar', attributes: LUGAR_ATTRS, paranoid: false },
      ],
    });
    const fueraDelArea = await evaluadorFueraDelArea(rows);
    const marcaciones = rows
      .filter((r) => r.colaborador && (r.finca || r.lugar))
      .map((r) => ({
        tipo: r.tipo,
        ms: new Date(isoUtc(r.fechaHora)).getTime(),
        finca: ubicacionDe(r), // la «finca» de la jornada es la ubicación: finca o lugar
        gps: r.lat === null || r.lng === null ? null : { lat: Number(r.lat), lng: Number(r.lng), fueraDelArea: fueraDelArea(r) },
        manual: r.manual ? { por: r.creador?.nombre || null, motivo: r.motivo || null, registrada: r.createdAt ? new Date(r.createdAt).toISOString() : null } : null,
        colaborador: {
          id: r.colaborador.id,
          uuid: r.colaborador.uuid,
          nombre: nombreCompleto(r.colaborador),
          documento: r.colaborador.documento,
          cargo: r.colaborador.cargo || null,
        },
      }));

    const todas = armarJornadas(marcaciones, hoy)
      .filter((j) => j.fecha >= desde && j.fecha <= hasta)
      .filter((j) => !filtroId || j.tramos.some((t) => t.tipo === 'ESTANCIA' && t.finca.id === filtroId))
      .filter((j) => {
        if (!query.alerta) return true;
        const estancias = j.tramos.filter((t) => t.tipo === 'ESTANCIA');
        if (query.alerta === 'FUERA') return estancias.some((t) => t.entradaGps?.fueraDelArea || t.salidaGps?.fueraDelArea);
        return estancias.some((t) => (t.entrada !== null && !t.entradaGps) || (t.salida !== null && !t.salidaGps));
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es'));

    // Novedades (vacaciones, incapacidad...): el día lleva el tipo, y los días de ausencia sin marcaciones también se listan.
    const ausencias = await asistenciaNovedadService.ausenciasEn(desde, hasta);
    for (const j of todas) j.novedad = ausencias.get(`${j.colaborador.id}|${j.fecha}`)?.tipo || null;
    if (ausencias.size && !query.alerta && !filtroId) {
      const permitidos = new Set(
        (
          await Colaborador.findAll({
            where: { ...whereColaboradores({ ...query, modulo }, user), ...(propio ? { id: propio.id } : {}) },
            attributes: ['id'],
            raw: true,
          })
        ).map((c) => c.id),
      );
      const yaListados = new Set(todas.map((j) => `${j.colaborador.id}|${j.fecha}`));
      for (const [clave, a] of ausencias) {
        const [id, fecha] = clave.split('|');
        if (yaListados.has(clave) || !permitidos.has(Number(id)) || !a.colaborador) continue;
        todas.push({
          fecha,
          colaborador: { id: a.colaborador.id, uuid: a.colaborador.uuid, nombre: nombreCompleto(a.colaborador), documento: a.colaborador.documento, cargo: a.colaborador.cargo || null },
          primeraEntrada: null,
          ultimaSalida: null,
          primeraEntradaGps: null,
          ultimaSalidaGps: null,
          primeraEntradaLugar: null,
          ultimaSalidaLugar: null,
          minutosEnFincas: 0,
          minutosTransito: 0,
          minutosFuera: 0,
          lugares: 0,
          incompleta: false,
          enCurso: false,
          tramos: [],
          novedad: a.tipo,
        });
      }
      todas.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es'));
    }

    const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
    const finca = (f) => ({ uuid: f.uuid, nombre: f.nombre, tipo: f.tipo });
    const items = todas.slice(offset, offset + limit).map(({ colaborador: { id: _id, ...colaborador }, ...j }) => ({
      ...j,
      colaborador,
      primeraEntrada: iso(j.primeraEntrada),
      ultimaSalida: iso(j.ultimaSalida),
      tramos: j.tramos.map((t) =>
        t.tipo === 'TRANSITO'
          ? { ...t, desde: finca(t.desde), hasta: finca(t.hasta), salida: iso(t.salida), entrada: iso(t.entrada) }
          : { ...t, finca: finca(t.finca), entrada: iso(t.entrada), salida: iso(t.salida) },
      ),
    }));
    return { desde, hasta, items, meta: buildPaginationMeta({ page, limit, total: todas.length }) };
  },

  // ─── Solicitudes para volver a registrar un rostro ───
  async listarSolicitudesRostro(user) {
    const alcance = alcanceColaboradores(user);
    const filas = await ColaboradorRostroSolicitud.findAll({
      where: { estado: 'PENDIENTE' },
      attributes: ['uuid', 'parecido', 'createdAt', 'solicitadoPor'],
      include: [
        { model: Colaborador, as: 'colaborador', attributes: ['uuid', 'nombre', 'apellido', 'documento', 'fincaId', 'userId'], where: alcance ? { [Op.and]: [alcance] } : undefined },
        { model: User, as: 'solicitante', attributes: ['nombre', 'apellido', 'usuario'] },
      ],
      order: [['createdAt', 'ASC']],
    });
    return filas.map((s) => ({
      uuid: s.uuid,
      colaborador: { uuid: s.colaborador.uuid, nombre: nombreCompleto(s.colaborador), documento: s.colaborador.documento },
      solicitante: s.solicitante ? `${s.solicitante.nombre} ${s.solicitante.apellido || ''}`.trim() : null,
      propia: s.solicitadoPor === user?.id,
      parecido: s.parecido === null ? null : Number(s.parecido),
      fecha: isoUtc(s.createdAt),
    }));
  },

  async resolverSolicitudRostro(uuid, { aprobar, nota }, user) {
    const s = await ColaboradorRostroSolicitud.findOne({ where: { uuid }, include: [{ model: Colaborador, as: 'colaborador' }] });
    if (!s || s.estado !== 'PENDIENTE') throw ApiError.notFound('Solicitud no encontrada o ya resuelta');
    if (!enAlcance(s.colaborador, user)) throw ApiError.forbidden('No tienes acceso a este colaborador');
    if (s.solicitadoPor === user?.id) throw ApiError.forbidden('Otro usuario debe aprobar o rechazar tu solicitud');
    await sequelize.transaction(async (transaction) => {
      if (aprobar) {
        const muestras = typeof s.muestras === 'string' ? JSON.parse(s.muestras) : s.muestras || [];
        await ColaboradorRostro.destroy({ where: { colaboradorId: s.colaboradorId }, force: true, transaction });
        await ColaboradorRostro.bulkCreate(
          muestras.map((m) => ({ colaboradorId: s.colaboradorId, pose: m.pose || null, descriptor: m.descriptor, createdBy: s.solicitadoPor })),
          { transaction },
        );
      }
      // Los vectores de la solicitud se borran siempre: es un dato biométrico.
      await s.update({ estado: aprobar ? 'APROBADA' : 'RECHAZADA', muestras: null, nota: nota || null, resueltoPor: user.id, resueltoAt: new Date() }, { transaction });
    });
    return { uuid, estado: aprobar ? 'APROBADA' : 'RECHAZADA' };
  },

  // Estado de la solicitud más reciente de un colaborador (para «Mi registro»).
  async ultimaSolicitudRostro(colaboradorId) {
    const s = await ColaboradorRostroSolicitud.findOne({ where: { colaboradorId }, attributes: ['uuid', 'estado', 'nota', 'createdAt', 'resueltoAt'], order: [['createdAt', 'DESC'], ['id', 'DESC']] });
    return s ? { uuid: s.uuid, estado: s.estado, nota: s.nota, fecha: isoUtc(s.createdAt), resueltoAt: s.resueltoAt ? isoUtc(s.resueltoAt) : null } : null;
  },

  // ─── Lugares de asistencia (oficinas, plantas, bodegas...) ───
  async listarLugares(query = {}) {
    const lugares = await AsistenciaLugar.findAll({ where: query.activos ? { estado: true } : {}, order: [['estado', 'DESC'], ['nombre', 'ASC']] });
    return lugares.map(mapLugar);
  },

  async crearLugar(datos, actorId) {
    await validarNombreLugar(datos.nombre);
    const lugar = await AsistenciaLugar.create({ ...datosLugar(datos), createdBy: actorId });
    return mapLugar(lugar);
  },

  async actualizarLugar(uuid, datos, actorId) {
    const lugar = await AsistenciaLugar.findOne({ where: { uuid } });
    if (!lugar) throw ApiError.notFound('Lugar no encontrado');
    if (datos.nombre !== undefined) await validarNombreLugar(datos.nombre, lugar.id);
    await lugar.update({ ...datosLugar(datos), updatedBy: actorId });
    return mapLugar(lugar);
  },

  // Se elimina (borrado suave): las marcaciones que ya tiene siguen mostrando su nombre.
  async eliminarLugar(uuid, actorId) {
    const lugar = await AsistenciaLugar.findOne({ where: { uuid } });
    if (!lugar) throw ApiError.notFound('Lugar no encontrado');
    await lugar.update({ deletedBy: actorId });
    await lugar.destroy();
  },

  // Entrada y/o salida ingresadas a mano (hora Colombia) para quien olvidó marcar. Quedan con `manual`, el motivo y quién las
  // ingresó (created_by). Se ubican en la finca o lugar del colaborador. No se repite una marcación igual ni se deja una salida
  // antes de la entrada.
  async registrarManual({ colaboradorUuid, fecha, entrada, salida, motivo }, user) {
    const colaborador = await findColaboradorOrFail(colaboradorUuid);
    if (!enAlcance(colaborador, user)) throw ApiError.forbidden('No tienes acceso a este colaborador');
    if (!colaborador.fincaId && !colaborador.lugarId) throw ApiError.badRequest('El colaborador no tiene finca ni lugar asignado');
    const dia = typeof fecha === 'string' ? fecha.slice(0, 10) : new Date(fecha).toISOString().slice(0, 10);
    const aUtc = (hhmm) => new Date(`${dia}T${hhmm}:00-05:00`);
    const marcas = [];
    if (entrada) marcas.push({ tipo: 'ENTRADA', fechaHora: aUtc(entrada) });
    if (salida) marcas.push({ tipo: 'SALIDA', fechaHora: aUtc(salida) });
    if (entrada && salida && aUtc(salida) <= aUtc(entrada)) throw ApiError.badRequest('La salida debe ser después de la entrada');
    if (marcas.some((m) => m.fechaHora.getTime() > Date.now())) throw ApiError.badRequest('No se pueden registrar marcaciones en el futuro');
    const inicio = new Date(`${dia}T00:00:00-05:00`);
    const fin = new Date(inicio.getTime() + MS_DIA - 1);
    const existentes = await AsistenciaMarcacion.findAll({ where: { colaboradorId: colaborador.id, fechaHora: { [Op.between]: [inicio, fin] } }, attributes: ['tipo', 'fechaHora'] });
    for (const m of marcas) {
      if (existentes.some((e) => e.tipo === m.tipo)) {
        throw ApiError.conflict(`${nombreCompleto(colaborador)} ya tiene una ${m.tipo === 'ENTRADA' ? 'entrada' : 'salida'} registrada ese día`);
      }
    }
    const entradaExistente = existentes.find((e) => e.tipo === 'ENTRADA');
    const horaCo = (v) => new Date(isoUtc(v)).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
    if (salida && !entrada && entradaExistente && aUtc(salida) <= new Date(isoUtc(entradaExistente.fechaHora))) throw ApiError.badRequest(`La salida debe ser después de la entrada registrada (${horaCo(entradaExistente.fechaHora)})`);
    const salidaExistente = existentes.find((e) => e.tipo === 'SALIDA');
    if (entrada && !salida && salidaExistente && aUtc(entrada) >= new Date(isoUtc(salidaExistente.fechaHora))) throw ApiError.badRequest(`La entrada debe ser antes de la salida registrada (${horaCo(salidaExistente.fechaHora)})`);
    await AsistenciaMarcacion.bulkCreate(
      marcas.map((m) => ({ colaboradorId: colaborador.id, fincaId: colaborador.lugarId ? null : colaborador.fincaId, lugarId: colaborador.lugarId || null, tipo: m.tipo, fechaHora: m.fechaHora, manual: true, motivo: motivo.trim(), createdBy: user.id })),
    );
    return { colaborador: { uuid: colaborador.uuid, nombre: nombreCompleto(colaborador) }, fecha: dia, registradas: marcas.map((m) => m.tipo) };
  },

  async eliminar(uuid, actorId) {
    const marcacion = await AsistenciaMarcacion.findOne({ where: { uuid } });
    if (!marcacion) throw ApiError.notFound('Marcación no encontrada');
    await marcacion.update({ deletedBy: actorId });
    await marcacion.destroy();
  },
};

export default asistenciaService;

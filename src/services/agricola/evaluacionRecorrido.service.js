import { Op } from 'sequelize';
import { fueraDeZona, zonaDeFinca } from '../../utils/zonaFinca.js';
import { EvaluacionRecorrido, EvaluacionRecorridoPunto, Finca, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { assertFincaPermitida, getFincaIdsPermitidas } from '../../utils/fincaScope.js';

// Recorrido (traza GPS) del evaluador: la app móvil crea un recorrido por finca, sube sus puntos (cada ~15 s o 15 m) y lo cierra. La web lo
// dibuja por evaluador y día. Los puntos son idempotentes (único recorrido + momento) para poder reenviar la cola offline.
const MAX_PUNTOS_POR_RECORRIDO = 20000;
const MAX_VELOCIDAD_MS = 3; // más rápido que eso no es caminando: salto de GPS
const MIN_VELOCIDAD_MOVIMIENTO_MS = 0.3;
const MAX_PRECISION_M = 50; // puntos con un error mayor (antena celular/wifi, no GPS) no se dibujan

const distanciaM = (a, b) => {
  const rad = (g) => (g * Math.PI) / 180;
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
};

// Distancia recorrida y tiempo en movimiento sobre puntos [{ lat, lng, t en ms }] ordenados.
function recorridoDePuntos(puntos) {
  let distM = 0;
  let movSeg = 0;
  let previo = puntos[0];
  for (let i = 1; i < puntos.length; i += 1) {
    const actual = puntos[i];
    const dt = (actual.t - previo.t) / 1000;
    if (dt <= 0) continue;
    const d = distanciaM(previo, actual);
    const v = d / dt;
    if (v > MAX_VELOCIDAD_MS) continue;
    distM += d;
    if (v > MIN_VELOCIDAD_MOVIMIENTO_MS && dt <= 60) movSeg += dt;
    previo = actual;
  }
  return { distM, movSeg };
}

// La conexión usa dateStrings (texto en UTC sin zona): se lee como UTC para no correr 5 h según la zona del servidor.
const comoMs = (v) => (typeof v === 'string' ? Date.parse(`${v.replace(' ', 'T')}${/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? '' : 'Z'}`) : new Date(v).getTime());

// Limpia la traza: sin puntos imprecisos ni saltos imposibles caminando (más de 3 m/s frente al último punto bueno).
const sqlUtc = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');

function limpiarPuntos(puntos) {
  const out = [];
  for (const p of puntos) {
    if (p.precision !== null && p.precision > MAX_PRECISION_M) continue;
    const prev = out[out.length - 1];
    if (prev) {
      const dt = (p.t - prev.t) / 1000;
      if (dt <= 0 || distanciaM(prev, p) / dt > MAX_VELOCIDAD_MS) continue;
    }
    out.push(p);
  }
  return out;
}

// Recorte del recorrido: si estuvo dentro de la finca y después salió de su zona (perímetro KML + 500 m o, sin KML, 2 km del centro), se
// corta en el último punto dentro. Así no queda el camino a la casa cuando se les olvida terminarlo.
async function zonaDe(r) {
  const finca = await Finca.findByPk(r.fincaId, { attributes: ['latitud', 'longitud', 'perimetro'], paranoid: false });
  return zonaDeFinca(finca);
}

function cortarAlSalir(puntos, zona) {
  let estuvoDentro = false;
  for (let i = 0; i < puntos.length; i += 1) {
    const fuera = fueraDeZona(zona, puntos[i].lat, puntos[i].lng);
    if (!fuera) estuvoDentro = true;
    else if (estuvoDentro) return { puntos: puntos.slice(0, i), fin: puntos[i - 1].t };
  }
  return { puntos, fin: null };
}

async function puntosLimpios(r) {
  const filas = await EvaluacionRecorridoPunto.findAll({ where: { recorridoId: r.id }, attributes: ['lat', 'lng', 'precisionM', 'registradoAt'], order: [['registradoAt', 'ASC']], raw: true });
  const limpios = limpiarPuntos(filas.map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), precision: p.precisionM !== null && p.precisionM !== undefined ? Number(p.precisionM) : null, t: comoMs(p.registradoAt) })));
  const corte = cortarAlSalir(limpios, await zonaDe(r));
  const finRegistrado = r.fin ? comoMs(r.fin) : null;
  const recortado = corte.fin !== null && (finRegistrado === null || corte.fin < finRegistrado);
  return { puntos: corte.puntos, fin: recortado ? corte.fin : finRegistrado, recortado, descartados: filas.length - corte.puntos.length };
}

/** Zona de la finca para que la app cierre sola el recorrido al salir (perímetro KML o centro). */
export async function zonaParaApp(fincaUuid, user) {
  const finca = await Finca.findOne({ where: { uuid: fincaUuid }, attributes: ['id', 'latitud', 'longitud', 'perimetro'] });
  if (!finca) throw ApiError.badRequest('Finca no encontrada');
  assertFincaPermitida(user, finca.id);
  return zonaDeFinca(finca);
}
const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const nombreUsuario = (u) => `${u?.nombre || ''} ${u?.apellido || ''}`.trim() || u?.usuario || '';

async function findRecorridoOrFail(uuid, user, { soloPropio = false } = {}) {
  const r = await EvaluacionRecorrido.findOne({ where: { uuid } });
  if (!r) throw ApiError.notFound('Recorrido no encontrado');
  assertFincaPermitida(user, r.fincaId);
  if (soloPropio && r.usuarioId !== user?.id) throw ApiError.forbidden('Solo puedes modificar tus propios recorridos');
  return r;
}

export const evaluacionRecorridoService = {
  // Crea el recorrido (idempotente por uuid: reenviarlo no duplica). El evaluador es siempre el usuario de la sesión.
  async iniciar(body, user) {
    const finca = await Finca.findOne({ where: { uuid: body.fincaUuid }, attributes: ['id', 'uuid', 'nombre'] });
    if (!finca) throw ApiError.badRequest('Finca no encontrada');
    assertFincaPermitida(user, finca.id);
    const existente = await EvaluacionRecorrido.findOne({ where: { uuid: body.uuid } });
    if (existente) {
      if (existente.usuarioId !== user.id) throw ApiError.forbidden('Este recorrido pertenece a otro usuario');
      return { uuid: existente.uuid };
    }
    const r = await EvaluacionRecorrido.create({ uuid: body.uuid, usuarioId: user.id, fincaId: finca.id, inicio: new Date(body.inicio) });
    return { uuid: r.uuid };
  },

  async cerrar(uuid, body, user) {
    const r = await findRecorridoOrFail(uuid, user, { soloPropio: true });
    if (!r.fin) {
      await r.update({ fin: new Date(body.fin) });
      // Puntos que se alcanzaron a enviar después del fin (p. ej. cierre automático por inactividad): se borran.
      await EvaluacionRecorridoPunto.destroy({ where: { recorridoId: r.id, registradoAt: { [Op.gt]: new Date(body.fin) } } });
    }
    return { uuid: r.uuid };
  },

  // Recibe puntos en lotes; un punto repetido (mismo momento) se ignora.
  async subirPuntos(uuid, puntos, user) {
    const r = await findRecorridoOrFail(uuid, user, { soloPropio: true });
    const actuales = await EvaluacionRecorridoPunto.count({ where: { recorridoId: r.id } });
    if (actuales >= MAX_PUNTOS_POR_RECORRIDO) throw ApiError.badRequest('El recorrido llegó al máximo de puntos permitido');
    const filas = puntos.map((p) => ({ recorridoId: r.id, lat: p.lat, lng: p.lng, precisionM: p.precision ?? null, registradoAt: new Date(p.t) }));
    await EvaluacionRecorridoPunto.bulkCreate(filas, { ignoreDuplicates: true });
    return { recibidos: filas.length };
  },

  // Recorridos por evaluador, finca y día (hora de Bogotá), con distancia y tiempo en movimiento. Solo de las fincas permitidas.
  async listar(query, user) {
    const fincaIds = getFincaIdsPermitidas(user);
    const where = {};
    if (fincaIds) where.fincaId = { [Op.in]: fincaIds };
    if (query.fincaUuid) {
      const finca = await Finca.findOne({ where: { uuid: query.fincaUuid }, attributes: ['id'] });
      if (!finca) throw ApiError.badRequest('Finca no encontrada');
      assertFincaPermitida(user, finca.id);
      where.fincaId = finca.id;
    }
    if (query.usuarioUuid) {
      const u = await User.findOne({ where: { uuid: query.usuarioUuid }, attributes: ['id'] });
      where.usuarioId = u?.id ?? -1;
    }
    if (query.fecha) {
      const desde = new Date(`${query.fecha}T00:00:00-05:00`);
      where.inicio = { [Op.gte]: desde, [Op.lt]: new Date(desde.getTime() + 86400000) };
    }
    const filas = await EvaluacionRecorrido.findAll({
      where,
      include: [
        { model: Finca, as: 'finca', attributes: ['uuid', 'codigo', 'nombre'] },
        { model: User, as: 'usuario', attributes: ['uuid', 'usuario', 'nombre', 'apellido'] },
      ],
      order: [['inicio', 'DESC']],
      limit: 200,
    });
    const items = [];
    for (const r of filas) {
      const { puntos, fin, recortado, descartados } = await puntosLimpios(r);
      const medidas = puntos.length ? recorridoDePuntos(puntos) : { distM: 0, movSeg: 0 };
      items.push({
        uuid: r.uuid,
        finca: r.finca,
        evaluador: r.usuario ? { uuid: r.usuario.uuid, nombre: nombreUsuario(r.usuario) } : null,
        inicio: r.inicio,
        fin: recortado ? sqlUtc(fin) : r.fin, // mismo formato que inicio
        finRegistrado: r.fin,
        recortado, // salió de la finca sin terminarlo: se cortó en el último punto dentro
        descartados, // puntos imprecisos, saltos o posteriores al fin
        puntos: puntos.length,
        distanciaM: redondear(medidas.distM, 0),
        movimientoMin: redondear(medidas.movSeg / 60, 1),
      });
    }
    return { items };
  },

  // Puntos de un recorrido para dibujarlo en el mapa.
  async puntos(uuid, user) {
    const r = await findRecorridoOrFail(uuid, user);
    const { puntos, recortado, descartados } = await puntosLimpios(r);
    return { recortado, descartados, puntos: puntos.map((p) => ({ lat: p.lat, lng: p.lng, t: new Date(p.t).toISOString() })) };
  },
};

export default evaluacionRecorridoService;

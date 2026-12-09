// Transportadoras y estimación de contenedores por transportadora (Proyección semanal).
// - Maestro: se sincroniza desde Logística (api-rest-banarica GET /api/v1/transportadoras/); no se crea a mano.
// - Cada finca tiene una transportadora (fincas.transportadora_id).
// - Mezcla de productos de cada finca: se aprende del histórico de Programación de corte (qué % de sus cajas va a cada
//   producto), con más peso a lo reciente y a la misma época del año anterior. Se calcula al vuelo: se "re-entrena" sola con
//   cada programación nueva. El acierto se mide estimando las últimas semanas con lo que se sabía antes de cada una.
// - Productos que puede hacer cada finca: los programados en los últimos 12 meses, con correcciones a mano (finca_productos).
import { QueryTypes } from 'sequelize';
import { Finca, FincaProducto, Producto, Transportadora, User } from '../../database/associations.js';
import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';
import { mailService } from '../sistema/mail.service.js';
import { sequelize } from '../../database/connection.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { configuracionService } from '../sistema/configuracion.service.js';

const CLAVE_COPIA = 'transportadoras_envio_copia';
// Lo demás del envío que se recuerda: transportadoras desmarcadas y mensaje.
const CLAVE_CONFIG_ENVIO = 'transportadoras_envio_config';
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// Separa también los que vienen juntos en un solo texto («a@x.com, b@x.com», como los trae Logística).
const limpiarCorreos = (lista) => [...new Set((lista || []).flatMap((c) => String(c).split(/[\s,;]+/)).map((c) => c.trim().toLowerCase()).filter(Boolean))];

const DIA = 86400000;
const SEMANA = 7 * DIA;
// Ventana reciente (semanas) y vida media del peso (semanas): una programación de hace 4 semanas pesa la mitad.
const SEMANAS_RECIENTES = 12;
const VIDA_MEDIA = 4;
// Misma época del año anterior: ±3 semanas alrededor de hace un año, hasta 11 semanas adelante (el horizonte de la proyección).
const PESO_EPOCA = 0.5;
// Semanas que se usan para medir el acierto.
const SEMANAS_ACIERTO = 8;

const cajasPorContenedor = (p) =>
  Number(p.cajasPorPalet || 0) * Number(p.cantidadPalets || 0) + Number(p.cajasPorMinipalet || 0) * Number(p.cantidadMinipalets || 0);

const aFecha = (v) => new Date(`${String(v).slice(0, 10)}T00:00:00Z`).getTime();

// Peso de una programación (fecha `t`) para estimar desde la fecha de referencia `ref`. 0 = no cuenta.
function peso(t, ref) {
  const edad = (ref - t) / SEMANA;
  if (edad > 0 && edad <= SEMANAS_RECIENTES) return 0.5 ** (edad / VIDA_MEDIA);
  // Misma época del año anterior.
  const desdeAnio = (t - (ref - 52 * SEMANA)) / SEMANA;
  if (desdeAnio >= -3 && desdeAnio <= 11) return PESO_EPOCA;
  return 0;
}

// Mezcla { fincaId: { productoId: fracción } } y la general (todas las fincas), con lo programado antes de `ref`.
function aprenderMezcla(filas, ref) {
  const porFinca = new Map();
  const general = new Map();
  for (const f of filas) {
    if (f.t >= ref) continue;
    const w = peso(f.t, ref);
    if (!w) continue;
    const v = w * f.cajas;
    if (!porFinca.has(f.fincaId)) porFinca.set(f.fincaId, new Map());
    const m = porFinca.get(f.fincaId);
    m.set(f.productoId, (m.get(f.productoId) || 0) + v);
    general.set(f.productoId, (general.get(f.productoId) || 0) + v);
  }
  const normalizar = (m) => {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    return total > 0 ? new Map([...m.entries()].map(([k, x]) => [k, x / total])) : new Map();
  };
  return { porFinca: new Map([...porFinca.entries()].map(([k, m]) => [k, normalizar(m)])), general: normalizar(general) };
}

// Mezcla de una finca restringida a sus productos permitidos (sin historial: la general, también restringida).
function mezclaDeFinca(aprendida, fincaId, permitidos) {
  const propia = aprendida.porFinca.get(fincaId);
  const base = propia && propia.size ? propia : aprendida.general;
  const filtrada = [...base.entries()].filter(([p]) => !permitidos || permitidos.has(p));
  const total = filtrada.reduce((a, [, x]) => a + x, 0);
  return { mezcla: new Map(total > 0 ? filtrada.map(([p, x]) => [p, x / total]) : []), general: !(propia && propia.size) };
}

async function programaciones(desde) {
  const filas = await sequelize.query(
    `SELECT finca_id AS fincaId, producto_id AS productoId, fecha, SUM(cajas_programadas) AS cajas
       FROM programacion_corte
      WHERE deleted_at IS NULL AND producto_id IS NOT NULL AND fecha >= :desde
      GROUP BY finca_id, producto_id, fecha`,
    { replacements: { desde }, type: QueryTypes.SELECT },
  );
  return filas.map((f) => ({ fincaId: Number(f.fincaId), productoId: Number(f.productoId), t: aFecha(f.fecha), cajas: Number(f.cajas) || 0 })).filter((f) => f.cajas > 0);
}

async function fetchLogistica() {
  const [baseUrl, apiKey] = await Promise.all([configuracionService.getBanaricaApiUrl(), configuracionService.getBanaricaApiKey()]);
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/transportadoras/`, { headers: apiKey ? { api: apiKey } : {}, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const lista = await response.json();
    if (!Array.isArray(lista)) throw new Error('Respuesta inesperada');
    return lista;
  } catch (error) {
    logger.error('Error al consultar transportadoras de Logística', { message: error.message });
    throw ApiError.internal('No se pudo consultar las transportadoras en el API de Logística');
  }
}

const serializar = (t, fincas = []) => ({
  uuid: t.uuid,
  consecutivo: t.consecutivo,
  nombre: t.nombre,
  telefono: t.telefono,
  email: t.email,
  estado: t.estado,
  correos: limpiarCorreos(Array.isArray(t.correos) ? t.correos : []),
  fincas: fincas.map((f) => ({ uuid: f.uuid, nombre: f.nombre })),
});

export const transportadoraService = {
  async listar() {
    const lista = await Transportadora.findAll({ order: [['nombre', 'ASC']], include: [{ model: Finca, as: 'fincas', attributes: ['uuid', 'nombre'], required: false }] });
    return lista.map((t) => serializar(t, t.fincas || []));
  },

  async sincronizarDesdeLogistica() {
    const lista = await fetchLogistica();
    let creadas = 0;
    let actualizadas = 0;
    let inactivas = 0;
    for (const x of lista) {
      const idLogistica = Number(x.id);
      const nombre = String(x.razon_social || x.nombre || x.consecutivo || '').trim();
      if (!idLogistica || !nombre) continue;
      const datos = {
        consecutivo: x.consecutivo ? String(x.consecutivo).trim().slice(0, 30) : null,
        nombre: nombre.slice(0, 200),
        telefono: x.tel ? String(x.tel).trim().slice(0, 60) : null,
        email: x.email ? String(x.email).trim().slice(0, 150) : null,
        estado: !x.isBlock,
      };
      if (!datos.estado) inactivas += 1;
      const actual = await Transportadora.findOne({ where: { idLogistica } });
      // Los correos se llenan con el de Logística solo si están vacíos (en Corbana se pueden editar).
      const deLogistica = limpiarCorreos([datos.email || '']).filter((c) => EMAIL.test(c));
      const correoLogistica = deLogistica.length ? deLogistica : null;
      if (actual) {
        if (correoLogistica && !(Array.isArray(actual.correos) && actual.correos.length)) datos.correos = correoLogistica;
        await actual.update(datos);
        actualizadas += 1;
      } else {
        await Transportadora.create({ idLogistica, ...datos, correos: correoLogistica });
        creadas += 1;
      }
    }
    return { recibidas: lista.length, creadas, actualizadas, inactivas };
  },

  // Todo lo que necesita la sección «Contenedores por transportadora» de la Proyección semanal.
  async datosProyeccion() {
    const hoy = Date.now();
    const desde = new Date(hoy - (52 + 16) * SEMANA).toISOString().slice(0, 10);
    const [transportadoras, fincas, productos, correcciones, filas] = await Promise.all([
      Transportadora.findAll({ where: { estado: true }, order: [['nombre', 'ASC']] }),
      Finca.findAll({ where: { estado: true }, attributes: ['id', 'uuid', 'nombre', 'transportadoraId'], order: [['nombre', 'ASC']] }),
      Producto.findAll({ attributes: ['id', 'uuid', 'nombre', 'cajasPorPalet', 'cantidadPalets', 'cajasPorMinipalet', 'cantidadMinipalets'] }),
      FincaProducto.findAll(),
      programaciones(desde),
    ]);
    const uuidTransp = new Map(transportadoras.map((t) => [t.id, t.uuid]));
    const uuidProd = new Map(productos.map((p) => [p.id, p.uuid]));
    const cc = new Map(productos.map((p) => [p.id, cajasPorContenedor(p)]));

    // Productos permitidos: los programados en los últimos 12 meses ± correcciones a mano.
    const anio = hoy - 52 * SEMANA;
    const aprendidos = new Map();
    for (const f of filas) {
      if (f.t < anio) continue;
      if (!aprendidos.has(f.fincaId)) aprendidos.set(f.fincaId, new Set());
      aprendidos.get(f.fincaId).add(f.productoId);
    }
    const manual = new Map();
    for (const c of correcciones) {
      if (!manual.has(c.fincaId)) manual.set(c.fincaId, new Map());
      manual.get(c.fincaId).set(c.productoId, c.permitido);
    }
    const permitidosDe = (fincaId) => {
      const s = new Set(aprendidos.get(fincaId) || []);
      for (const [p, ok] of manual.get(fincaId) || []) {
        if (ok) s.add(p);
        else s.delete(p);
      }
      return s;
    };

    const aprendida = aprenderMezcla(filas, hoy);
    const porFinca = {};
    for (const f of fincas) {
      const permitidos = permitidosDe(f.id);
      // Sin productos conocidos (ni historial ni correcciones): no se restringe.
      const { mezcla, general } = mezclaDeFinca(aprendida, f.id, permitidos.size ? permitidos : null);
      porFinca[f.uuid] = {
        nombre: f.nombre,
        transportadoraUuid: f.transportadoraId ? uuidTransp.get(f.transportadoraId) || null : null,
        mezcla: Object.fromEntries([...mezcla.entries()].map(([p, x]) => [uuidProd.get(p), Math.round(x * 10000) / 10000])),
        usaMezclaGeneral: general,
        // [productoUuid] permitidos; null = sin restricción conocida.
        permitidos: permitidos.size ? [...permitidos].map((p) => uuidProd.get(p)).filter(Boolean) : null,
        aprendidos: [...(aprendidos.get(f.id) || [])].map((p) => uuidProd.get(p)).filter(Boolean),
        corregidos: Object.fromEntries([...(manual.get(f.id) || [])].map(([p, ok]) => [uuidProd.get(p), ok])),
      };
    }

    // Acierto: para cada una de las últimas semanas, la mezcla aprendida con lo anterior vs. lo programado esa semana (en contenedores).
    let error = 0;
    let real = 0;
    let semanasMedidas = 0;
    const lunes = (t) => {
      const d = new Date(t);
      return t - ((d.getUTCDay() + 6) % 7) * DIA;
    };
    const inicioActual = lunes(aFecha(new Date(hoy).toISOString()));
    for (let k = 1; k <= SEMANAS_ACIERTO; k += 1) {
      const ini = inicioActual - k * SEMANA;
      const fin = ini + SEMANA;
      const semana = filas.filter((f) => f.t >= ini && f.t < fin);
      if (!semana.length) continue;
      const mezclaRef = aprenderMezcla(filas, ini);
      const porF = new Map();
      for (const f of semana) {
        if (!porF.has(f.fincaId)) porF.set(f.fincaId, new Map());
        const m = porF.get(f.fincaId);
        m.set(f.productoId, (m.get(f.productoId) || 0) + f.cajas);
      }
      let medida = false;
      for (const [fincaId, m] of porF) {
        const total = [...m.values()].reduce((a, b) => a + b, 0);
        const { mezcla } = mezclaDeFinca(mezclaRef, fincaId, null);
        if (!mezcla.size) continue;
        const productosSemana = new Set([...m.keys(), ...mezcla.keys()]);
        for (const p of productosSemana) {
          const c = cc.get(p);
          if (!(c > 0)) continue;
          const act = (m.get(p) || 0) / c;
          const est = (total * (mezcla.get(p) || 0)) / c;
          error += Math.abs(est - act);
          real += act;
          medida = true;
        }
      }
      if (medida) semanasMedidas += 1;
    }
    // Acierto = 1 − (error de reparto ÷ contenedores reales). El error cuenta dos veces lo mal repartido (lo que sobra en un producto falta en otro).
    const acierto = real > 0 ? Math.max(0, 1 - error / (2 * real)) : null;

    return {
      transportadoras: transportadoras.map((t) => serializar(t)),
      fincas: porFinca,
      acierto: acierto === null ? null : Math.round(acierto * 1000) / 10,
      semanasMedidas,
    };
  },

  async guardarCorreos({ transportadoraUuid, correos }) {
    const t = await Transportadora.findOne({ where: { uuid: transportadoraUuid } });
    if (!t) throw ApiError.notFound('Transportadora no encontrada');
    const lista = limpiarCorreos(correos);
    const malos = lista.filter((c) => !EMAIL.test(c));
    if (malos.length) throw ApiError.badRequest(`Correo no válido: ${malos.join(', ')}`);
    await t.update({ correos: lista });
    return { transportadoraUuid, correos: lista };
  },

  // Datos para el envío: correos en copia guardados del último envío y usuarios activos con correo (para elegirlos en copia).
  async datosEnvio() {
    const [c, usuarios] = await Promise.all([
      configuracionRepository.findByClave(CLAVE_COPIA),
      User.findAll({ where: { estado: true }, attributes: ['nombre', 'apellido', 'email'], order: [['nombre', 'ASC']] }),
    ]);
    let copia = [];
    try {
      copia = JSON.parse(c?.valor || '[]');
    } catch {
      copia = [];
    }
    let config = {};
    try {
      config = JSON.parse((await configuracionRepository.findByClave(CLAVE_CONFIG_ENVIO))?.valor || '{}') || {};
    } catch {
      config = {};
    }
    return {
      copia: Array.isArray(copia) ? copia : [],
      excluidas: Array.isArray(config.excluidas) ? config.excluidas : [],
      mensaje: config.mensaje || '',
      usuarios: usuarios.filter((u) => u.email).map((u) => ({ nombre: `${u.nombre || ''} ${u.apellido || ''}`.trim(), email: String(u.email).toLowerCase() })),
    };
  },

  // Guarda la configuración del envío apenas se cambia (copia, transportadoras desmarcadas y mensaje).
  async guardarConfigEnvio({ copia, excluidas, mensaje }, actorId) {
    const cc = limpiarCorreos(copia);
    const malos = cc.filter((x) => !EMAIL.test(x));
    if (malos.length) throw ApiError.badRequest(`Correo no válido: ${malos.join(', ')}`);
    await configuracionRepository.upsert(CLAVE_COPIA, JSON.stringify(cc), actorId);
    await configuracionRepository.upsert(CLAVE_CONFIG_ENVIO, JSON.stringify({ excluidas: [...new Set(excluidas || [])], mensaje: mensaje || '' }), actorId);
    return { copia: cc, excluidas: excluidas || [], mensaje: mensaje || '' };
  },

  // Envía a cada transportadora su Excel (armado en la web) a sus correos, con copia a `copia`. Guarda la copia para la próxima vez.
  async enviar({ envios, copia, mensaje, semana }, actorId) {
    const cc = limpiarCorreos(copia);
    const malos = cc.filter((x) => !EMAIL.test(x));
    if (malos.length) throw ApiError.badRequest(`Correo no válido: ${malos.join(', ')}`);
    const resultado = [];
    for (const e of envios) {
      const t = await Transportadora.findOne({ where: { uuid: e.transportadoraUuid } });
      if (!t) {
        resultado.push({ transportadoraUuid: e.transportadoraUuid, ok: false, error: 'Transportadora no encontrada' });
        continue;
      }
      const para = limpiarCorreos(Array.isArray(t.correos) ? t.correos : []);
      if (!para.length) {
        resultado.push({ transportadora: t.nombre, ok: false, error: 'No tiene correos' });
        continue;
      }
      const texto = (mensaje && String(mensaje).trim()) || `Adjunto la estimación semanal de contenedores para ${t.nombre}${semana ? ` desde la semana ${semana}` : ''}.`;
      try {
        await mailService.sendComunicado(
          { email: para.join(', '), cc: cc.filter((x) => !para.includes(x)) },
          { asunto: `Estimación de contenedores${semana ? ` ${semana}` : ''} — ${t.nombre}`, mensaje: texto, attachments: [{ filename: e.adjunto.nombre, content: Buffer.from(e.adjunto.base64, 'base64') }] },
        );
        resultado.push({ transportadora: t.nombre, ok: true, correos: para });
      } catch (err) {
        resultado.push({ transportadora: t.nombre, ok: false, error: err.message });
      }
    }
    await configuracionRepository.upsert(CLAVE_COPIA, JSON.stringify(cc), actorId);
    return { resultado, enviados: resultado.filter((r) => r.ok).length };
  },

  async asignar({ fincaUuid, transportadoraUuid }) {
    const finca = await Finca.findOne({ where: { uuid: fincaUuid } });
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    let transportadoraId = null;
    if (transportadoraUuid) {
      const t = await Transportadora.findOne({ where: { uuid: transportadoraUuid } });
      if (!t) throw ApiError.notFound('Transportadora no encontrada');
      transportadoraId = t.id;
    }
    await finca.update({ transportadoraId });
    return { fincaUuid, transportadoraUuid: transportadoraUuid || null };
  },

  // Corrige si una finca puede hacer un producto. `permitido` null quita la corrección (vuelve a lo aprendido).
  async corregirProducto({ fincaUuid, productoUuid, permitido }, actorId) {
    const [finca, producto] = await Promise.all([Finca.findOne({ where: { uuid: fincaUuid } }), Producto.findOne({ where: { uuid: productoUuid } })]);
    if (!finca || !producto) throw ApiError.notFound('Finca o producto no encontrado');
    const actual = await FincaProducto.findOne({ where: { fincaId: finca.id, productoId: producto.id } });
    if (permitido === null) {
      if (actual) await actual.destroy();
    } else if (actual) {
      await actual.update({ permitido, updatedBy: actorId });
    } else {
      await FincaProducto.create({ fincaId: finca.id, productoId: producto.id, permitido, updatedBy: actorId });
    }
    return { fincaUuid, productoUuid, permitido };
  },
};

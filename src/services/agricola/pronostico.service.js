import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Op, fn, col, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Finca, Semana, RacimoMovimiento, FincaSemanaLiquidacion } from '../../database/associations.js';
import { racimoMovimientoRepository } from '../../repositories/agricola/racimoMovimiento.repository.js';
import { produccionSemanalRepository } from '../../repositories/agricola/produccionSemanal.repository.js';
import { semanaRepository } from '../../repositories/agricola/semana.repository.js';
import { hectareasPorFincaYSemana } from './dashboard.service.js';
import { crearEstimadorEmbolsePorHa } from './embolsePorHectarea.js';
import { cargarClimaSemanal, crearVistaClima, ajustarRatioClima, crearAjusteTermico } from './pronosticoClima.js';
import { ApiError } from '../../utils/ApiError.js';
import { mailService } from '../sistema/mail.service.js';
import { getFincaIdsPermitidas } from '../../utils/fincaScope.js';
import { logger } from '../../utils/logger.js';
import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';
import { configuracionService } from '../sistema/configuracion.service.js';

// Ratios editados a mano en la proyección semanal: { [fincaUuid | 'GLOBAL']: { [semanaCodigo]: ratio } }. Se guardan para todos los usuarios
// y reemplazan el ratio proyectado de esa finca y semana (las semanas reales no se tocan).
const CLAVE_RATIO_MANUAL = 'pronostico_ratio_manual';
// Cajas adicionales ingresadas a mano por semana: { [fincaUuid | 'GLOBAL']: { [semanaCodigo]: cajas } }. Se suman a las cajas 20k.
const CLAVE_CAJAS_ADICIONALES = 'pronostico_cajas_adicionales';
// Cajas "Proyectada" fijadas a mano por semana (por defecto es la Estimación = cajas 20k + adicionales): { [fincaUuid | 'GLOBAL']: { [semanaCodigo]: cajas } }.
const CLAVE_CAJAS_PROYECTADAS = 'pronostico_cajas_proyectadas';
// Patrón de corte fijado a mano para estimar (fila «Para estimar» de la tarjeta): { [fincaUuid | 'GLOBAL']: { 8: %, 9: %, ... } }.
// Reemplaza el promedio de las últimas 5 cintas liquidadas en el reparto por edad de las semanas estimadas.
const CLAVE_PATRON_MANUAL = 'pronostico_patron_manual';
// Correos que reciben la proyección semanal (lista guardada para todos; se ajusta al enviar): ["a@b.com", ...].
const CLAVE_DESTINATARIOS_ENVIO = 'pronostico_envio_destinatarios';
// Ajustes a mano de Cajas por producto: { [semanaCodigo]: { [productoUuid]: cajas } } (reemplazan el reparto de esa celda).
const CLAVE_AJUSTES_PRODUCTOS = 'pronostico_productos_ajustes';
// Abreviaturas de los productos en las tablas de la Proyección semanal: { [productoUuid]: 'BFT' }.
const CLAVE_ABREVIATURAS_PRODUCTOS = 'pronostico_productos_abreviaturas';
const parsearJson = (v, porDefecto) => {
  if (v === null || v === undefined) return porDefecto;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return porDefecto;
  }
};
// Guarda una versión de la proyección (pronostico_envios): las Cajas Proyectadas de cada finca y semana. `correos` vacío = versión
// guardada sin enviar.
async function guardarVersionFilas(query, rows, user, enviadoPorNombre, correos, mensaje, { nombre = null, productos = null } = {}) {
  const filas = rows.map((r) => ({
    fincaUuid: r.fincaUuid ?? null,
    fincaNombre: r.fincaNombre || null,
    semanaCodigo: r.semanaCodigo,
    cajas: Math.round(Number(r.cajasProyectada ?? r.cajasTotal ?? r.cajas20kg ?? 0) * 100) / 100,
  }));
  const ahora = new Date();
  const uuid = crypto.randomUUID();
  const dd = (n) => String(n).padStart(2, '0');
  const fechaTxt = `${dd(ahora.getDate())}/${dd(ahora.getMonth() + 1)} ${dd(ahora.getHours())}:${dd(ahora.getMinutes())}`;
  const nombreFinal = (nombre && String(nombre).trim()) || `${correos.length ? 'Enviada' : 'Versión'} ${fechaTxt}`;
  await sequelize.query(
    `INSERT INTO pronostico_envios (uuid, nombre, enviado_por, enviado_por_nombre, destinatarios, mensaje, filtros, filas, productos, created_at, updated_at)
     VALUES (:uuid, :nombre, :enviadoPor, :enviadoPorNombre, :destinatarios, :mensaje, :filtros, :filas, :productos, :ahora, :ahora)`,
    {
      replacements: {
        uuid,
        nombre: nombreFinal.slice(0, 120),
        productos: productos ? JSON.stringify(productos) : null,
        enviadoPor: user?.id ?? null,
        enviadoPorNombre,
        destinatarios: JSON.stringify(correos),
        mensaje: mensaje || null,
        filtros: JSON.stringify({ fincaUuids: query.fincaUuids || null, semanaInicioUuid: query.semanaInicioUuid || null, semanas: query.semanas || null }),
        filas: JSON.stringify(filas),
        ahora,
      },
      type: QueryTypes.INSERT,
    },
  );
  return { uuid, ahora, nombre: nombreFinal };
}

// Última versión de la proyección (enviada o solo guardada, tabla pronostico_envios) o null.
async function ultimoEnvio() {
  const [fila] = await sequelize.query(
    'SELECT uuid, nombre, enviado_por_nombre AS enviadoPorNombre, destinatarios, filas, productos, created_at AS enviadoEn FROM pronostico_envios ORDER BY id DESC LIMIT 1',
    { type: QueryTypes.SELECT },
  );
  return fila
    ? { ...fila, destinatarios: parsearJson(fila.destinatarios, []), filas: parsearJson(fila.filas, []), productos: parsearJson(fila.productos, null) }
    : null;
}
async function leerMapa(clave) {
  const c = await configuracionRepository.findByClave(clave);
  try {
    return c?.valor ? JSON.parse(c.valor) || {} : {};
  } catch {
    return {};
  }
}
async function leerRatiosManuales() {
  const c = await configuracionRepository.findByClave(CLAVE_RATIO_MANUAL);
  try {
    return c?.valor ? JSON.parse(c.valor) || {} : {};
  } catch {
    return {};
  }
}

// Tabla de cuantiles de error histórico (5%/95%) por horizonte, generada por
// `scripts/generar-cuantiles-error.mjs` y validada contra un período de
// holdout (ver esa validación en el propio script) — se carga una vez al
// iniciar el proceso, NO se recalcula por request (recalcularla exigiría
// re-correr el backtest completo, carísimo para un request en vivo). Debe
// regenerarse periódicamente (ej. trimestral) a medida que se acumula más
// historia real; mientras tanto sigue siendo válida, solo menos precisa.
const CUANTILES_ERROR_PATH = fileURLToPath(new URL('./pronostico.errorQuantiles.json', import.meta.url));
let cuantilesError = null;
try {
  cuantilesError = JSON.parse(readFileSync(CUANTILES_ERROR_PATH, 'utf8'));
} catch (err) {
  logger.warn(`Pronóstico: no se pudo cargar ${CUANTILES_ERROR_PATH} (${err.message}) — IC quedará null hasta regenerarla con scripts/generar-cuantiles-error.mjs`);
}

// Ventana de edad fija para v1 (sin catálogo de restricciones de corte por
// finca todavía): la política de la empresa solo permite cortar hasta los 12
// semanas de edad — un racimo embolsado en la semana E se considera
// cosechable entre E+7 y E+11 semanas después (edades 8 a 12). Confirmado
// contra 18 meses de datos reales: edad 13+ es prácticamente inexistente
// (387 de 4.36M racimos, ~0.01%) — cuando aparece es excepción o error de
// captura, no debe alimentar la tasa histórica del pronóstico.
const EDADES = [8, 9, 10, 11, 12];
const EDAD_MAX = EDADES[EDADES.length - 1];
// Ventana "reciente": semanas hacia atrás para tener suficientes cohortes ya
// cerradas (todas sus edades transcurridas) con las que calcular la tasa
// reciente por edad y el ratio de las últimas semanas reales.
const RECIENTE_LOOKBACK = EDAD_MAX + 20;
// Corte duro deliberado, no un descuido: se probó reemplazarlo por shrinkage
// empírico (Bühlmann-Straub) y también por un β fijo muy grande ("casi 100%
// tasa global") — ver PLAN.md y el historial de esta sesión. Ambas variantes
// mejoraban notablemente el MAPE/Bias en la ventana de ajuste (2024-07 a
// 2026-05), pero al validar contra un período histórico independiente
// (2023-06 a 2024-06, nunca usado durante el ajuste) el resultado se
// revertía o quedaba mixto — la "mejora" era sobreajuste al período de
// prueba, no una mejora real y generalizable. Se conserva este corte duro
// hasta tener más historia real acumulada o una validación cruzada temporal
// propiamente construida (varias ventanas, no 2 elegidas a mano).
const MIN_COHORTES_FINCA = 5;
const SEMANAS_RATIO = 8;
// Ratio cajas/racimo: nivel reciente con peso exponencial (más peso a lo más nuevo). El backtest mostró que el histórico de la misma
// semana de años anteriores sesga el ratio ~10% hacia abajo y que el nivel reciente de semanas limpias lo predice mucho mejor.
const SEMANAS_RATIO_NIVEL = Number(process.env.PRONOSTICO_RATIO_N ?? 8);
const ALFA_RATIO = Number(process.env.PRONOSTICO_RATIO_ALFA ?? 0.5);
// Semanas recientes que se saltan siempre al medir el nivel (los racimos se cargan con rezago). 1 = solo la semana en curso/última; el
// resto se filtra por completitud (ver ratiosRecientes). Con 2 se vuelve al comportamiento anterior (saltar siempre 2).
const SEMANAS_SALTAR_RATIO = Number(process.env.PRONOSTICO_RATIO_SALTAR ?? 1);
// Una semana reciente se considera incompleta si sus racimos cosechados son menos de esta fracción de la mediana de las 4 semanas previas.
const COMPLETITUD_MIN_RATIO = 0.85;
// Semanas con un ratio fuera de este rango son de captura incompleta o duplicada, no de rendimiento real.
const RATIO_MIN = 0.7;
const RATIO_MAX = 1.3;
const MIN_SEMANAS_RATIO_FINCA = 3;
// Ratio por semana proyectada: nivel reciente × cambio estacional esperado. El cambio de cada semana se mide en años anteriores como
// ratio(esa semana) / nivel que tenía el ratio en la misma fecha de "hoy" de ese año; se promedia entre años, se atenúa (el ratio de
// años distintos no se repite exacto) y se acota.
const RATIO_ESTACIONAL_ACTIVO = process.env.PRONOSTICO_RATIO_ESTACIONAL !== '0';
const RATIO_ESTACIONAL_ATENUACION = Number(process.env.PRONOSTICO_RATIO_ATENUACION ?? 0.6);
// Clima (Open-Meteo, desde 2023): ajuste del ratio por radiación/lluvia/humedad/temperatura rezagadas y corrimiento de la curva de corte por
// grados-día. Se pueden apagar con PRONOSTICO_RATIO_CLIMA=0 / PRONOSTICO_EDAD_TERMICA=0.
const RATIO_CLIMA_ACTIVO = process.env.PRONOSTICO_RATIO_CLIMA !== '0';
const EDAD_TERMICA_LAMBDA = process.env.PRONOSTICO_EDAD_TERMICA === '0' ? 0 : Number(process.env.PRONOSTICO_EDAD_TERMICA_LAMBDA ?? 0.75);
const RATIO_ESTACIONAL_MIN = 0.88;
const RATIO_ESTACIONAL_MAX = 1.12;
// Componente "estacional": además de la tendencia reciente, se compara la
// MISMA semana del calendario (numero_semana) en años anteriores — el ratio
// y el aprovechamiento se calculan combinando (promedio simple) ambas
// señales, no solo la reciente.
// Años de historia que usa el ratio estacional: todos los que haya (la base solo tiene datos desde 2023; al crecer, se aprovechan solos).
const ANIOS_ESTACIONAL = 10;
// La tasa de corte por edad sí compara solo los últimos años (calibrada así en el backtest).
const ANIOS_TASA_ESTACIONAL = 3;
const TOLERANCIA_SEMANA_ESTACIONAL = 1;
// Ventana total a traer de la base de datos: la reciente + los años de
// comparación estacional + margen — en una sola consulta, no una por año.
const SEMANAS_LOOKBACK_FETCH = 53 * ANIOS_ESTACIONAL + RECIENTE_LOOKBACK + 5;

const MS_POR_SEMANA = 7 * 24 * 60 * 60 * 1000;
const toISODate = (date) => date.toISOString().slice(0, 10);

// Holt-Winters aditivo para el Ratio (cajas/racimo) — sustituye el blend fijo
// 50/50 reciente+estacional SOLO cuando hay suficiente historial real propio
// (ver HW_MIN_SEMANAS); si no, cae al blend original sin cambios. Período
// estacional = 52 (semana 53 se pliega sobre el bucket 52 — ver faseSemana).
//
// ESTADO: implementado y correcto, pero DESACTIVADO por defecto
// (HW_EXPERIMENTO_ACTIVO=false) — evaluado con backtest y a propósito no
// promovido a línea base todavía. El seguimiento operativo real (no el
// calendario, que existe desde 2021) recién empieza el 2023-01-02 — con
// HW_MIN_SEMANAS=130, Holt-Winters solo puede activarse para asOfDate desde
// ~2025-08 en adelante, lo que deja UNA sola ventana de evaluación
// disponible (2025-08 a 2026-05, 10 fechas asOfDate, N=40 por horizonte) en
// vez de las múltiples ventanas independientes que este proyecto exige antes
// de adoptar un cambio (ver nota de MIN_COHORTES_FINCA — shrinkage/pooling
// se descartaron tras 11 ventanas de validación cruzada). En esa única
// ventana el patrón es consistente pero mixto: MAPE y Bias mejoran
// claramente a 1-4 semanas (Bias -13%→-5% aprox.), pero el MAPE empeora
// fuerte a 8-12 semanas (16%→30% en 12 semanas) mientras el Bias sigue
// mejorando — probablemente el componente de tendencia compone error al
// extrapolar más lejos. Con una sola ventana no alcanza el estándar de
// evidencia ya aplicado a cada otra decisión de este archivo — se deja el
// toggle listo para revisitar cuando haya una segunda ventana madura
// disponible (aprox. mediados de 2026), en vez de borrar el trabajo.
const HW_M = 52;
// 2 ciclos completos (104 semanas) para inicializar nivel/tendencia/
// estacionalidad + margen para que el grid search de α/β/γ tenga suficientes
// residuos post-inicialización con los que comparar configuraciones.
const HW_MIN_SEMANAS = Math.ceil(2.5 * HW_M);
const HW_GRID = [0.1, 0.3, 0.5, 0.7, 0.9];
// Toggle de experimento para el backtest A/B (paso 5 del plan de rigor
// estadístico) — con esto en false (default), el comportamiento es idéntico
// al blend 50/50 ya validado; se activa solo para comparar en
// scripts/backtest-pronostico.mjs (PRONOSTICO_EXPERIMENTO_HW=1). Ver nota
// de estado arriba antes de considerar activarlo por defecto.
const HW_EXPERIMENTO_ACTIVO = process.env.PRONOSTICO_EXPERIMENTO_HW === '1';

// Intervalos de confianza por bootstrap no paramétrico: B=200 réplicas da
// una granularidad de percentil de 0.5% para un IC del 90% (percentiles 5 y
// 95 de 200 valores ordenados), suficientemente estable sin ser costoso
// (Efron) — ver plan de rigor estadístico.
const BOOTSTRAP_B = 200;

// PRNG determinístico (mulberry32) — no necesita ser criptográfico, solo
// reproducible dentro de un mismo request. Semilla fija arbitraria.
function crearRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function resolveFincas(fincaUuidsCsv, user) {
  const permitidas = getFincaIdsPermitidas(user); // null = sin restricción
  const where = { estado: true };
  if (fincaUuidsCsv) {
    const uuids = fincaUuidsCsv.split(',').map((s) => s.trim()).filter(Boolean);
    if (uuids.length === 0) throw ApiError.badRequest('fincaUuids no puede estar vacío');
    where.uuid = { [Op.in]: uuids };
  } else if (permitidas !== null) {
    where.id = { [Op.in]: permitidas };
  }
  let fincas = await Finca.findAll({ where, attributes: ['id', 'uuid', 'codigo', 'nombre'], order: [['nombre', 'ASC']] });
  if (permitidas !== null) {
    const permitidasSet = new Set(permitidas);
    fincas = fincas.filter((f) => permitidasSet.has(f.id));
  }
  if (fincas.length === 0) throw ApiError.notFound('No hay fincas disponibles para esa selección');
  return fincas;
}

async function resolveSemanaInicio(semanaInicioUuid, asOfDate) {
  const semana = semanaInicioUuid
    ? await Semana.findOne({ where: { uuid: semanaInicioUuid } })
    : await semanaRepository.findByFecha(toISODate(asOfDate));
  if (!semana) {
    throw ApiError.notFound('No se encontró la semana inicial (o no hay una semana registrada para la fecha actual)');
  }
  return semana;
}

// Hace todo el trabajo pesado una sola vez — getPronostico y
// exportPronosticoToExcel comparten este cálculo. `asOfDate` solo lo usa el
// backtesting harness (scripts/backtest-pronostico.mjs) para simular "hoy"
// en el pasado y comparar la proyección contra lo que realmente pasó — la
// API en vivo siempre llama sin este argumento (default = ahora mismo).
async function computeForecast(query, user, asOfDate = new Date()) {
  const fincas = await resolveFincas(query.fincaUuids, user);
  const semanaInicio = await resolveSemanaInicio(query.semanaInicioUuid, asOfDate);
  const semanasCount = query.semanas ? Number(query.semanas) : 8;
  // Ventana de la gráfica del ratio: semanas pasadas y futuras alrededor de hoy (la proyección se calcula hasta cubrir las futuras).
  const ratioPasadas = Math.max(0, Math.min(156, Number(query.ratioPasadas ?? 26)));
  const ratioFuturas = Math.max(0, Math.min(53, Number(query.ratioFuturas ?? 0)));
  const simulacion = Boolean(query.simularDesde);
  const pctNoCosechadoOverride =
    query.pctNoCosechado !== undefined && query.pctNoCosechado !== '' && query.pctNoCosechado !== null
      ? Number(query.pctNoCosechado)
      : null;

  // Los saldos reales son los de HOY: solo se usan en la consulta en vivo (el backtest simula fechas pasadas y no los tiene).
  const enVivo = Math.abs(Date.now() - asOfDate.getTime()) < 24 * 60 * 60 * 1000;
  const hoy = await semanaRepository.findByFecha(toISODate(asOfDate));
  if (!hoy) {
    throw ApiError.notFound('No hay una semana de calendario registrada para la fecha actual — revisa el calendario de semanas.');
  }

  // Ventana completa de semanas (lookback + proyección) en una sola
  // consulta, ordenada por fecha real — el id de semana solo refleja el
  // orden en que se creó cada fila, no el orden cronológico.
  const inicioFecha = new Date(semanaInicio.fechaInicio);
  const desdeFecha = toISODate(new Date(inicioFecha.getTime() - SEMANAS_LOOKBACK_FETCH * MS_POR_SEMANA));
  const semanasHastaHoy = Math.max(0, Math.round((new Date(hoy.fechaInicio).getTime() - inicioFecha.getTime()) / MS_POR_SEMANA));
  const semanasCalculo = Math.max(semanasCount, ratioFuturas > 0 ? semanasHastaHoy + ratioFuturas + 1 : 0);
  const hastaFecha = toISODate(new Date(inicioFecha.getTime() + (semanasCalculo - 1) * MS_POR_SEMANA));
  const semanas = await Semana.findAll({
    where: { fechaInicio: { [Op.gte]: desdeFecha, [Op.lte]: hastaFecha } },
    attributes: ['id', 'uuid', 'codigo', 'anio', 'numeroSemana', 'fechaInicio'],
    order: [['fechaInicio', 'ASC']],
    raw: true,
  });
  const startIdx = semanas.findIndex((s) => s.id === semanaInicio.id);
  if (startIdx === -1) {
    throw ApiError.notFound('La semana inicial no tiene suficiente historial de semanas alrededor para proyectar');
  }
  const semanaIds = semanas.map((s) => s.id);

  // Si el calendario de semanas (Maestros > Semanas) no tiene generado el
  // año siguiente, la ventana solicitada se corta antes de completar
  // `semanasCount` — sin este aviso, un usuario con varias fincas
  // seleccionadas puede confundir el corte con que "se repiten las
  // semanas" (cada finca vuelve a arrancar en la misma última semana
  // disponible en vez de seguir avanzando).
  const semanasDisponibles = Math.max(0, Math.min(semanasCount, semanas.length - startIdx));
  const calendarioIncompleto = semanasDisponibles < semanasCount;
  const ultimaSemanaDisponible = semanas[semanas.length - 1];

  // Alcance de fincas para las 3 consultas: el permiso completo del usuario
  // (no solo las seleccionadas), para poder calcular una tasa "global" de
  // respaldo sin filtrar de más ni revelar datos fuera de su permiso.
  const scopeFincaIds = getFincaIdsPermitidas(user); // null = sin restricción

  const [embolseMap, cosechadoMap, cajasMap, cohorteCosechadoRows] = await Promise.all([
    racimoMovimientoRepository.getEmbolsePorFincaYSemana({ fincaIds: scopeFincaIds, semanaEmbolseIds: semanaIds }),
    racimoMovimientoRepository.getCosechadoPorFincaYSemana({ fincaIds: scopeFincaIds, semanaRegistroIds: semanaIds }),
    produccionSemanalRepository.getCajasPorFincaYSemana({ fincaIds: scopeFincaIds, semanaIds }),
    racimoMovimientoRepository.getCosechadoPorFincaCohorte({ fincaIds: scopeFincaIds, semanaEmbolseIds: semanaIds }),
  ]);

  const climaSemanal = RATIO_CLIMA_ACTIVO || EDAD_TERMICA_LAMBDA > 0 ? await cargarClimaSemanal(semanaIds, scopeFincaIds).catch(() => new Map()) : new Map();

  const embolse = (fincaId, idx) =>
    idx < 0 || idx >= semanas.length ? 0 : embolseMap.get(`${fincaId}-${semanas[idx].id}`) || 0;
  const cosechado = (fincaId, idx) =>
    idx < 0 || idx >= semanas.length ? 0 : cosechadoMap.get(`${fincaId}-${semanas[idx].id}`) || 0;
  const cajas = (fincaId, idx) =>
    idx < 0 || idx >= semanas.length ? 0 : cajasMap.get(`${fincaId}-${semanas[idx].id}`) || 0;
  // Suman sobre una lista de fincas — con una sola finca en la lista se
  // comportan igual que embolse/cosechado/cajas de arriba, así el mismo
  // código sirve tanto para un "grupo" de una finca como para el global.
  const embolseGrupo = (idList, idx) => idList.reduce((acc, fid) => acc + embolse(fid, idx), 0);
  const cosechadoGrupo = (idList, idx) => idList.reduce((acc, fid) => acc + cosechado(fid, idx), 0);
  const cajasGrupo = (idList, idx) => idList.reduce((acc, fid) => acc + cajas(fid, idx), 0);
  // Cosechado y cajas de una semana SOLO de las fincas que tienen ambos datos (igual que el ratio del dashboard): una finca con cajas pero
  // sin racimos registrados (ej. externas) inflaría el ratio al sumar su numerador sin su denominador.
  const cosechadoYCajasCruzados = (idList, idx) => {
    let r = 0;
    let c = 0;
    for (const fid of idList) {
      const rf = cosechado(fid, idx);
      const cf = cajas(fid, idx);
      if (rf > 0 && cf > 0) {
        r += rf;
        c += cf;
      }
    }
    return { r, c };
  };

  const esCerrada = (embolseIdx) => {
    const harvestIdxMax = embolseIdx + EDAD_MAX - 1;
    if (harvestIdxMax >= semanas.length) return false;
    return semanas[harvestIdxMax].fechaInicio <= hoy.fechaInicio;
  };
  const esReal = (idx) => semanas[idx].fechaInicio <= hoy.fechaInicio;
  // "Reciente" = dentro de las últimas RECIENTE_LOOKBACK semanas antes de la
  // semana de inicio (la ventana que se usaba antes de agregar estacional).
  const esReciente = (idx) => startIdx - idx >= 0 && startIdx - idx <= RECIENTE_LOOKBACK;
  // "Estacional" = misma semana del calendario (±1) que la semana de
  // inicio, pero de un año ANTERIOR — para comparar contra cómo se comportó
  // esa misma época en años pasados, no solo la tendencia de las últimas
  // semanas.
  const distanciaCircular = (a, b, mod = 53) => {
    const d = Math.abs(a - b) % mod;
    return Math.min(d, mod - d);
  };
  const numeroSemanaObjetivo = semanaInicio.numeroSemana;
  const esEstacional = (idx) =>
    semanas[idx].anio !== semanaInicio.anio &&
    semanas[idx].anio >= semanaInicio.anio - ANIOS_TASA_ESTACIONAL - 1 &&
    distanciaCircular(semanas[idx].numeroSemana, numeroSemanaObjetivo) <= TOLERANCIA_SEMANA_ESTACIONAL;

  // Todas las fincas presentes en los mapas (alcance completo del usuario),
  // usadas para calcular la tasa "global" de respaldo.
  const fincaIdsConDatos = new Set();
  for (const key of embolseMap.keys()) fincaIdsConDatos.add(Number(key.split('-')[0]));
  for (const key of cosechadoMap.keys()) fincaIdsConDatos.add(Number(key.split('-')[0]));

  // Índice de la semana actual (última semana real de la ventana).
  let hoyIdx = -1;
  for (let i = 0; i < semanas.length; i++) if (esReal(i)) hoyIdx = i;

  // Hectáreas PRODUCTIVAS por finca y semana (área vigente de lote_area_produccion con arrastre; nunca Lote.area). Las semanas
  // futuras arrastran la última área vigente.
  const haMap = await hectareasPorFincaYSemana([...fincaIdsConDatos], semanas);
  const haDe = (fincaId, idx) => (idx < 0 || idx >= semanas.length ? 0 : haMap.get(fincaId)?.get(semanas[idx].id) || 0);

  // Saldos reales por lote y cinta de las cintas que aún pueden cortar edades 8 a 12, sumados por finca (un lote con saldo
  // negativo por error de captura cuenta 0).
  const saldoPorFincaCohorte = new Map();
  if (enVivo && hoyIdx >= 0) {
    const idsCohortes = [];
    for (let i = Math.max(0, hoyIdx - EDAD_MAX + 1); i <= hoyIdx; i++) idsCohortes.push(semanas[i].id);
    const filasSaldo = await racimoMovimientoRepository.getSaldosPorLoteYCohorte({ fincaIds: scopeFincaIds, semanaEmbolseIds: idsCohortes });
    for (const f of filasSaldo) {
      const k = `${f.fincaId}-${f.semanaEmbolseId}`;
      saldoPorFincaCohorte.set(k, (saldoPorFincaCohorte.get(k) || 0) + Math.max(0, f.saldo));
    }
  }
  const saldoFinca = (fincaId, idx) => saldoPorFincaCohorte.get(`${fincaId}-${semanas[idx].id}`) ?? null;

  // Embolse por hectárea esperado de una semana: comportamiento de años pasados ajustado al nivel de este año (ver
  // embolsePorHectarea.js). Una finca sin historial propio usa el de todas las fincas.
  const estimadoresEmbolsePorHa = new Map();
  function estimadorEmbolsePorHa(clave, idList) {
    if (estimadoresEmbolsePorHa.has(clave)) return estimadoresEmbolsePorHa.get(clave);
    const puntos = [];
    for (let idx = 0; idx < semanas.length; idx++) {
      // Las 2 últimas semanas reales se excluyen: el embolse se carga con rezago y aún están incompletas.
      if (!esReal(idx) || idx > hoyIdx - 2) continue;
      let e = 0;
      let ha = 0;
      for (const fid of idList) {
        e += embolse(fid, idx);
        ha += haDe(fid, idx);
      }
      if (e > 0 && ha > 0) puntos.push({ idx, numero: semanas[idx].numeroSemana, anio: semanas[idx].anio, v: e / ha });
    }
    const estimador = puntos.length > 0 ? crearEstimadorEmbolsePorHa({ puntos, anioReferencia: hoy.anio, semanasAjuste: SEMANAS_RATIO, minSemanas: MIN_SEMANAS_RATIO_FINCA }) : null;
    estimadoresEmbolsePorHa.set(clave, estimador);
    return estimador;
  }
  const estimadorGlobalEmbolsePorHa = () => estimadorEmbolsePorHa('global', [...fincaIdsConDatos]);

  // Cada movimiento de corte/recuse ya trae su propia semana de embolse de
  // origen (`semanaEmbolseId`) — así que la edad real de cada cohorte se
  // calcula exacta (semanaRegistro − semanaEmbolse), en vez de repartir el
  // total cortado de una semana entre las 6 edades candidatas (eso
  // sobre-contaba: un mismo racimo cortado se sumaba una vez por cada
  // cohorte de embolse "candidata" que pudiera haberlo originado).
  const idxById = new Map(semanas.map((s, i) => [s.id, i]));
  const edadSet = new Set(EDADES);
  const cohortePorFinca = new Map(); // fincaId -> [{embolseIdx, edad, total}]
  for (const row of cohorteCosechadoRows) {
    const embolseIdx = idxById.get(row.semanaEmbolseId);
    const registroIdx = idxById.get(row.semanaRegistroId);
    if (embolseIdx === undefined || registroIdx === undefined) continue;
    const edad = registroIdx - embolseIdx + 1;
    if (!edadSet.has(edad)) continue;
    if (!cohortePorFinca.has(row.fincaId)) cohortePorFinca.set(row.fincaId, []);
    cohortePorFinca.get(row.fincaId).push({ embolseIdx, edad, total: row.total });
  }

  // Diagnóstico (NO exclusión): cohortes puntuales donde lo cosechado
  // registrado supera lo embolsado registrado para esa semana de embolse
  // exacta. Se probó excluir estas cohortes del cálculo (numerador Y
  // denominador) y el backtest (scripts/backtest-pronostico.mjs) demostró
  // que empeora la precisión real (MAPE +2 a +6 puntos, sesgo casi el doble
  // de negativo) — investigando la causa, el agregado ANUAL de estas mismas
  // fincas (ej. María Margarita/Marbella) está sano (ratio 0.93-0.98,
  // siempre <1), y el problema aparece solo en 2-3 semanas puntuales por
  // año. Eso es la firma de un error de captura de "semana de embolse"
  // (un movimiento mal atribuido a la semana vecina), no de dato faltante —
  // se compensa solo al agregar suficientes cohortes, y excluirlo bota señal
  // real de una semana sin botar el déficit correspondiente en otra. Se deja
  // solo como diagnóstico visible en meta; el mecanismo real de corrección
  // es el clamp agregado de `tasasPorFinca` de abajo, que sí mejora el MAPE.
  const cosechadoPorCohorte = new Map(); // `${fincaId}-${embolseIdx}` -> total (todas las edades)
  for (const [fincaId, entries] of cohortePorFinca) {
    for (const { embolseIdx, total } of entries) {
      const key = `${fincaId}-${embolseIdx}`;
      cosechadoPorCohorte.set(key, (cosechadoPorCohorte.get(key) || 0) + total);
    }
  }
  const cohortesAnomalas = new Set();
  const fincasConCohortesAnomalas = new Set();
  for (const [key, totalCosechado] of cosechadoPorCohorte) {
    const [fincaId, embolseIdx] = key.split('-').map(Number);
    if (!esCerrada(embolseIdx)) continue;
    if (totalCosechado > embolse(fincaId, embolseIdx)) {
      cohortesAnomalas.add(key);
      fincasConCohortesAnomalas.add(fincaId);
    }
  }

  // Cuenta cuántas veces se activó el clamp de `tasasPorFinca` — se expone
  // en meta para diagnóstico.
  let clampsAplicados = 0;

  // rawRate[edad] = proporción histórica de un embolse que termina
  // cosechada a esa edad, agregada sobre cohortes ya cerradas de las fincas
  // en `fincaIdList` que además cumplen `filtro` (reciente o estacional).
  function tasasPorFinca(fincaIdList, filtro) {
    let denomEmbolse = 0;
    let cohortesCerradas = 0;
    for (let embolseIdx = 0; embolseIdx < semanas.length; embolseIdx++) {
      if (!esCerrada(embolseIdx)) continue;
      if (filtro && !filtro(embolseIdx)) continue;
      let eTotal = 0;
      for (const fincaId of fincaIdList) eTotal += embolse(fincaId, embolseIdx);
      if (eTotal <= 0) continue;
      cohortesCerradas++;
      denomEmbolse += eTotal;
    }
    const numCosechado = Object.fromEntries(EDADES.map((e) => [e, 0]));
    for (const fincaId of fincaIdList) {
      for (const { embolseIdx, edad, total } of cohortePorFinca.get(fincaId) || []) {
        if (!esCerrada(embolseIdx)) continue;
        if (filtro && !filtro(embolseIdx)) continue;
        numCosechado[edad] += total;
      }
    }
    const rawRate = {};
    for (const edad of EDADES) rawRate[edad] = denomEmbolse > 0 ? numCosechado[edad] / denomEmbolse : 0;
    // Mecanismo real de corrección (ver nota extensa arriba de por qué NO se
    // excluyen cohortes puntuales): cosechar más de lo que se embolsó es
    // matemáticamente imposible en el AGREGADO (sumaRate > 1) — un
    // aprovechamiento real de 98-100% es plausible y no debe recortarse; solo
    // se corrige cuando el agregado completo de todas las edades lo viola.
    const pctNoCosechado = denomEmbolse > 0 ? aplicarClampSeguridad(rawRate) : null;
    return { rawRate, pctNoCosechado, cohortesCerradas, numCosechado, denomEmbolse };
  }

  // Aplica el clamp de seguridad (ver nota junto a TOPE_SUMA_RATE en
  // tasasPorFinca) a una curva de tasas ya armada, sea cual sea su origen.
  function aplicarClampSeguridad(rawRate) {
    let sumaRate = EDADES.reduce((acc, e) => acc + rawRate[e], 0);
    const TOPE_SUMA_RATE = 0.999;
    if (sumaRate > TOPE_SUMA_RATE) {
      const factor = TOPE_SUMA_RATE / sumaRate;
      for (const edad of EDADES) rawRate[edad] *= factor;
      sumaRate = TOPE_SUMA_RATE;
      clampsAplicados++;
    }
    return Math.max(0, Math.min(1, 1 - sumaRate));
  }

  // Combina la tasa reciente (últimas semanas) con la estacional (misma
  // semana del calendario en años anteriores) — promedio simple cuando hay
  // ambas señales; si falta una, usa solo la que exista.
  //
  // NOTA — probado y descartado por falta de generalización (ver también el
  // comentario de MIN_COHORTES_FINCA más arriba): se intentó (a) sumar los
  // cohortes de reciente+estacional en un pool antes de dividir, en vez de
  // promediar las dos tasas ya calculadas, y (b) reemplazar el corte duro de
  // abajo por shrinkage empírico (Bühlmann-Straub) hacia la tasa global,
  // incluso con β fijo llevado al extremo ("casi 100% tasa global"). Ambos
  // cambios mejoraban notablemente el MAPE/Bias en la ventana de ajuste
  // (2024-07 a 2026-05), pero al validar contra 2023-06 a 2024-06 (un
  // período nunca usado durante el ajuste) el resultado se revertía o
  // quedaba mixto — sobreajuste al período de prueba, no una mejora real.
  // Revisitar solo con más historia real acumulada o una validación cruzada
  // temporal propiamente construida (varias ventanas, no 2 elegidas a mano).
  function tasasBlend(fincaIdList) {
    const reciente = tasasPorFinca(fincaIdList, esReciente);
    const estacional = tasasPorFinca(fincaIdList, esEstacional);
    const tieneReciente = reciente.cohortesCerradas > 0;
    const tieneEstacional = estacional.cohortesCerradas > 0;
    const rawRate = {};
    for (const edad of EDADES) {
      if (tieneReciente && tieneEstacional) rawRate[edad] = (reciente.rawRate[edad] + estacional.rawRate[edad]) / 2;
      else if (tieneReciente) rawRate[edad] = reciente.rawRate[edad];
      else if (tieneEstacional) rawRate[edad] = estacional.rawRate[edad];
      else rawRate[edad] = 0;
    }
    const pctNoCosechado = aplicarClampSeguridad(rawRate);
    return {
      rawRate,
      pctNoCosechado,
      cohortesCerradas: reciente.cohortesCerradas + estacional.cohortesCerradas,
      usoEstacional: tieneEstacional,
    };
  }

  // El respaldo "global" (cuando una finca no tiene historial propio
  // suficiente) usa toda la ventana traída (reciente + años estacionales),
  // sin filtrar por semana — ya es un promedio amplio de último recurso.
  const global = tasasPorFinca([...fincaIdsConDatos]);

  // --- Bootstrap: unidad de remuestreo = cohorte completo (semana de
  // embolse), nunca racimos individuales (no son observaciones
  // independientes dentro de un cohorte). Mismo filtro que tasasPorFinca,
  // solo que en vez de sumar directo devuelve la lista de cohortes para
  // poder remuestrearla con reemplazo.
  function listaCohortesRate(fincaIdList, filtro) {
    const lista = [];
    for (let embolseIdx = 0; embolseIdx < semanas.length; embolseIdx++) {
      if (!esCerrada(embolseIdx)) continue;
      if (filtro && !filtro(embolseIdx)) continue;
      let eTotal = 0;
      for (const fincaId of fincaIdList) eTotal += embolse(fincaId, embolseIdx);
      if (eTotal <= 0) continue;
      lista.push({ embolseIdx, eTotal, cosechadoPorEdad: Object.fromEntries(EDADES.map((e) => [e, 0])) });
    }
    const idxEnLista = new Map(lista.map((c, i) => [c.embolseIdx, i]));
    for (const fincaId of fincaIdList) {
      for (const { embolseIdx, edad, total } of cohortePorFinca.get(fincaId) || []) {
        if (!esCerrada(embolseIdx)) continue;
        if (filtro && !filtro(embolseIdx)) continue;
        const i = idxEnLista.get(embolseIdx);
        if (i !== undefined) lista[i].cosechadoPorEdad[edad] += total;
      }
    }
    return lista;
  }

  // Recorta una curva de tasas sin contar en `clampsAplicados` (ese contador
  // es diagnóstico del punto estimado, no de las réplicas de bootstrap).
  function clampSinContar(rawRate) {
    const suma = EDADES.reduce((acc, e) => acc + rawRate[e], 0);
    if (suma > 0.999) {
      const factor = 0.999 / suma;
      for (const edad of EDADES) rawRate[edad] *= factor;
    }
  }

  function remuestrearRate(lista, rng) {
    let denom = 0;
    const num = Object.fromEntries(EDADES.map((e) => [e, 0]));
    for (let i = 0; i < lista.length; i++) {
      const c = lista[Math.floor(rng() * lista.length)];
      denom += c.eTotal;
      for (const edad of EDADES) num[edad] += c.cosechadoPorEdad[edad];
    }
    const rate = {};
    for (const edad of EDADES) rate[edad] = denom > 0 ? num[edad] / denom : 0;
    // tasasPorFinca() recorta reciente/estacional CADA UNO por separado antes
    // de promediarlos (ver aplicarClampSeguridad dentro de tasasPorFinca) —
    // el componente de bootstrap debe recortarse igual, individualmente, o
    // su media queda sesgada muy por encima del punto estimado (confirmado
    // depurando: promediar primero y recortar después, con una réplica cuyo
    // "estacional" no clampeado individualmente puede superar sumaRate=1.4,
    // arrastra el promedio de las 200 réplicas muy por encima del punto).
    clampSinContar(rate);
    return rate;
  }

  // Umbral mínimo para remuestrear con reemplazo. Por debajo de esto, el
  // bootstrap queda SESGADO: con muestras muy chicas (ej. "estacional" con
  // ~9 semanas), una fracción notable de las réplicas resampleadas supera
  // matemáticamente el 100% por puro ruido de muestreo chico, choca contra
  // el clamp de seguridad, y ese "apilamiento contra el techo" desplaza el
  // promedio del bootstrap muy por encima del punto estimado (confirmado
  // depurando: con N=9, sesgo de ratio-por-edad ponderado de +3 a +9% por
  // edad). Por debajo del umbral, se usa el valor fijo (sin remuestrear) del
  // componente — sigue aportando su valor a la mezcla, pero no le agrega
  // varianza espuria al intervalo de confianza.
  const BOOTSTRAP_MIN_N = 10;

  function tasaFija(lista) {
    let denom = 0;
    const num = Object.fromEntries(EDADES.map((e) => [e, 0]));
    for (const c of lista) {
      denom += c.eTotal;
      for (const edad of EDADES) num[edad] += c.cosechadoPorEdad[edad];
    }
    const rate = {};
    for (const edad of EDADES) rate[edad] = denom > 0 ? num[edad] / denom : 0;
    // Mismo recorte individual que tasasPorFinca() aplica al punto estimado
    // (ver nota en remuestrearRate) — si no, este valor fijo queda más alto
    // que su propio punto estimado, sesgando la mezcla igual que arriba.
    clampSinContar(rate);
    return rate;
  }

  // Generador de una muestra de tasa por llamada: remuestrea con reemplazo
  // si hay evidencia suficiente (>=BOOTSTRAP_MIN_N), si no devuelve siempre
  // el mismo valor fijo (ver nota de BOOTSTRAP_MIN_N arriba).
  function creadorMuestraRate(lista, rng) {
    if (lista.length === 0) return () => null;
    if (lista.length < BOOTSTRAP_MIN_N) {
      const fija = tasaFija(lista);
      return () => fija;
    }
    return () => remuestrearRate(lista, rng);
  }

  // B réplicas de la tasa por edad de un grupo, con la MISMA estructura que
  // tasasBlend() (blend 50/50 reciente+estacional) — el bootstrap debe
  // reflejar la incertidumbre del estimador realmente usado, no uno distinto.
  function bootstrapTasasBlend(listaReciente, listaEstacional, rng) {
    const genRec = creadorMuestraRate(listaReciente, rng);
    const genEst = creadorMuestraRate(listaEstacional, rng);
    const replicas = [];
    for (let b = 0; b < BOOTSTRAP_B; b++) {
      const rateRec = genRec();
      const rateEst = genEst();
      const rawRate = {};
      for (const edad of EDADES) {
        if (rateRec && rateEst) rawRate[edad] = (rateRec[edad] + rateEst[edad]) / 2;
        else if (rateRec) rawRate[edad] = rateRec[edad];
        else if (rateEst) rawRate[edad] = rateEst[edad];
        else rawRate[edad] = 0;
      }
      clampSinContar(rawRate);
      replicas.push(rawRate);
    }
    return replicas;
  }

  function remuestrearPromedio(lista, rng) {
    if (lista.length === 0) return null;
    let suma = 0;
    for (let i = 0; i < lista.length; i++) suma += lista[Math.floor(rng() * lista.length)];
    return suma / lista.length;
  }

  // Mismo criterio que creadorMuestraRate, aplicado a listas de valores de
  // ratio en vez de cohortes.
  function creadorMuestraPromedio(lista, rng) {
    if (lista.length === 0) return () => null;
    if (lista.length < BOOTSTRAP_MIN_N) {
      const fija = promedio(lista);
      return () => fija;
    }
    return () => remuestrearPromedio(lista, rng);
  }

  // Ratios semanales reales y limpios, de la semana más reciente hacia atrás. Se saltan las 2 últimas semanas reales (los racimos se
  // cargan con rezago y aún están incompletas, lo que dispara el ratio) y las semanas con un ratio fuera de rango.
  function ratiosRecientes(fincaIdList, topeOverride) {
    const ratios = [];
    const tope = topeOverride ?? Math.min(startIdx - 1, hoyIdx - SEMANAS_SALTAR_RATIO);
    // Completitud: solo se aplica a las semanas más recientes (las que pueden tener carga pendiente), comparando sus racimos con la mediana
    // de las 4 semanas anteriores — así una semana completa recién cerrada sí cuenta, y una a medio cargar no.
    const incompleta = (idx) => {
      const prev = [];
      for (let j = idx - 1; j >= 0 && prev.length < 4; j--) {
        const { r } = cosechadoYCajasCruzados(fincaIdList, j);
        if (r > 0) prev.push(r);
      }
      if (prev.length < 3) return false;
      prev.sort((a, b) => a - b);
      const med = (prev[Math.floor((prev.length - 1) / 2)] + prev[Math.ceil((prev.length - 1) / 2)]) / 2;
      return cosechadoYCajasCruzados(fincaIdList, idx).r < COMPLETITUD_MIN_RATIO * med;
    };
    for (let idx = tope; idx >= 0 && ratios.length < SEMANAS_RATIO_NIVEL; idx--) {
      if (!esReal(idx)) continue;
      if (topeOverride === undefined && idx > tope - 2 && incompleta(idx)) continue;
      const { r, c } = cosechadoYCajasCruzados(fincaIdList, idx);
      if (!(r > 0 && c > 0)) continue;
      const q = c / r;
      if (q >= RATIO_MIN && q <= RATIO_MAX) ratios.push(q);
    }
    return ratios;
  }

  // Promedio con peso exponencial de una lista ordenada de lo más reciente a lo más antiguo.
  function promedioExponencial(lista) {
    if (lista.length === 0) return null;
    let num = 0;
    let den = 0;
    lista.forEach((v, k) => {
      const w = ALFA_RATIO * (1 - ALFA_RATIO) ** k;
      num += w * v;
      den += w;
    });
    return num / den;
  }

  function promedio(lista) {
    return lista.length > 0 ? lista.reduce((a, b) => a + b, 0) / lista.length : null;
  }

  // Ratio de respaldo global: el nivel reciente (mismas semanas limpias) de todas las fincas.
  const listaRatiosGlobal = ratiosRecientes([...fincaIdsConDatos]);
  const ratioGlobalNivel = promedioExponencial(listaRatiosGlobal) ?? 0;

  // Clima: vista de lo observado hasta hoy (+ climatología del resto), ajuste relativo del ratio por semana y ajuste térmico de la curva de corte.
  const vistaClima = crearVistaClima({ semanas, clima: climaSemanal });
  const idsGlobales = [...fincaIdsConDatos];
  const ratioGlobalEn = (idx) => {
    if (idx < 0 || idx >= semanas.length || !esReal(idx)) return null;
    const { r, c } = cosechadoYCajasCruzados(idsGlobales, idx);
    const q = r > 0 && c > 0 ? c / r : null;
    return q !== null && q >= RATIO_MIN && q <= RATIO_MAX ? q : null;
  };
  const ajusteRatioClima = RATIO_CLIMA_ACTIVO
    ? ajustarRatioClima({
        vista: vistaClima,
        hoyIdx,
        ratioGlobalEn,
        nivelEn: (origen) => promedioExponencial(ratiosRecientes(idsGlobales, origen - 1)),
      })
    : null;
  const pesosTermicos = crearAjusteTermico({ semanas, clima: climaSemanal, vista: vistaClima, hoyIdx, edades: EDADES, lambda: EDAD_TERMICA_LAMBDA });

  // --- Proyección de embolse futuro -----------------------------------------
  // racimosProyectados se calcula multiplicando embolse(semana E) × tasa por
  // edad — pero embolse() solo tiene datos para semanas YA embolsadas. Para
  // una semana de cosecha más allá de ~EDAD_MAX-1 semanas desde hoy, TODAS
  // las semanas de embolse que la alimentan (E = cosecha - edad + 1, edad
  // 8-12) son futuras y no tienen dato real — sin esto, racimosProyectados
  // (y por lo tanto cajas) cae a 0 en vez de seguir proyectando. Se resuelve
  // con el mismo enfoque reciente+estacional ya usado para el Ratio: un
  // nivel semanal de embolse (promedio de semanas recientes combinado con la
  // misma temporada de años anteriores) que rellena únicamente las semanas
  // de embolse que todavía no ocurrieron — el embolse ya registrado nunca se
  // reemplaza por la proyección.
  //
  // Efecto colateral importante al agregar esto: expuso una fuga de futuro
  // real que existía desde v1 y que el guard anti-fuga del backtest
  // (verificarSinFuga) NUNCA detectó, porque solo audita la fila de salida
  // (semanaUuid/real), no los datos INTERNOS usados para construirla. Antes,
  // embolseGrupo(idx) para una semana de embolse "futura" respecto a asOfDate
  // devolvía el dato real igual — porque en la base de datos ESE embolse ya
  // había ocurrido (estamos corriendo el backtest hoy, con toda la historia
  // disponible) aunque fuera posterior al asOfDate simulado. En vivo esto era
  // invisible (asOfDate=hoy real, el futuro genuinamente no existe todavía),
  // pero en cada backtest inflaba artificialmente la precisión a horizontes
  // largos (12 semanas: MAPE 25.9%→47.1% real, Bias -6.3%→+17.7% real, tras
  // corregir — los números reportados en el plan para pasos 3-5 a horizontes
  // ≥~9 semanas se midieron bajo esta fuga y son optimistas para ese tramo;
  // las comparaciones RELATIVAS entre variantes siguen siendo válidas porque
  // la fuga afectaba a todas las variantes por igual, pero el nivel absoluto
  // de precisión a 12 semanas es peor de lo documentado). La tabla de
  // cuantiles de error (pronostico.errorQuantiles.json) se regeneró después
  // de este fix — el IC ya refleja la incertidumbre real.
  //
  // ACTUALIZACIÓN: el nivel de embolse futuro ya no es este promedio absoluto; ahora es hectáreas productivas × embolse por
  // hectárea esperado (años pasados ajustados a este año) — ver embolseEstimadoFinca y embolsePorHectarea.js. Las cintas ya
  // embolsadas usan su saldo real por lote en la consulta en vivo.

  // --- Holt-Winters (paso 5, experimental — ver HW_EXPERIMENTO_ACTIVO) ------
  // Semana 53 (años bisiestos de calendario) se pliega sobre el bucket 52 —
  // Holt-Winters necesita una fase fija de 1..52, no una 53ava fase que solo
  // existe algunos años.
  function faseSemana(numeroSemana) {
    return numeroSemana >= HW_M ? HW_M : numeroSemana;
  }

  function promedioNoNulo(valores) {
    const validos = valores.filter((v) => v != null);
    return validos.length > 0 ? validos.reduce((a, b) => a + b, 0) / validos.length : null;
  }

  // Serie semanal completa (con huecos) del ratio real, en orden cronológico
  // — a diferencia de ratiosRecientes/ratiosEstacionales (que solo toman
  // subconjuntos de semanas), Holt-Winters necesita la serie continua para
  // separar nivel, tendencia y estacionalidad.
  function construirSerieRatioSemanal(fincaIdList) {
    const serie = [];
    for (let idx = 0; idx < semanas.length; idx++) {
      if (!esReal(idx)) continue;
      const { r, c } = cosechadoYCajasCruzados(fincaIdList, idx);
      serie.push({ fase: faseSemana(semanas[idx].numeroSemana), valor: r > 0 && c > 0 ? c / r : null });
    }
    // Recorta los huecos iniciales (semanas de calendario ya creadas antes de
    // que existiera seguimiento operativo real, o antes de que una finca
    // específica empezara a operar) — sin esto, la inicialización clásica de
    // Holt-Winters (primeros 2 ciclos = primeras 104 semanas de la serie)
    // caía siempre dentro de esa "zona muerta" para cualquier finca/GLOBAL
    // con historial de calendario más largo que su historial operativo real
    // (confirmado: para GLOBAL, el calendario existe desde 2021-01 pero el
    // primer dato operativo real es de 2023-01 — sin este recorte, mediaCiclo1
    // siempre era null y Holt-Winters nunca llegaba a activarse).
    const primerValido = serie.findIndex((p) => p.valor != null);
    return primerValido === -1 ? [] : serie.slice(primerValido);
  }

  // Ajusta un Holt-Winters aditivo (nivel+tendencia+estacionalidad) con
  // parámetros α/β/γ fijos, sobre una serie con huecos. Inicialización
  // clásica con los 2 primeros ciclos completos (L_m=media ciclo1,
  // T_m=(media ciclo2-media ciclo1)/m, S_i=promedio de cada ciclo
  // detrendado), luego recursión desde la semana m+1 hasta el final —
  // reprocesa el ciclo 2 vía la recursión (práctica estándar de
  // inicialización clásica, no un error). Semanas sin dato "coastean": el
  // nivel avanza por la tendencia (para no desalinear la fase de las
  // semanas siguientes) pero NI el nivel real ni la tendencia ni la
  // estacionalidad se actualizan con una observación que no existe.
  function ajustarHoltWinters(serie, alpha, beta, gamma) {
    const m = HW_M;
    const ciclo1 = serie.slice(0, m).map((p) => p.valor);
    const ciclo2 = serie.slice(m, 2 * m).map((p) => p.valor);
    const mediaCiclo1 = promedioNoNulo(ciclo1);
    const mediaCiclo2 = promedioNoNulo(ciclo2);
    if (mediaCiclo1 == null || mediaCiclo2 == null) return null;

    let L = mediaCiclo1;
    let T = (mediaCiclo2 - mediaCiclo1) / m;
    const S = new Array(m + 1).fill(0); // índice 1..m (0 sin uso)
    for (let i = 0; i < m; i++) {
      const d1 = ciclo1[i] != null ? ciclo1[i] - mediaCiclo1 : null;
      const d2 = ciclo2[i] != null ? ciclo2[i] - mediaCiclo2 : null;
      S[i + 1] = promedioNoNulo([d1, d2]) ?? 0;
    }
    const sesgoS = S.reduce((a, b) => a + b, 0) / m;
    for (let i = 1; i <= m; i++) S[i] -= sesgoS;

    let sse = 0;
    let sseN = 0;
    for (let t = m; t < serie.length; t++) {
      const { fase, valor: y } = serie[t];
      const pred = L + T + S[fase];
      if (y != null) {
        sse += (y - pred) ** 2;
        sseN++;
        const Lprev = L;
        L = alpha * (y - S[fase]) + (1 - alpha) * (L + T);
        T = beta * (L - Lprev) + (1 - beta) * T;
        S[fase] = gamma * (y - L) + (1 - gamma) * S[fase];
      } else {
        L = L + T;
      }
    }
    return { L, T, S, mape: sseN > 0 ? sse / sseN : Infinity };
  }

  // Grid search (5×5×5=125 combinaciones) de α/β/γ, minimizando el SSE de
  // predicción de un paso adelante sobre las semanas reales disponibles
  // (después de la inicialización) — barato: 125 × ~190 semanas es
  // negligible por request.
  function ajustarHoltWintersOptimo(serie) {
    if (serie.length < HW_MIN_SEMANAS) return null;
    let mejor = null;
    for (const alpha of HW_GRID) {
      for (const beta of HW_GRID) {
        for (const gamma of HW_GRID) {
          const modelo = ajustarHoltWinters(serie, alpha, beta, gamma);
          if (modelo && (!mejor || modelo.mape < mejor.mape)) {
            mejor = { ...modelo, alpha, beta, gamma };
          }
        }
      }
    }
    return mejor;
  }

  // Proyección h semanas adelante del último estado ajustado. Recorte de
  // sanidad: un ratio (cajas por racimo) fuera de [0, 2] es imposible en la
  // práctica — sin este tope, una extrapolación de tendencia a 53 semanas
  // (el máximo permitido por el validator) podría alejarse sin límite.
  function proyectarHoltWinters(modelo, hSemanas, faseObjetivo) {
    const valor = modelo.L + hSemanas * modelo.T + modelo.S[faseObjetivo];
    return Math.max(0, Math.min(2, valor));
  }

  // B réplicas de la tasa y del ratio "de respaldo" (toda la ventana, sin
  // filtrar por semana) — se calculan UNA vez por request y se reutilizan
  // para cualquier grupo que caiga en el respaldo global, en vez de
  // recalcularlas por grupo.
  const rng = crearRng(20260101);
  const listaCohortesGlobal = listaCohortesRate([...fincaIdsConDatos], null);
  const genRateGlobal = creadorMuestraRate(listaCohortesGlobal, rng);
  const globalRateReplicas = [];
  for (let b = 0; b < BOOTSTRAP_B; b++) {
    const rate = genRateGlobal() || Object.fromEntries(EDADES.map((e) => [e, 0]));
    clampSinContar(rate);
    globalRateReplicas.push(rate);
  }
  const genRatioGlobal = creadorMuestraPromedio(listaRatiosGlobal, rng);
  const globalRatioReplicas = [];
  for (let b = 0; b < BOOTSTRAP_B; b++) {
    globalRatioReplicas.push(genRatioGlobal() ?? 0);
  }

  // IC 90% "real" (predictivo) a partir de la distribución empírica de
  // errores h-semanas-adelante observados en el backtest — NO del bootstrap.
  // El bootstrap (bootstrapTasasBlend/percentilesCi más abajo) mide solo
  // cuánto cambiaría la tasa/ratio estimados con otra muestra de cohortes —
  // eso es incertidumbre del ESTIMADOR, no el error real de pronóstico, que
  // además incluye el sesgo estructural del modelo (~-8%, ver nota de
  // MIN_COHORTES_FINCA) y la variabilidad semana-a-semana genuina. Medido
  // con backtest, el bootstrap solo cubría ~6-10% de los casos reales contra
  // un objetivo de 90%; el error empírico, validado en holdout, cubre 94-100%
  // (ver scripts/generar-cuantiles-error.mjs). Se conserva el bootstrap como
  // diagnóstico interno (cajasCiLowEstimador/cajasCiHighEstimador) porque
  // responde una pregunta distinta y legítima ("¿cuán estable es la tasa
  // estimada con los datos que tengo?"), no porque compita con este IC.
  function ciEmpirica(cajasPunto, horizonte) {
    if (!cuantilesError || cajasPunto <= 0) return null;
    const hMax = cuantilesError.horizonteMax;
    let q = cuantilesError.cuantiles[String(Math.min(horizonte, hMax))];
    if (!q) return null;
    if (horizonte > hMax) {
      // Sin validación de backtest más allá de hMax semanas (rango máximo con
      // datos históricos suficientes) — se extrapola ensanchando el intervalo
      // con sqrt(horizonte/hMax), la tasa de crecimiento típica de un error
      // acumulado tipo random-walk. Documentado como extrapolación, no medido.
      const factor = Math.sqrt(horizonte / hMax);
      q = { lo: q.lo * factor, hi: q.hi * factor };
    }
    return {
      low: Math.round(cajasPunto * (1 + q.lo) * 100) / 100,
      high: Math.round(cajasPunto * (1 + q.hi) * 100) / 100,
    };
  }

  // Percentiles empíricos de una lista de réplicas ya ordenada asc — IC 90%
  // (percentiles 5 y 95; índices 10 y 190 para B=200) del ESTIMADOR
  // (bootstrap), no del pronóstico — ver nota de ciEmpirica arriba.
  function percentilesCi(replicasOrdenadas) {
    const n = replicasOrdenadas.length;
    const low = replicasOrdenadas[Math.floor(0.05 * (n - 1))];
    const high = replicasOrdenadas[Math.ceil(0.95 * (n - 1))];
    return { low, high };
  }

  // Sin fincas explícitas en el filtro ("Todas"), el pronóstico es UN solo
  // grupo global (suma de todas las fincas permitidas) en vez de una fila
  // por finca por semana — 21 fincas en paralelo no es "el global", es 21
  // pronósticos individuales. Con una o más fincas elegidas explícitamente,
  // cada una sigue siendo su propio grupo (para poder comparlas).
  const esGlobal = !query.fincaUuids || !String(query.fincaUuids).trim();
  const grupos = esGlobal
    ? [{ uuid: null, codigo: 'GLOBAL', nombre: 'Todas las fincas', idList: fincas.map((f) => f.id) }]
    : fincas.map((f) => ({ uuid: f.uuid, codigo: f.codigo, nombre: f.nombre, idList: [f.id] }));

  const ETIQUETA_ORIGEN = { saldo: 'saldo real por lote', embolse: 'embolse real', estimado: 'embolse estimado (hectáreas × embolse por ha de años pasados ajustado a este año)', mixto: 'saldo/embolse real y estimado' };
  function detalleOrigen(aportes) {
    const origenes = new Set(aportes.map((a) => a.origen).filter(Boolean));
    if (origenes.size === 0) return '';
    return ` · racimos desde ${[...origenes].map((o) => ETIQUETA_ORIGEN[o]).join(' + ')}`;
  }

  function comparacionReal(idList, idx) {
    const { r, c } = cosechadoYCajasCruzados(idList, idx);
    const racimosReales = cosechadoGrupo(idList, idx);
    return {
      racimosReales: racimosReales > 0 ? racimosReales : null,
      cajasReales: r > 0 && c > 0 ? Math.round(c * 100) / 100 : null,
      ratioReal: r > 0 && c > 0 ? Math.round((c / r) * 10000) / 10000 : null,
    };
  }

  // Mismas semanas de años anteriores (gráficas de la proyección semanal): por grupo de fincas y semana, lo real de 1 a 3 años atrás. Sale de
  // los datos ya cargados (la ventana trae ~10 años de historia), sin consultas nuevas.
  const idxAnioSemana = new Map(semanas.map((sm, i) => [`${sm.anio}-${sm.numeroSemana}`, i]));
  const edadesRegistro = new Map(); // `${fincaId}|${registroIdx}` -> { 8..12: racimos cosechados de esa edad }
  const cosechadoCinta = new Map(); // `${fincaId}|${embolseIdx}` -> racimos cosechados (procesado + recuse) de esa cinta, edades 8-12
  for (const [fid, lista] of cohortePorFinca) {
    for (const c of lista) {
      const kc = `${fid}|${c.embolseIdx}`;
      cosechadoCinta.set(kc, (cosechadoCinta.get(kc) || 0) + Number(c.total || 0));
      const k = `${fid}|${c.embolseIdx + c.edad - 1}`;
      const e = edadesRegistro.get(k) || {};
      e[c.edad] = (e[c.edad] || 0) + Number(c.total || 0);
      edadesRegistro.set(k, e);
    }
  }
  const haGrupo = (idList, idx) => Math.round(idList.reduce((a, fid) => a + haDe(fid, idx), 0) * 100) / 100;
  // Datos reales de un grupo en la semana i (null si no hubo cosecha ni cajas).
  function datosSemana(idList, i) {
    const racimos = cosechadoGrupo(idList, i);
    const cajasT = cajasGrupo(idList, i);
    if (!(racimos > 0) && !(cajasT > 0)) return null;
    const { r, c } = cosechadoYCajasCruzados(idList, i);
    const edades = {};
    for (const edad of EDADES) edades[edad] = idList.reduce((a, fid) => a + (edadesRegistro.get(`${fid}|${i}`)?.[edad] || 0), 0);
    // Aprovechamiento de la cinta embolsada en la semana i: (procesado + recuse) ÷ embolsado. Solo con la cinta cerrada (ya pasó la edad
    // máxima de cosecha); antes estaría a medias.
    const embolsado = embolseGrupo(idList, i);
    const cosechadoDeCinta = idList.reduce((a, fid) => a + (cosechadoCinta.get(`${fid}|${i}`) || 0), 0);
    return {
      hectareas: haGrupo(idList, i),
      racimos,
      cajas: Math.round(cajasT * 100) / 100,
      ratio: r > 0 && c > 0 ? Math.round((c / r) * 10000) / 10000 : null,
      aprovechamiento: esCerrada(i) && embolsado > 0 ? Math.round((cosechadoDeCinta / embolsado) * 10000) / 10000 : null,
      edades,
    };
  }
  function anterioresDe(idList, semana) {
    const salida = [];
    for (let k = 1; k <= 3; k++) {
      const i = idxAnioSemana.get(`${semana.anio - k}-${semana.numeroSemana}`);
      if (i === undefined) continue;
      const d = datosSemana(idList, i);
      if (d) salida.push({ anio: semana.anio - k, ...d });
    }
    return salida;
  }
  // Año completo (semanas 1-53) del año de la semana inicial y de los 3 anteriores, solo con datos reales: para las gráficas de la proyección
  // semanal, que muestran todas las semanas del año y no solo las consultadas.
  function serieAnualDe(idList) {
    const anioBase = semanaInicio.anio;
    const anios = {};
    for (let k = 0; k <= 3; k++) {
      const y = anioBase - k;
      const lista = [];
      for (let n = 1; n <= 53; n++) {
        const i = idxAnioSemana.get(`${y}-${n}`);
        if (i === undefined || !esReal(i)) continue;
        const d = datosSemana(idList, i);
        if (d) lista.push({ n, ...d });
      }
      if (lista.length) anios[y] = lista;
    }
    return { anio: anioBase, anios };
  }

  // Cintas de las últimas 5 SEMANAS LIQUIDADAS por grupo (la finca ya terminó de registrar esa semana): cada una es la cinta que cumplió
  // 12 semanas en esa semana liquidada. Se usan para el patrón de corte y para que el aprovechamiento proyectado refleje lo reciente.
  // Con varias fincas en un grupo, se toman las últimas 5 semanas liquidadas por alguna de ellas.
  const filasPorGrupo = new Map(); // grupo -> [{ liquidadaIdx, cintaIdx }]
  const cintasIdxTodas = new Set();
  {
    const todasIds = [...new Set(grupos.flatMap((g) => g.idList))];
    const liquidaciones = await FincaSemanaLiquidacion.findAll({ where: { fincaId: { [Op.in]: todasIds } }, attributes: ['fincaId', 'semanaId'], raw: true });
    for (const g of grupos) {
      const ids = new Set(g.idList);
      const liquidadas = [...new Set(liquidaciones.filter((l) => ids.has(l.fincaId)).map((l) => idxById.get(l.semanaId)).filter((i) => i !== undefined && i <= hoyIdx))]
        .sort((a, b) => b - a)
        .slice(0, 5)
        .reverse(); // de la más antigua a la más reciente, como en Estimaciones
      const filas = liquidadas.map((li) => ({ liquidadaIdx: li, cintaIdx: li - 12 + 1 })).filter((f) => f.cintaIdx >= 0);
      filas.forEach((f) => cintasIdxTodas.add(f.cintaIdx));
      filasPorGrupo.set(g, filas);
    }
  }
  // Aprovechamiento reciente de un grupo: promedio, en sus cintas liquidadas, de (procesado + recuse) ÷ embolsado — misma medida que el
  // aprovechamiento de la proyección. null si no hay cintas liquidadas con embolse.
  const PESO_APROVECHAMIENTO_RECIENTE = 0.5;
  function aprovechamientoRecienteDe(g) {
    const vals = (filasPorGrupo.get(g) || [])
      .map(({ cintaIdx }) => {
        const emb = embolseGrupo(g.idList, cintaIdx);
        const cos = g.idList.reduce((a, fid) => a + (cosechadoCinta.get(`${fid}|${cintaIdx}`) || 0), 0);
        return emb > 0 ? cos / emb : null;
      })
      .filter((v) => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }

  // Movimientos de las cintas liquidadas (patrón de corte): se usan en la proyección de las semanas estimadas y en la tarjeta.
  const movsPatron = cintasIdxTodas.size
    ? await RacimoMovimiento.findAll({
        where: {
          fincaId: { [Op.in]: [...new Set(grupos.flatMap((g) => g.idList))] },
          semanaEmbolseId: { [Op.in]: [...cintasIdxTodas].map((i) => semanas[i].id) },
          tipo: { [Op.in]: ['EMBOLSE', 'PROCESADO', 'RECUSE'] },
        },
        attributes: ['fincaId', 'semanaEmbolseId', 'semanaRegistroId', 'tipo', [fn('SUM', col('cantidad')), 'total']],
        group: ['fincaId', 'semanaEmbolseId', 'semanaRegistroId', 'tipo'],
        raw: true,
      })
    : [];
  // Filas del patrón de corte de un grupo: por cinta liquidada, % de lo procesado cortado en cada edad y aprovechamiento.
  function filasPatronDe(g) {
    const ids = new Set(g.idList);
    return (filasPorGrupo.get(g) || []).map(({ liquidadaIdx, cintaIdx: i }) => {
      const porEdad = Object.fromEntries(EDADES.map((e) => [e, 0]));
      let procesado = 0;
      let recusado = 0;
      let embolsado = 0;
      for (const m of movsPatron) {
        if (!ids.has(m.fincaId) || m.semanaEmbolseId !== semanas[i].id) continue;
        const t = Number(m.total) || 0;
        if (m.tipo === 'EMBOLSE') embolsado += t;
        if (m.tipo === 'RECUSE') recusado += t;
        if (m.tipo !== 'PROCESADO') continue;
        procesado += t;
        const r = idxById.get(m.semanaRegistroId);
        if (r !== undefined && r - i + 1 in porEdad) porEdad[r - i + 1] += t;
      }
      return {
        cinta: { codigo: semanas[i].codigo, anio: semanas[i].anio, numeroSemana: semanas[i].numeroSemana },
        semanaLiquidada: semanas[liquidadaIdx].codigo,
        edadHoy: hoyIdx - i + 1,
        porEdad: EDADES.map((e) => ({ edad: e, porcentaje: procesado > 0 ? Math.round((porEdad[e] / procesado) * 10000) / 100 : null })),
        // (procesado + recusado) ÷ embolsado — misma medida que el panel inicial y que el aprovechamiento de la proyección.
        aprovechamiento: embolsado > 0 ? Math.round(((procesado + recusado) / embolsado) * 10000) / 10000 : null,
      };
    });
  }
  // Promedio del patrón de corte por edad (la fila «Promedio» de la tarjeta): { edad: fracción }. null sin semanas liquidadas.
  function promedioPatronDe(filas) {
    const prom = {};
    for (const e of EDADES) {
      const v = filas.map((f) => f.porEdad.find((p) => p.edad === e)?.porcentaje).filter((x) => x !== null && x !== undefined);
      prom[e] = v.length ? v.reduce((a, b) => a + b, 0) / v.length / 100 : 0;
    }
    const total = EDADES.reduce((a, e) => a + prom[e], 0);
    return total > 0 ? prom : null;
  }
  const patronPorGrupo = new Map(grupos.map((g) => [g, filasPatronDe(g)]));
  // Patrón fijado a mano (en simulación no se usa, igual que los ratios manuales): { edad: fracción } normalizado, o null.
  const patronesManuales = simulacion ? {} : await leerMapa(CLAVE_PATRON_MANUAL);
  function patronManualDe(g) {
    const m = patronesManuales[g.uuid ?? 'GLOBAL'];
    if (!m) return null;
    const total = EDADES.reduce((a, e) => a + (Number(m[e]) || 0), 0);
    return total > 0 ? Object.fromEntries(EDADES.map((e) => [e, (Number(m[e]) || 0) / total])) : null;
  }
  // Aprovechamiento fijado a mano para estimar (fracción 0-1), o null.
  function aprovechamientoManualDe(g) {
    const v = Number(patronesManuales[g.uuid ?? 'GLOBAL']?.aprovechamiento);
    return v > 0 ? v / 100 : null;
  }

  const rows = [];
  for (const grupo of grupos) {
    const { rawRate: rateGrupo, pctNoCosechado: pctGrupoHist, cohortesCerradas, usoEstacional: usoEstacionalTasa } = tasasBlend(grupo.idList);
    const usaFallbackGlobal = cohortesCerradas < MIN_COHORTES_FINCA;
    const rateHistorico = usaFallbackGlobal ? global.rawRate : rateGrupo;
    // Semanas estimadas: el % que se corta en cada edad es el PROMEDIO DEL PATRÓN DE CORTE (últimas 5 cintas liquidadas del grupo),
    // igual que en Estimaciones. Se conserva el total que la tasa histórica cosecha de la cinta (Σ tasas); solo cambia el reparto
    // entre edades. Sin semanas liquidadas se usa la tasa histórica. Las semanas reales siguen con la tasa histórica.
    const promPatron = patronManualDe(grupo) || promedioPatronDe(patronPorGrupo.get(grupo));
    const totalTasaHist = EDADES.reduce((acc, k) => acc + rateHistorico[k], 0);
    const rate = promPatron
      ? { ...rateHistorico, ...Object.fromEntries(EDADES.map((e) => [e, totalTasaHist * promPatron[e]])) }
      : rateHistorico;
    const pctNoCosechadoHistorico = usaFallbackGlobal ? global.pctNoCosechado ?? 0 : pctGrupoHist ?? global.pctNoCosechado ?? 0;

    // Ratio: nivel reciente (promedio con peso exponencial de las últimas semanas reales limpias). Con pocas semanas propias se mezcla
    // con el nivel de todas las fincas; sin ninguna, usa el de todas las fincas.
    const listaReciente = ratiosRecientes(grupo.idList);
    const nivelReciente = promedioExponencial(listaReciente);
    let ratioProyectado;
    if (listaReciente.length >= MIN_SEMANAS_RATIO_FINCA) {
      ratioProyectado = nivelReciente;
    } else if (listaReciente.length > 0) {
      const peso = listaReciente.length / MIN_SEMANAS_RATIO_FINCA;
      ratioProyectado = nivelReciente * peso + ratioGlobalNivel * (1 - peso);
    } else {
      ratioProyectado = ratioGlobalNivel;
    }
    const semanasRealesGrupo = listaReciente;

    // Embolse estimado de UNA finca en una semana sin embolse real: hectáreas productivas × embolse por hectárea esperado de esa
    // semana (años pasados ajustados a este año). Sin hectáreas productivas o sin historial, no se estima (0).
    function embolseEstimadoFinca(fid, srcIdx) {
      const ha = haDe(fid, srcIdx);
      const estimador = estimadorEmbolsePorHa(`f${fid}`, [fid]) || estimadorGlobalEmbolsePorHa();
      const porHa = estimador ? estimador.estimar(semanas[srcIdx].numeroSemana) : null;
      if (ha > 0 && porHa !== null) return ha * porHa;
      // Sin hectáreas productivas o sin historial en ninguna finca: no se inventa embolse.
      return 0;
    }
    // Patrón de corte sobre el saldo (igual que la estimación por finca, estimacionFinca.service.js): del saldo real de la cinta,
    // la parte que sale en la edad `edad` es el % que esa edad representa del total cortado (tasa[edad] ÷ Σ tasas). Las edades
    // anteriores a la próxima por cortar no aportan.
    const sumaTasas = EDADES.reduce((acc, k) => acc + rate[k], 0);
    // Tasa por edad de la cinta `srcIdx`: la base, o corrida por grados-día (más calor = madura antes).
    // Solo se corre la curva de las cintas aún no embolsadas (estimadas): en las ya embolsadas el saldo real ya refleja cómo avanza el corte.
    const tasaTermica = (srcIdx, edad) => (pesosTermicos ? pesosTermicos(srcIdx, rate)[edad] : rate[edad]);
    // El efecto térmico se aplica según qué tan lejos está la semana cosechada: a menos de 8 semanas las cintas ya están (casi) embolsadas y el
    // corte observado manda; entre 8 y 24 entra completo; hacia 30 se retira porque el clima de esas semanas es solo la climatología y la
    // estacionalidad ya viene en la tasa (backtest 2024-07 a 2026-03). Valores empíricos: revisar al crecer la historia.
    const pesoTermico = (h) => (h < 8 ? 0 : h <= 24 ? 1 : h >= 30 ? 0 : (30 - h) / 6);
    function tasaCintaEn(idx, srcIdx, edad) {
      if (esReal(srcIdx)) return rate[edad];
      const w = pesoTermico(idx - hoyIdx);
      return w === 0 ? rate[edad] : rate[edad] * (1 - w) + tasaTermica(srcIdx, edad) * w;
    }
    const tasaCinta = (srcIdx, edad) => (esReal(srcIdx) ? rate[edad] : tasaTermica(srcIdx, edad));
    function pesoSaldo(srcIdx, edad) {
      const desde = Math.max(hoyIdx - srcIdx + 2, EDADES[0]);
      if (edad < desde || sumaTasas <= 0) return 0;
      return tasaCinta(srcIdx, edad) / sumaTasas;
    }
    // Racimos que aporta la cinta de edad `edad` a la semana `idx` (sin el ajuste de % no cosechado) y de dónde salen:
    // 'saldo' (saldo real de la cinta), 'embolse' (embolse real × tasa), 'estimado' (hectáreas × embolse por ha) o 'mixto'.
    function racimosDeEdad(idx, edad) {
      const srcIdx = idx - edad + 1;
      if (srcIdx < 0 || srcIdx >= semanas.length) return { racimos: 0, origen: null };
      if (esReal(idx)) return { racimos: embolseGrupo(grupo.idList, srcIdx) * rateHistorico[edad], origen: 'real' };
      let racimos = 0;
      const origenes = new Set();
      for (const fid of grupo.idList) {
        if (esReal(srcIdx) && embolse(fid, srcIdx) > 0) {
          const saldo = saldoFinca(fid, srcIdx);
          if (saldo !== null) {
            racimos += saldo * pesoSaldo(srcIdx, edad);
            origenes.add('saldo');
          } else {
            racimos += embolse(fid, srcIdx) * tasaCinta(srcIdx, edad);
            origenes.add('embolse');
          }
        } else {
          racimos += embolseEstimadoFinca(fid, srcIdx) * tasaCintaEn(idx, srcIdx, edad);
          origenes.add('estimado');
        }
      }
      return { racimos, origen: origenes.size === 1 ? [...origenes][0] : 'mixto' };
    }
    // Embolse de la semana propia (diagnóstico del backtest): real, o estimado por hectáreas si aún no ocurre.
    function embolseSemana(idx) {
      if (idx < 0 || idx >= semanas.length) return 0;
      return esReal(idx) ? embolseGrupo(grupo.idList, idx) : grupo.idList.reduce((acc, fid) => acc + embolseEstimadoFinca(fid, idx), 0);
    }

    // Holt-Winters (experimental, ver HW_EXPERIMENTO_ACTIVO): con suficiente
    // historial real propio, reemplaza el ratio FIJO de arriba por uno que
    // varía por semana (nivel + tendencia + estacionalidad) — si no hay
    // suficiente historial o el ajuste no converge, sigue usando
    // `ratioProyectado` (el blend 50/50 de siempre) sin cambios.
    let modeloHW = null;
    if (HW_EXPERIMENTO_ACTIVO) {
      const serieHW = construirSerieRatioSemanal(grupo.idList);
      modeloHW = ajustarHoltWintersOptimo(serieHW);
    }
    // Cambio estacional esperado del ratio para la semana idx: en cada año anterior, ratio de esa semana (promediado con sus vecinas) dividido
    // por el nivel reciente que había en la semana equivalente a "hoy". Solo con nivel reciente propio suficiente y al menos un año comparable.
    const idxPorAnioSemana = new Map(semanas.map((sm, i) => [`${sm.anio}-${sm.numeroSemana}`, i]));
    const factorEstacionalCache = new Map();
    function factorEstacionalRatio(idx) {
      if (factorEstacionalCache.has(idx)) return factorEstacionalCache.get(idx);
      let factor = 1;
      if (RATIO_ESTACIONAL_ACTIVO && listaReciente.length >= MIN_SEMANAS_RATIO_FINCA) {
        const objetivo = semanas[idx];
        const hoySem = semanas[hoyIdx];
        const factores = [];
        for (let k = 1; k <= ANIOS_ESTACIONAL; k++) {
          const refIdx = idxPorAnioSemana.get(`${hoySem.anio - k}-${hoySem.numeroSemana}`);
          const tIdx = idxPorAnioSemana.get(`${objetivo.anio - k}-${objetivo.numeroSemana}`);
          if (refIdx === undefined || tIdx === undefined || tIdx <= refIdx) continue;
          const nivelRef = promedioExponencial(ratiosRecientes(grupo.idList, refIdx - SEMANAS_SALTAR_RATIO));
          if (!nivelRef) continue;
          const vecinos = [tIdx - 1, tIdx, tIdx + 1]
            .filter((j) => j >= 0 && j < semanas.length && esReal(j))
            .map((j) => {
              const { r, c } = cosechadoYCajasCruzados(grupo.idList, j);
              return r > 0 && c > 0 ? c / r : null;
            })
            .filter((v) => v !== null && v >= RATIO_MIN && v <= RATIO_MAX);
          if (vecinos.length === 0) continue;
          factores.push(promedio(vecinos) / nivelRef);
        }
        if (factores.length > 0) {
          const bruto = 1 + RATIO_ESTACIONAL_ATENUACION * (promedio(factores) - 1);
          factor = Math.min(RATIO_ESTACIONAL_MAX, Math.max(RATIO_ESTACIONAL_MIN, bruto));
        }
      }
      factorEstacionalCache.set(idx, factor);
      return factor;
    }
    // El nivel reciente manda a 1 semana (el clima no lo mejora); el ajuste entra gradualmente y pesa completo desde 4 semanas.
    const pesoClimaPorHorizonte = (h) => Math.max(0, Math.min(1, (h - 1) / 3));
    function ratioParaOffset(offset, idx) {
      if (modeloHW) return proyectarHoltWinters(modeloHW, offset, faseSemana(semanas[idx].numeroSemana));
      return ratioProyectado * factorEstacionalRatio(idx) * (1 + (ajusteRatioClima && listaReciente.length >= MIN_SEMANAS_RATIO_FINCA ? ajusteRatioClima(idx) * pesoClimaPorHorizonte(idx - hoyIdx) : 0));
    }

    // Réplicas de bootstrap para el intervalo de confianza: mismo respaldo
    // que el punto estimado (global si `usaFallbackGlobal`, propias si no) —
    // reutiliza las réplicas globales ya calculadas una vez por request en
    // vez de recalcularlas por grupo cuando corresponde.
    const rateReplicas = usaFallbackGlobal
      ? globalRateReplicas
      : bootstrapTasasBlend(listaCohortesRate(grupo.idList, esReciente), listaCohortesRate(grupo.idList, esEstacional), rng);
    const genRatioReciente = creadorMuestraPromedio(listaReciente, rng);
    const ratioReplicas = [];
    for (let b = 0; b < BOOTSTRAP_B; b++) {
      const pr = genRatioReciente();
      const pg = globalRatioReplicas[b];
      let ratioB;
      if (listaReciente.length >= MIN_SEMANAS_RATIO_FINCA) ratioB = pr;
      else if (listaReciente.length > 0) {
        const peso = listaReciente.length / MIN_SEMANAS_RATIO_FINCA;
        ratioB = pr * peso + pg * (1 - peso);
      } else {
        ratioB = pg;
      }
      ratioReplicas.push(ratioB);
    }

    // Un solo escalar reescala toda la curva de edad — así "% no cosechado"
    // puede ser un único campo editable en vez de 3 columnas.
    // Sin % manual, el aprovechamiento proyectado mezcla mitad el histórico y mitad el de las últimas 5 cintas liquidadas (patrón de corte),
    // para que la proyección reaccione a lo reciente sin saltar por una sola semana.
    const aprovechamientoHistoricoGrupo = 1 - pctNoCosechadoHistorico;
    const aprovechamientoReciente = aprovechamientoRecienteDe(grupo);
    const aprovechamientoManual = aprovechamientoManualDe(grupo);
    const aprovechamientoMezcla =
      aprovechamientoManual != null
        ? aprovechamientoManual
        : aprovechamientoReciente != null
        ? PESO_APROVECHAMIENTO_RECIENTE * aprovechamientoReciente + (1 - PESO_APROVECHAMIENTO_RECIENTE) * aprovechamientoHistoricoGrupo
        : aprovechamientoHistoricoGrupo;
    const scaleFactor =
      pctNoCosechadoOverride != null
        ? (1 - pctNoCosechadoOverride) / Math.max(0.0001, 1 - pctNoCosechadoHistorico)
        : aprovechamientoMezcla / Math.max(0.0001, aprovechamientoHistoricoGrupo);

    // Aprovechamiento = (RECUSE+PROCESADO)/EMBOLSADO — mismo concepto que ya
    // usa el dashboard de Corbana. Para semanas proyectadas es el % efectivo
    // que se está aplicando (el override si hay uno, si no el histórico);
    // para semanas reales se muestra siempre el histórico, ya que el
    // override no cambia lo que ya ocurrió.
    const aprovechamientoProyectado = pctNoCosechadoOverride != null ? 1 - pctNoCosechadoOverride : aprovechamientoMezcla;
    const aprovechamientoHistorico = 1 - pctNoCosechadoHistorico;

    for (let offset = 0; offset < semanasCalculo; offset++) {
      const idx = startIdx + offset;
      if (idx >= semanas.length) break;
      const semana = semanas[idx];
      const real = esReal(idx);

      const aportes = EDADES.map((edad) => ({ edad, ...racimosDeEdad(idx, edad) }));
      const ageBreakdown = aportes.map((a) => ({ edad: a.edad, racimos: Math.round(a.racimos * (real ? 1 : scaleFactor)), origen: a.origen }));
      const racimosProyectados = ageBreakdown.reduce((acc, a) => acc + a.racimos, 0);

      let racimosCosechados;
      let cajas20kg;
      let ratioUsado = ratioProyectado;
      let confianza;
      let cajasCiLow = null;
      let cajasCiHigh = null;
      let cajasCiLowEstimador = null;
      let cajasCiHighEstimador = null;

      if (real) {
        const { r: rReal, c: cReal } = cosechadoYCajasCruzados(grupo.idList, idx);
        if (rReal > 0 && cReal > 0) {
          racimosCosechados = rReal;
          ratioUsado = cReal / rReal;
          cajas20kg = cReal;
          confianza = 'Real';
        } else if (rReal > 0) {
          racimosCosechados = rReal;
          cajas20kg = Math.round(rReal * ratioProyectado * 100) / 100;
          confianza = 'Media';
        } else {
          racimosCosechados = racimosProyectados;
          cajas20kg = Math.round(racimosProyectados * ratioProyectado * 100) / 100;
          confianza = usaFallbackGlobal ? 'Baja' : 'Media';
        }
      } else {
        racimosCosechados = racimosProyectados;
        ratioUsado = ratioParaOffset(offset, idx);
        cajas20kg = Math.round(racimosProyectados * ratioUsado * 100) / 100;

        // Intervalo de confianza por bootstrap: embolse no se remuestrea (es
        // un dato conocido, no incierto) — solo la tasa por edad y el ratio,
        // aplicados B veces con los mismos hiperparámetros que el punto
        // estimado. Remuestreo pareado (misma réplica b para tasa y ratio)
        // para no mezclar incertidumbres de fuentes independientes.
        // Embolse equivalente por edad (racimos de la cinta ÷ tasa): con saldo real o estimado por hectáreas, la tasa remuestreada
        // sigue aplicándose igual que antes.
        const embolsePorEdad = aportes.map((a) => {
          const t = tasaCintaEn(idx, idx - a.edad + 1, a.edad);
          return t > 0 ? a.racimos / t : 0;
        });
        const cajasReplicas = new Array(BOOTSTRAP_B);
        for (let b = 0; b < BOOTSTRAP_B; b++) {
          const rateB = rateReplicas[b];
          let racimosB = 0;
          for (let ei = 0; ei < EDADES.length; ei++) racimosB += embolsePorEdad[ei] * rateB[EDADES[ei]] * scaleFactor;
          // Las réplicas del ratio giran en torno al ratio fijo: se reescalan al ratio de esta semana.
          cajasReplicas[b] = racimosB * ratioReplicas[b] * (ratioProyectado > 0 ? ratioUsado / ratioProyectado : 1);
        }
        cajasReplicas.sort((a, b) => a - b);
        const ciEstimador = percentilesCi(cajasReplicas);
        cajasCiLowEstimador = Math.round(ciEstimador.low * 100) / 100;
        cajasCiHighEstimador = Math.round(ciEstimador.high * 100) / 100;

        const ci = ciEmpirica(cajas20kg, offset);
        if (ci) {
          cajasCiLow = ci.low;
          cajasCiHigh = ci.high;
          const anchoRelativo = (cajasCiHigh - cajasCiLow) / (2 * cajas20kg);
          if (anchoRelativo < 0.3) confianza = 'Alta';
          else if (anchoRelativo < 0.6) confianza = 'Media';
          else confianza = 'Baja';
        } else {
          // Sin tabla de cuantiles cargada (ver warning al iniciar el
          // proceso): degrada al ancho del estimador antes que dejar
          // `confianza` sin definir.
          const anchoRelativo = cajas20kg > 0 ? (cajasCiHighEstimador - cajasCiLowEstimador) / (2 * cajas20kg) : 1;
          if (anchoRelativo < 0.1) confianza = 'Alta';
          else if (anchoRelativo < 0.25) confianza = 'Media';
          else confianza = 'Baja';
        }
      }

      const detalle = real
        ? 'Semana con datos reales registrados'
        : (modeloHW
            ? 'Ratio proyectado con tendencia y estacionalidad (Holt-Winters)'
            : `Ratio: nivel de las últimas ${semanasRealesGrupo.length} semana(s) real(es) limpias (más peso a las recientes)`) +
          (usaFallbackGlobal ? ` · edades ${EDADES[0]}-${EDAD_MAX} sin historial propio suficiente, usando promedio global` : '') +
          (usoEstacionalTasa && !usaFallbackGlobal ? ' · aprovechamiento combinado con la misma temporada de años anteriores' : '') +
          (!real && pctNoCosechadoOverride == null && aprovechamientoManual != null ? ` · aprovechamiento fijado a mano: ${(aprovechamientoManual * 100).toFixed(1)}%` : '') +
          (!real && pctNoCosechadoOverride == null && aprovechamientoManual == null && aprovechamientoReciente != null ? ` · aprovechamiento: mitad histórico (${(aprovechamientoHistoricoGrupo * 100).toFixed(1)}%) y mitad últimas cintas liquidadas (${(aprovechamientoReciente * 100).toFixed(1)}%)` : '') +
          (real ? '' : detalleOrigen(aportes)) +
          (cajasCiLow != null ? ` · IC 90%: ${Math.round(cajasCiLow).toLocaleString('es')}–${Math.round(cajasCiHigh).toLocaleString('es')} cajas` : '');

      const aprovechamiento = real ? aprovechamientoHistorico : aprovechamientoProyectado;

      rows.push({
        _idx: idx,
        fincaUuid: grupo.uuid,
        fincaCodigo: grupo.codigo,
        fincaNombre: grupo.nombre,
        semanaUuid: semana.uuid,
        semanaCodigo: semana.codigo,
        anio: semana.anio,
        numeroSemana: semana.numeroSemana,
        fechaInicio: String(semana.fechaInicio).slice(0, 10),
        real,
        // Diagnóstico para el backtest por etapas (herramienta oficial de
        // validación, ver scripts/backtest-pronostico.mjs): el embolse
        // (real o proyectado, ver embolseProyectado más arriba) de la
        // SEMANA PROPIA de esta fila — no el usado internamente para
        // construir racimosCosechados (que mezcla 5 semanas de embolse
        // distintas, una por edad). Permite medir la etapa 1
        // (racimos embolsados) de forma completamente independiente.
        embolseProyectado: embolseSemana(idx),
        // Hectáreas en producción de la semana (las futuras arrastran la última área vigente) y las mismas semanas de años anteriores.
        hectareas: haGrupo(grupo.idList, idx),
        anteriores: anterioresDe(grupo.idList, semana),
        racimosCosechados,
        ratio: Math.round(ratioUsado * 10000) / 10000,
        aprovechamiento: Math.round(aprovechamiento * 10000) / 10000,
        cajas20kg,
        cajasCiLow,
        cajasCiHigh,
        // Diagnóstico interno (incertidumbre del estimador, no del pronóstico
        // — ver nota en ciEmpirica): no se usa para `confianza` ni `detalle`.
        cajasCiLowEstimador,
        cajasCiHighEstimador,
        confianza,
        detalle,
        ageBreakdown,
        // Simulación: lo que realmente ocurrió en esa semana (solo fincas con cajas y racimos, como el ratio), para compararlo.
        ...(simulacion && !real ? comparacionReal(grupo.idList, idx) : {}),
      });
    }
  }

  // Serie del ratio para el gráfico: `ratioPasadas` semanas antes de hoy y `ratioFuturas` después, cada una con el ratio real (hasta hoy), el
  // proyectado (después) y el promedio histórico de la misma semana del año en años anteriores. Siempre del conjunto de fincas con datos
  // (cruzando cajas y racimos por finca, sin externas).
  // Ratios editados a mano (no en simulación): reemplazan el ratio proyectado y recalculan las cajas de esa semana. Se aplican antes de
  // armar la serie del gráfico de ratio para que la edición también se vea ahí.
  if (!simulacion) {
    const manuales = await leerRatiosManuales();
    for (const row of rows) {
      if (row.real) continue;
      const v = manuales[row.fincaUuid ?? 'GLOBAL']?.[row.semanaCodigo];
      if (v == null || !(Number(v) >= 0)) continue;
      const nuevo = Number(v);
      const factor = row.ratio > 0 ? nuevo / row.ratio : null;
      row.ratio = nuevo;
      row.cajas20kg = Math.round(row.racimosCosechados * nuevo * 100) / 100;
      if (factor != null) {
        if (row.cajasCiLow != null) row.cajasCiLow = Math.round(row.cajasCiLow * factor * 100) / 100;
        if (row.cajasCiHigh != null) row.cajasCiHigh = Math.round(row.cajasCiHigh * factor * 100) / 100;
      }
      row.ratioManual = true;
      row.detalle = `Ratio editado a mano (${nuevo}) · ${row.detalle}`;
    }
  }
  // Detalle de "Estimación Finca": lo estimado por cada finca (propias y externas) en las semanas de la tabla.
  let estimacionPorFinca = { fincas: [], semanas: [], valores: {} };
  // Cajas adicionales por semana: por defecto, la estimación de cajas de las FINCAS EXTERNAS (la última registrada para esa semana) — con
  // "Todas", la suma de todas las externas; con fincas elegidas, la de las externas que estén entre ellas. Se pueden editar a mano (la
  // edición se guarda y reemplaza la estimación; al restablecerla vuelve la estimación). Total cajas = cajas 20k + adicionales.
  {
    const manuales = simulacion ? {} : await leerMapa(CLAVE_CAJAS_ADICIONALES);
    const proyectadasManuales = simulacion ? {} : await leerMapa(CLAVE_CAJAS_PROYECTADAS);
    const permitidas = getFincaIdsPermitidas(user);
    const externas = (await Finca.findAll({ where: { estado: true, esExterna: true }, attributes: ['id'], raw: true }))
      .map((f) => f.id)
      .filter((id) => permitidas === null || permitidas.includes(id));
    const estimadoExterno = new Map(); // `${fincaId}|${semanaId}` -> cajas estimadas (última semana de registro), externas y propias
    const semanaIdsFilas = [...new Set(rows.map((r) => semanas[r._idx].id))];
    const fincasEstimacion = [...new Set([...externas, ...grupos.flatMap((g) => g.idList)])];
    if (fincasEstimacion.length && semanaIdsFilas.length) {
      const filasEst = await sequelize.query(
        `SELECT e.finca_id AS fincaId, e.semana_id AS semanaId, e.cajas_20kg AS cajas, sr.fecha_inicio AS registro, e.id AS id
           FROM estimaciones_finca e
           JOIN semanas sr ON sr.id = e.semana_registro_id
          WHERE e.deleted_at IS NULL AND e.finca_id IN (:externas) AND e.semana_id IN (:semanas)
          ORDER BY sr.fecha_inicio ASC, e.id ASC`,
        { replacements: { externas: fincasEstimacion, semanas: semanaIdsFilas }, type: QueryTypes.SELECT },
      );
      for (const f of filasEst) estimadoExterno.set(`${f.fincaId}|${f.semanaId}`, Number(f.cajas) || 0); // la última registrada queda
    }
    const externasSet = new Set(externas);
    {
      const visibles = rows.filter((r) => r._idx < startIdx + semanasCount);
      const semanasTabla = [...new Map(visibles.map((r) => [r._idx, semanas[r._idx]])).values()];
      const conDato = fincasEstimacion.filter((id) => semanasTabla.some((sm) => estimadoExterno.has(`${id}|${sm.id}`)));
      const info = conDato.length ? await Finca.findAll({ where: { id: { [Op.in]: conDato } }, attributes: ['id', 'uuid', 'codigo', 'nombre', 'esExterna'], raw: true }) : [];
      info.sort((a, b) => Number(a.esExterna) - Number(b.esExterna) || a.nombre.localeCompare(b.nombre, 'es'));
      estimacionPorFinca = {
        fincas: info.map((f) => ({ uuid: f.uuid, codigo: f.codigo, nombre: f.nombre, externa: Boolean(f.esExterna) })),
        semanas: semanasTabla.map((sm) => sm.codigo),
        valores: Object.fromEntries(
          info.map((f) => [f.uuid, Object.fromEntries(semanasTabla.filter((sm) => estimadoExterno.has(`${f.id}|${sm.id}`)).map((sm) => [sm.codigo, estimadoExterno.get(`${f.id}|${sm.id}`)]))]),
        ),
      };
    }
    for (const row of rows) {
      const grupoIds = row.fincaUuid ? (grupos.find((g) => g.uuid === row.fincaUuid)?.idList || []) : externas;
      const ids = grupoIds.filter((id) => externasSet.has(id));
      const semanaId = semanas[row._idx].id;
      const estimado = Math.round(ids.reduce((a, id) => a + (estimadoExterno.get(`${id}|${semanaId}`) || 0), 0) * 100) / 100;
      const manual = manuales[row.fincaUuid ?? 'GLOBAL']?.[row.semanaCodigo];
      const v = manual != null ? Number(manual) || 0 : estimado;
      row.cajasAdicionalesEstimado = estimado;
      // Estimación Finca: suma de lo que estimaron las fincas del grupo para esa semana (Estimaciones finca), incluidas las externas, para
      // compararla con el Total cajas (proyección + adicionales).
      const propias = [...new Set(row.fincaUuid ? grupos.find((g) => g.uuid === row.fincaUuid)?.idList || [] : [...grupos.flatMap((g) => g.idList), ...externas])];
      const hayEstimacion = propias.some((id) => estimadoExterno.has(`${id}|${semanaId}`));
      row.estimacionFinca = hayEstimacion ? Math.round(propias.reduce((a, id) => a + (estimadoExterno.get(`${id}|${semanaId}`) || 0), 0) * 100) / 100 : null;
      row.cajasAdicionalesManual = manual != null;
      row.cajasAdicionales = v;
      row.cajasTotal = Math.round((row.cajas20kg + v) * 100) / 100;
      // Proyectada: por defecto la Estimación (cajasTotal); se puede fijar a mano y restablecer.
      const proy = proyectadasManuales[row.fincaUuid ?? 'GLOBAL']?.[row.semanaCodigo];
      row.cajasProyectadaManual = proy != null;
      row.cajasProyectada = proy != null ? Number(proy) || 0 : row.cajasTotal;
    }
  }

  const ratioSerie = (() => {
    const ids = [...fincaIdsConDatos];
    const ratioEn = (idx, soloReal) => {
      if (idx < 0 || idx >= semanas.length || (soloReal && !esReal(idx))) return null;
      const { r, c } = cosechadoYCajasCruzados(ids, idx);
      const q = r > 0 && c > 0 ? c / r : null;
      return q !== null && q >= RATIO_MIN && q <= RATIO_MAX ? q : null;
    };
    const proyectadoPorIdx = new Map();
    for (const row of rows) {
      if (row.real) continue;
      if (!proyectadoPorIdx.has(row._idx)) proyectadoPorIdx.set(row._idx, []);
      proyectadoPorIdx.get(row._idx).push(row.ratio);
    }
    const desde = Math.max(0, hoyIdx - ratioPasadas);
    const hasta = Math.min(semanas.length - 1, hoyIdx + (ratioFuturas > 0 ? ratioFuturas : 12));
    const serie = [];
    let aniosConDatos = 0;
    for (let idx = desde; idx <= hasta; idx++) {
      const sm = semanas[idx];
      const hist = [];
      const porAnio = {}; // año -> ratio de esa misma semana del año (para comparar con un año en particular)
      for (let k = 1; k <= ANIOS_ESTACIONAL; k++) {
        const j = semanas.findIndex((x) => x.anio === sm.anio - k && x.numeroSemana === sm.numeroSemana);
        const v = ratioEn(j, true);
        if (v !== null) {
          hist.push(v);
          porAnio[sm.anio - k] = Math.round(v * 1000) / 1000;
        }
      }
      aniosConDatos = Math.max(aniosConDatos, hist.length);
      const actual = ratioEn(idx, true);
      const proy = proyectadoPorIdx.get(idx);
      serie.push({
        numeroSemana: sm.numeroSemana,
        anio: sm.anio,
        etiqueta: `S${String(sm.numeroSemana).padStart(2, '0')}${idx === desde || sm.numeroSemana === 1 ? `-${String(sm.anio).slice(2)}` : ''}`,
        ratioActual: actual === null ? null : Math.round(actual * 1000) / 1000,
        ratioProyectado: proy ? Math.round(promedio(proy) * 1000) / 1000 : null,
        // Simulación: ratio que realmente se dio después de la fecha simulada.
        ratioPosterior: simulacion && idx > hoyIdx ? (ratioEn(idx, false) === null ? null : Math.round(ratioEn(idx, false) * 1000) / 1000) : null,
        promedio: hist.length > 0 ? Math.round(promedio(hist) * 1000) / 1000 : null,
        porAnio,
      });
    }
    return { anio: semanas[hoyIdx].anio, aniosHistoricos: aniosConDatos, pasadas: ratioPasadas, futuras: ratioFuturas, serie };
  })();

  const seriesAnuales = Object.fromEntries(grupos.map((g) => [g.uuid ?? 'GLOBAL', serieAnualDe(g.idList)]));

  // Participación de cada finca en las cajas reales de las últimas 8 semanas: con "Todas" la proyección no se separa por finca, y el reparto
  // por producto la usa para estimar la fruta de cada finca (productos «toda la fruta de fincas»).
  const participacionFincas = [];
  if (esGlobal && hoyIdx >= 0) {
    const ids = grupos[0].idList;
    const porFinca = new Map(ids.map((fid) => [fid, 0]));
    for (let i = Math.max(0, hoyIdx - 7); i <= hoyIdx; i++) for (const fid of ids) porFinca.set(fid, porFinca.get(fid) + cajas(fid, i));
    const total = [...porFinca.values()].reduce((a, b) => a + b, 0);
    if (total > 0) {
      const info = new Map(fincas.map((f) => [f.id, f]));
      for (const [fid, c] of porFinca) if (c > 0 && info.has(fid)) participacionFincas.push({ uuid: info.get(fid).uuid, nombre: info.get(fid).nombre, participacion: Math.round((c / total) * 1000000) / 1000000 });
      participacionFincas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }
  }

  // Patrón de corte (como en Estimaciones): una fila por cada una de las últimas 5 SEMANAS LIQUIDADAS (las cintas se calcularon antes del
  // loop de grupos). Por cinta, el % de lo procesado que se cortó en cada edad y el aprovechamiento ((procesado + recusado) ÷ embolsado).
  // Comparación con el último envío por correo: Cajas Proyectadas enviadas de la misma finca (o «Todas») y semana.
  let envioAnterior = null;
  if (!simulacion) {
    envioAnterior = await ultimoEnvio().catch(() => null);
    if (envioAnterior) {
      const enviadas = new Map(envioAnterior.filas.map((f) => [`${f.fincaUuid ?? 'GLOBAL'}|${f.semanaCodigo}`, f.cajas]));
      for (const row of rows) {
        const v = enviadas.get(`${row.fincaUuid ?? 'GLOBAL'}|${row.semanaCodigo}`);
        row.cajasEnviada = v === undefined ? null : v;
      }
    }
  }

  const patronCorte = {};
  for (const g of grupos) patronCorte[g.uuid ?? 'GLOBAL'] = patronPorGrupo.get(g);

  return {
    ratioSerie,
    seriesAnuales,
    patronCorte,
    // % fijados a mano para estimar, por grupo (los que se editan en la fila «Para estimar»).
    patronManual: Object.fromEntries(grupos.map((g) => [g.uuid ?? 'GLOBAL', patronesManuales[g.uuid ?? 'GLOBAL'] || null])),
    estimacionPorFinca,
    participacionFincas,
    meta: {
      ultimoEnvio: envioAnterior
        ? {
            uuid: envioAnterior.uuid,
            nombre: envioAnterior.nombre,
            enviadoEn: envioAnterior.enviadoEn,
            enviadoPorNombre: envioAnterior.enviadoPorNombre,
            destinatarios: envioAnterior.destinatarios,
            productos: envioAnterior.productos,
          }
        : null,
      simulacion: simulacion ? { fecha: query.simularDesde, semana: semanaInicio.codigo } : null,
      fincas: fincas.map((f) => ({ uuid: f.uuid, codigo: f.codigo, nombre: f.nombre })),
      semanaInicio: {
        uuid: semanaInicio.uuid,
        codigo: semanaInicio.codigo,
        anio: semanaInicio.anio,
        numeroSemana: semanaInicio.numeroSemana,
      },
      semanas: semanasCount,
      semanasDisponibles,
      calendarioIncompleto,
      ultimaSemanaCalendario: ultimaSemanaDisponible
        ? { codigo: ultimaSemanaDisponible.codigo, anio: ultimaSemanaDisponible.anio, numeroSemana: ultimaSemanaDisponible.numeroSemana }
        : null,
      // Peso real de la «caja 20kg» (tasa de conversión): para repartir los kilos por producto.
      tasaConversion: await configuracionService.getTasaConversion(),
      pctNoCosechadoOverride,
      pctNoCosechadoHistoricoPromedio: global.pctNoCosechado,
      // Diagnóstico, no exclusión — ver nota extensa junto a `cohortesAnomalas`
      // más arriba en el archivo (el backtest demostró que excluirlas empeora
      // la precisión; se dejan visibles aquí solo para auditoría).
      cohortesAnomalasDetectadas: {
        count: cohortesAnomalas.size,
        fincaIds: [...fincasConCohortesAnomalas],
      },
      clampsAplicados,
      // bootstrap = diagnóstico del estimador (cajasCiLowEstimador/High por
      // fila); intervaloEmpirico = de dónde sale el IC real (cajasCiLow/High)
      // — ver nota extensa junto a ciEmpirica más arriba.
      bootstrap: { B: BOOTSTRAP_B },
      intervaloEmpirico: cuantilesError
        ? {
            generadoEn: cuantilesError.generadoEn,
            trainDesde: cuantilesError.trainDesde,
            trainHasta: cuantilesError.trainHasta,
            coverageHoldout: cuantilesError.coverageHoldout,
            horizonteMax: cuantilesError.horizonteMax,
          }
        : null,
    },
    rows: rows.filter((r) => r._idx < startIdx + semanasCount).map(({ _idx, ...resto }) => resto),
  };
}

// Named export solo para scripts/backtest-pronostico.mjs, que necesita pasar
// un `asOfDate` explícito para simular "hoy" en el pasado. La API en vivo
// (controller/rutas) sigue usando exclusivamente pronosticoService de abajo.
export { computeForecast };

export const pronosticoService = {
  getPronostico(query, user) {
    if (query.simularDesde) {
      // Se pronostica como si hoy fuera esa fecha; la semana inicial es la de esa fecha.
      const { semanaInicioUuid: _omitida, ...resto } = query;
      return computeForecast(resto, user, new Date(`${query.simularDesde.slice(0, 10)}T12:00:00`));
    }
    return computeForecast(query, user);
  },

  // Guarda (o quita, con ratio null) el ratio editado a mano de una finca (o de "Todas") en una semana.
  async guardarRatioManual({ fincaUuid, semanaCodigo, ratio }, actorId) {
    const manuales = await leerRatiosManuales();
    const clave = fincaUuid || 'GLOBAL';
    manuales[clave] = manuales[clave] || {};
    if (ratio == null) delete manuales[clave][semanaCodigo];
    else manuales[clave][semanaCodigo] = Math.round(Number(ratio) * 10000) / 10000;
    if (Object.keys(manuales[clave]).length === 0) delete manuales[clave];
    await configuracionRepository.upsert(CLAVE_RATIO_MANUAL, JSON.stringify(manuales), actorId);
    return { fincaUuid: fincaUuid || null, semanaCodigo, ratio: ratio == null ? null : manuales[clave]?.[semanaCodigo] ?? null };
  },

  async getDestinatariosEnvio() {
    const c = await configuracionRepository.findByClave(CLAVE_DESTINATARIOS_ENVIO);
    const lista = parsearJson(c?.valor, []);
    return Array.isArray(lista) ? lista : [];
  },

  async guardarDestinatariosEnvio(correos, actorId) {
    const lista = [...new Set((correos || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean))];
    await configuracionRepository.upsert(CLAVE_DESTINATARIOS_ENVIO, JSON.stringify(lista), actorId);
    return lista;
  },

  // Envía por correo el Excel de la proyección (mismos filtros que /exportar) y guarda las Cajas Proyectadas enviadas, para
  // comparar después lo que se ve contra este envío. La lista de destinatarios queda guardada para el próximo envío.
  async enviarPronostico(query, { destinatarios, mensaje, adjunto, nombre, productos }, user) {
    const correos = [...new Set((destinatarios || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean))];
    if (!correos.length) throw ApiError.badRequest('Agrega al menos un correo');
    const { rows, meta } = await computeForecast(query, user);
    const semana = meta?.semanaInicio?.codigo || '';
    // Con `adjunto` (Excel armado en la web, p. ej. cajas por producto) se envía ese; si no, el Excel general de la proyección.
    const buffer = adjunto?.base64 ? Buffer.from(adjunto.base64, 'base64') : await this.exportPronosticoToExcel(query, user);
    const nombreArchivo = adjunto?.nombre || `proyeccion-semanal-${semana || Date.now()}.xlsx`;
    const enviadoPorNombre = user?.nombre ? `${user.nombre} ${user.apellido || ''}`.trim() : user?.usuario || null;
    const texto = (mensaje && String(mensaje).trim()) || `Adjunto la proyección semanal de cajas${semana ? ` desde la semana ${semana}` : ''}.`;
    const fallas = [];
    for (const email of correos) {
      try {
        await mailService.sendComunicado({ email }, { asunto: `Proyección semanal${semana ? ` ${semana}` : ''}`, mensaje: texto, attachments: [{ filename: nombreArchivo, content: buffer }] });
      } catch (e) {
        fallas.push({ email, mensaje: e.message });
      }
    }
    if (fallas.length === correos.length) throw ApiError.badRequest(`No se pudo enviar el correo: ${fallas[0].mensaje}`);
    const { uuid, ahora, nombre: nombreVersion } = await guardarVersionFilas(query, rows, user, enviadoPorNombre, correos, mensaje, { nombre, productos });
    await this.guardarDestinatariosEnvio(correos, user?.id);
    return { uuid, nombre: nombreVersion, enviadoEn: ahora, enviadoPorNombre, destinatarios: correos, enviados: correos.length - fallas.length, fallas };
  },

  // Guarda la versión actual (Cajas Proyectadas por finca y semana) sin enviar correo; la tabla compara contra la última versión.
  async guardarVersion(query, { nombre, productos } = {}, user) {
    const { rows } = await computeForecast(query, user);
    const enviadoPorNombre = user?.nombre ? `${user.nombre} ${user.apellido || ''}`.trim() : user?.usuario || null;
    const r = await guardarVersionFilas(query, rows, user, enviadoPorNombre, [], null, { nombre, productos });
    return { uuid: r.uuid, nombre: r.nombre, enviadoEn: r.ahora, enviadoPorNombre, destinatarios: [] };
  },

  // Ajustes a mano de Cajas por producto (celda semana × producto), para todos: { [semanaCodigo]: { [productoUuid]: cajas } }.
  async getAbreviaturasProductos() {
    return leerMapa(CLAVE_ABREVIATURAS_PRODUCTOS);
  },

  async guardarAbreviaturaProducto({ productoUuid, abreviatura }, actorId) {
    const mapa = await leerMapa(CLAVE_ABREVIATURAS_PRODUCTOS);
    const txt = abreviatura ? String(abreviatura).trim() : '';
    if (txt) mapa[productoUuid] = txt.slice(0, 20);
    else delete mapa[productoUuid];
    await configuracionRepository.upsert(CLAVE_ABREVIATURAS_PRODUCTOS, JSON.stringify(mapa), actorId);
    return mapa;
  },

  async getAjustesProductos() {
    return leerMapa(CLAVE_AJUSTES_PRODUCTOS);
  },

  async guardarAjusteProducto({ semanaCodigo, productoUuid, cajas, cajasAntes, origen }, user) {
    const mapa = await leerMapa(CLAVE_AJUSTES_PRODUCTOS);
    mapa[semanaCodigo] = mapa[semanaCodigo] || {};
    const ajusteAnterior = mapa[semanaCodigo][productoUuid];
    const nuevo = cajas === null || cajas === undefined ? null : Math.round(Number(cajas) * 100) / 100;
    if (nuevo === null) delete mapa[semanaCodigo][productoUuid];
    else mapa[semanaCodigo][productoUuid] = nuevo;
    if (!Object.keys(mapa[semanaCodigo]).length) delete mapa[semanaCodigo];
    await configuracionRepository.upsert(CLAVE_AJUSTES_PRODUCTOS, JSON.stringify(mapa), user?.id ?? null);
    // Histórico de la celda: valor que se veía antes (lo manda la web) y el nuevo (null = se quitó el ajuste).
    const antes = cajasAntes ?? ajusteAnterior ?? null;
    const usuarioNombre = user?.nombre ? `${user.nombre} ${user.apellido || ''}`.trim() : user?.usuario || null;
    await sequelize.query(
      `INSERT INTO pronostico_productos_ajustes_historial (semana_codigo, producto_uuid, cajas_antes, cajas_nuevas, origen, usuario_id, usuario_nombre, created_at)
       VALUES (:semanaCodigo, :productoUuid, :antes, :nuevo, :origen, :usuarioId, :usuarioNombre, :ahora)`,
      {
        replacements: {
          semanaCodigo,
          productoUuid,
          antes: antes === null ? null : Math.round(Number(antes) * 100) / 100,
          nuevo,
          origen: origen || 'MANUAL',
          usuarioId: user?.id ?? null,
          usuarioNombre,
          ahora: new Date(),
        },
      },
    );
    return mapa;
  },

  // Histórico de una celda (semana × producto): cambios a mano y las cajas que tenía en cada versión guardada/enviada.
  async historialAjusteProducto({ semanaCodigo, productoUuid }) {
    const cambios = await sequelize.query(
      `SELECT cajas_antes AS cajasAntes, cajas_nuevas AS cajasNuevas, origen, usuario_nombre AS usuarioNombre, created_at AS fecha
       FROM pronostico_productos_ajustes_historial WHERE semana_codigo = :semanaCodigo AND producto_uuid = :productoUuid ORDER BY id DESC LIMIT 100`,
      { replacements: { semanaCodigo, productoUuid }, type: QueryTypes.SELECT },
    );
    const envios = await sequelize.query(
      'SELECT nombre, enviado_por_nombre AS enviadoPorNombre, destinatarios, productos, created_at AS fecha FROM pronostico_envios WHERE productos IS NOT NULL ORDER BY id DESC LIMIT 50',
      { type: QueryTypes.SELECT },
    );
    const versiones = [];
    for (const e of envios) {
      const cajas = parsearJson(e.productos, null)?.[semanaCodigo]?.porProducto?.[productoUuid];
      if (cajas === undefined || cajas === null) continue;
      versiones.push({ nombre: e.nombre, enviada: parsearJson(e.destinatarios, []).length > 0, enviadoPorNombre: e.enviadoPorNombre, fecha: e.fecha, cajas: Number(cajas) });
    }
    return { cambios: cambios.map((c) => ({ ...c, cajasAntes: c.cajasAntes === null ? null : Number(c.cajasAntes), cajasNuevas: c.cajasNuevas === null ? null : Number(c.cajasNuevas) })), versiones };
  },

  async listarEnvios() {
    const filas = await sequelize.query(
      'SELECT uuid, enviado_por_nombre AS enviadoPorNombre, destinatarios, mensaje, created_at AS enviadoEn FROM pronostico_envios ORDER BY id DESC LIMIT 20',
      { type: QueryTypes.SELECT },
    );
    return filas.map((f) => ({ ...f, destinatarios: parsearJson(f.destinatarios, []) }));
  },

  // Fija (o quita, con porcentajes null) el patrón de corte para estimar de una finca (o de "Todas"): % por edad que suman 100.
  // `aprovechamiento` (% 1-100, opcional): reemplaza el aprovechamiento de las semanas estimadas; null = el calculado.
  async guardarPatronManual({ fincaUuid, porcentajes, aprovechamiento }, actorId) {
    const mapa = await leerMapa(CLAVE_PATRON_MANUAL);
    const clave = fincaUuid || 'GLOBAL';
    let nuevo = {};
    if (porcentajes !== null && porcentajes !== undefined) {
      const valores = Object.fromEntries(EDADES.map((e) => [e, Math.round((Number(porcentajes[e]) || 0) * 100) / 100]));
      const suma = EDADES.reduce((a, e) => a + valores[e], 0);
      if (Math.abs(suma - 100) > 0.5) throw ApiError.badRequest(`Los porcentajes deben sumar 100 % (suman ${suma.toFixed(1)} %)`);
      nuevo = valores;
    }
    if (aprovechamiento !== null && aprovechamiento !== undefined && aprovechamiento !== '') nuevo.aprovechamiento = Math.round(Number(aprovechamiento) * 100) / 100;
    if (Object.keys(nuevo).length) mapa[clave] = nuevo;
    else delete mapa[clave];
    await configuracionRepository.upsert(CLAVE_PATRON_MANUAL, JSON.stringify(mapa), actorId);
    return { fincaUuid: fincaUuid || null, porcentajes: mapa[clave] || null };
  },

  // Guarda (o quita, con cajas null o 0) las cajas adicionales de una finca (o de "Todas") en una semana.
  // Fija (o quita, con cajas null) la cifra "Proyectada" de una finca (o de "Todas") en una semana.
  async guardarCajasProyectada({ fincaUuid, semanaCodigo, cajas }, actorId) {
    const mapa = await leerMapa(CLAVE_CAJAS_PROYECTADAS);
    const clave = fincaUuid || 'GLOBAL';
    mapa[clave] = mapa[clave] || {};
    if (cajas == null) delete mapa[clave][semanaCodigo];
    else mapa[clave][semanaCodigo] = Math.round(Number(cajas) * 100) / 100;
    if (Object.keys(mapa[clave]).length === 0) delete mapa[clave];
    await configuracionRepository.upsert(CLAVE_CAJAS_PROYECTADAS, JSON.stringify(mapa), actorId);
    return { fincaUuid: fincaUuid || null, semanaCodigo, cajas: mapa[clave]?.[semanaCodigo] ?? null };
  },

  async guardarCajasAdicionales({ fincaUuid, semanaCodigo, cajas }, actorId) {
    const mapa = await leerMapa(CLAVE_CAJAS_ADICIONALES);
    const clave = fincaUuid || 'GLOBAL';
    mapa[clave] = mapa[clave] || {};
    if (cajas == null) delete mapa[clave][semanaCodigo];
    else mapa[clave][semanaCodigo] = Math.round(Number(cajas) * 100) / 100;
    if (Object.keys(mapa[clave]).length === 0) delete mapa[clave];
    await configuracionRepository.upsert(CLAVE_CAJAS_ADICIONALES, JSON.stringify(mapa), actorId);
    return { fincaUuid: fincaUuid || null, semanaCodigo, cajas: mapa[clave]?.[semanaCodigo] ?? null };
  },

  async exportPronosticoToExcel(query, user) {
    const { default: XLSX } = await import('xlsx');
    const { rows } = await computeForecast(query, user);

    const datos = rows.map((r) => ({
      Finca: r.fincaNombre,
      Semana: r.semanaCodigo,
      'Hectáreas en producción': r.hectareas,
      'Racimos cosechados': r.racimosCosechados,
      'Racimos/ha': r.hectareas > 0 ? Math.round((r.racimosCosechados / r.hectareas) * 100) / 100 : null,
      Ratio: r.ratio,
      'Aprovechamiento %': Math.round(r.aprovechamiento * 10000) / 100,
      'Cajas 20kg': r.cajas20kg,
      'Cajas adicionales': r.cajasAdicionales || 0,
      Estimación: r.cajasTotal ?? r.cajas20kg,
      'Cajas Proyectadas': r.cajasProyectada ?? r.cajasTotal ?? r.cajas20kg,
      'Estimación Finca': r.estimacionFinca,
      'IC 90% mínimo': r.cajasCiLow,
      'IC 90% máximo': r.cajasCiHigh,
      Confianza: r.confianza,
      Detalle: r.detalle,
      ...Object.fromEntries(r.ageBreakdown.map((a) => [`Edad ${a.edad}`, a.racimos])),
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(datos);
    XLSX.utils.book_append_sheet(wb, ws, 'Pronostico');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },
};

export default pronosticoService;

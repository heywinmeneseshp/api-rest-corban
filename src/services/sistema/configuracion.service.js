import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';
import { env } from '../../config/env.config.js';
import { ApiError } from '../../utils/ApiError.js';

export const CLAVE_BANARICA_API_URL = 'banarica_api_url';
export const CLAVE_BANARICA_API_KEY = 'banarica_api_key';
export const CLAVE_APP_VERSION_INFO = 'app_version_info';
// Cada app móvil tiene su propia versión: `movil` (app-movil, la de siempre) y `finca` (app-finca).
export const CLAVE_APP_VERSION_FINCA = 'app_finca_version_info';
const claveAppVersion = (app) => (app === 'finca' ? CLAVE_APP_VERSION_FINCA : CLAVE_APP_VERSION_INFO);
export const CLAVE_TASA_CONVERSION = 'tasa_conversion';
// Cada cuántos meses se pide actualizar la contraseña (vacío = nunca).
export const CLAVE_PASSWORD_VIGENCIA_MESES = 'password_vigencia_meses';
export const CLAVE_PRIMERA_SEMANA_PROGRAMACION = 'primera_semana_programacion_id';
export const CLAVE_MARCA_APP = 'marca_app';
export const CLAVE_LABOR_REVISOR_CC = 'sanidad_vegetal_revisor_cc';
export const CLAVE_ALERTAS_SANIDAD_DESTINATARIOS = 'sanidad_vegetal_alertas_destinatarios';
export const CLAVE_SB_HOJA_UMBRALES = 'sanidad_vegetal_sb_hoja_umbrales';
export const CLAVE_MEZCLA_PARAMETROS = 'inventario_mezcla_parametros';
export const CLAVE_ASPERSION_DESTINATARIOS = 'aspersion_correo_destinatarios';
export const CLAVE_ESTACION_ALERTA_DESTINATARIOS = 'estacion_meteorologica_alerta_destinatarios';
export const CLAVE_ESTACION_UC_BASES = 'estacion_meteorologica_uc_bases';
export const CLAVE_OPEN_METEO_CONFIG = 'open_meteo_config';
export const CLAVE_ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS = 'aspersion_resumen_semanal_destinatarios';
// Quién recibe el Informe semanal de producción (Reportes → Resumen semanal) al pulsar «Enviar».
export const CLAVE_INFORME_SEMANAL_DESTINATARIOS = 'informe_semanal_destinatarios';
export const CLAVE_ASISTENCIA_ALERTAS_DESTINATARIOS = 'asistencia_alertas_destinatarios';
export const CLAVE_ASISTENCIA_META_HORAS = 'asistencia_meta_horas_semana';
export const CLAVE_ESTIMACION_REESTIMACION_DESTINATARIOS = 'estimacion_reestimacion_destinatarios';
const META_HORAS_DEFAULT = 44;
export const CLAVE_ASISTENCIA_RADIO_FINCA = 'asistencia_radio_finca_metros';
export const RADIO_FINCA_DEFAULT_M = 500;
const CLAVE_ESTIMACION_LIMITE_AVISADO = 'estimacion_limite_avisado';
const CLAVE_OBJETIVOS_AVISADO = 'objetivos_incumplidos_avisado';
const CLAVE_OBJETIVOS_ACTIVOS = 'objetivos_evaluacion_activos';
const CLAVE_OBJETIVOS_DESTINATARIOS = 'objetivos_destinatarios';
const CLAVE_MANTENIMIENTO_DESTINATARIOS = 'mantenimiento_destinatarios';

// "Cajas de 20kg" es el nombre convencional de la unidad, pero el peso neto
// real de referencia es otro (ej. 18.6) — configurable en vez de fijo por
// si en el futuro cambia el estándar. Usado para convertir las cajas de
// Programación de Corte (que vienen en cajas del producto real, con su
// propio peso neto) a esta unidad histórica de Producción Semanal.
const TASA_CONVERSION_DEFAULT = 18.6;

// Valor por defecto si nunca se configuró nada — evita que la app móvil
// reciba un 404/error al arrancar en un ambiente recién desplegado.
const APP_VERSION_DEFAULT = {
  latestVersion: '1.0.0',
  minSupportedVersion: '1.0.0',
  downloadUrl: '',
  releaseNotes: '',
};

// logoUrl: data URL base64 (subida desde Configuración → Marca) o null para
// usar el logo por defecto de la app (components/CorbanaLogo.js).
const MARCA_APP_DEFAULT = {
  nombreApp: 'Corbana',
  logoUrl: null,
};

// Acepta una lista que debería ser de uuids pero puede traer objetos
// { uuid, label, sublabel } (el TagPicker del panel emite objetos, y una
// config vieja pudo haberse guardado con ellos adentro) y devuelve solo
// los uuids como strings — sin esto, Sequelize revienta con "Invalid value
// { uuid, ... }" al armar el WHERE del envío de correos.
const normalizarUuids = (lista) =>
  Array.isArray(lista)
    ? lista.map((x) => (typeof x === 'string' ? x : x?.uuid)).filter((x) => typeof x === 'string' && x.length > 0)
    : [];

const normalizarDestinatarios = (cfg) => ({
  correos: Array.isArray(cfg?.correos) ? cfg.correos.filter(Boolean) : [],
  rolesUuids: normalizarUuids(cfg?.rolesUuids),
  usuariosUuids: normalizarUuids(cfg?.usuariosUuids),
});

const normalizarMantenimientoAlertas = (cfg) => {
  const dias = Number.parseInt(cfg?.diasAnticipacion, 10);
  // Anticipación de los planes por km / horas, en % del intervalo del plan (por defecto 10 %).
  const pct = Number(cfg?.pctAnticipacion);
  return {
    ...normalizarDestinatarios(cfg),
    diasAnticipacion: Number.isFinite(dias) ? Math.min(60, Math.max(0, dias)) : 7,
    pctAnticipacion: cfg?.pctAnticipacion !== null && cfg?.pctAnticipacion !== undefined && cfg?.pctAnticipacion !== '' && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 10,
    avisarResponsable: cfg?.avisarResponsable !== false,
  };
};

// Sin valor guardado todavía = nada en copia.
const LABOR_REVISOR_CC_DEFAULT = { correos: [], rolesUuids: [], usuariosUuids: [] };
// Sin valor guardado todavía = nadie recibe el correo de alertas de Sanidad
// Vegetal (ni el automático semanal ni el botón de envío manual mandan nada).
const ALERTAS_SANIDAD_DESTINATARIOS_DEFAULT = { correos: [], rolesUuids: [], usuariosUuids: [] };
// Sin valor guardado todavía = nadie recibe el aviso/cancelación de
// Programación de Aspersiones por correo (además del destinatario puntual
// que se escoge al momento de enviar el aviso).
// `rolesUuids`: roles de la FINCA (filtrados por finca); `rolesCopiaUuids`: roles en copia (reciben de todas las fincas).
const ASPERSION_DESTINATARIOS_DEFAULT = { correos: [], rolesUuids: [], usuariosUuids: [], rolesCopiaUuids: [] };
const normalizarDestinatariosAspersion = (cfg) => ({ ...normalizarDestinatarios(cfg), rolesCopiaUuids: normalizarUuids(cfg?.rolesCopiaUuids) });
// Sin valor guardado todavía = nadie recibe la alerta de "estación sin datos".
const ESTACION_ALERTA_DESTINATARIOS_DEFAULT = { correos: [], rolesUuids: [], usuariosUuids: [] };
// Bases (temperatura base) de las columnas de Unidades Calóricas del
// histórico diario de la Estación Meteorológica: UC = (Tmáx + Tmín) / 2 − base.
const OPEN_METEO_FRECUENCIAS = ['DIARIA', 'SEMANAL', 'MENSUAL'];
const OPEN_METEO_CONFIG_DEFAULT = { frecuencia: 'DIARIA', ultimaActualizacion: null };
const ESTACION_UC_BASES_DEFAULT = [14];
const ESTACION_UC_BASES_MAX = 6;

// Números únicos, ordenados, entre 0 y 50, con un máximo de bases; si queda
// vacío vuelve al default (siempre hay al menos una columna).
const normalizarUcBases = (lista) => {
  const nums = Array.isArray(lista)
    ? lista.map((x) => Math.round(Number(x) * 100) / 100).filter((n) => Number.isFinite(n) && n >= 0 && n <= 50)
    : [];
  const unicas = [...new Set(nums)].sort((a, b) => a - b).slice(0, ESTACION_UC_BASES_MAX);
  return unicas.length ? unicas : ESTACION_UC_BASES_DEFAULT;
};
// Sin valor guardado todavía = nadie recibe el resumen semanal (Excel) de
// Programación de Aspersiones — este NO se filtra por finca (es un solo
// Excel con toda la semana, igual que el botón "Excel" del Calendario).
const ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS_DEFAULT = { correos: [], rolesUuids: [], usuariosUuids: [] };
// Líneas de referencia del gráfico "Promedio de Suma Bruta por Hoja" —
// mismos valores que estaban hardcodeados en PromedioSumaBrutaPorHojaChart
// antes de hacerlos configurables. `alerta` (rojo) además dispara el aviso
// en Alertas de Sanidad Vegetal cuando el promedio de la semana lo supera.
const SB_HOJA_UMBRALES_DEFAULT = { advertencia: 450, alerta: 650 };
// Parámetros de validación de pruebas de Mezclas (Inventarios → Mezclas —
// ver mezcla.service.js#finalizarPrueba). Una prueba es válida cuando
// phMinimo <= phFinal <= phMaximo Y ceFinal < ceMaxima.
// `reguladorPhDosisGL`: gramos de ACONDICIONADOR sugeridos por litro de
// agua al registrar una etapa de Corrección de pH (ver
// mezcla.service.js#resolveOrCrearReguladorPh y el formulario web) — solo
// sugiere el campo "Cantidad", que sigue siendo editable a mano.
const MEZCLA_PARAMETROS_DEFAULT = { phMinimo: 4, phMaximo: 6, ceMaxima: 4, aprobadoresRolesUuids: [], reguladorPhDosisGL: 0.8 };

export const configuracionService = {
  async getBanaricaApiUrl() {
    const config = await configuracionRepository.findByClave(CLAVE_BANARICA_API_URL);
    return config?.valor || env.integrations.banaricaBaseUrl;
  },

  async setBanaricaApiUrl(url, actorId) {
    const config = await configuracionRepository.upsert(CLAVE_BANARICA_API_URL, url, actorId);
    return { clave: CLAVE_BANARICA_API_URL, valor: config.valor };
  },

  // API key del header `api` que exige api-rest-banarica en
  // /almacenes/ y /programacion-corte para integraciones servidor-a-servidor
  // (ver checkApiKeyOrJwt allá) — se guarda en texto plano en
  // `configuraciones`, igual que el enlace del API. Nunca se devuelve
  // completa al frontend (solo si hay una guardada), solo se usa server-side.
  async getBanaricaApiKey() {
    const config = await configuracionRepository.findByClave(CLAVE_BANARICA_API_KEY);
    return config?.valor || env.integrations.banaricaApiKey;
  },

  async setBanaricaApiKey(apiKey, actorId) {
    const config = await configuracionRepository.upsert(CLAVE_BANARICA_API_KEY, apiKey, actorId);
    return config.valor;
  },

  async getTasaConversion() {
    const config = await configuracionRepository.findByClave(CLAVE_TASA_CONVERSION);
    const valor = config?.valor ? Number(config.valor) : NaN;
    return Number.isFinite(valor) && valor > 0 ? valor : TASA_CONVERSION_DEFAULT;
  },

  // Periodicidad (meses) del cambio obligatorio de contraseña; null = no se pide.
  async getPasswordVigenciaMeses() {
    const config = await configuracionRepository.findByClave(CLAVE_PASSWORD_VIGENCIA_MESES);
    const v = Number(config?.valor);
    return Number.isInteger(v) && v > 0 ? v : null;
  },

  async setPasswordVigenciaMeses(meses, actorId) {
    const v = meses === null || meses === '' || meses === undefined ? '' : String(Math.trunc(Number(meses)));
    await configuracionRepository.upsert(CLAVE_PASSWORD_VIGENCIA_MESES, v, actorId);
    return this.getPasswordVigenciaMeses();
  },

  async setTasaConversion(peso, actorId) {
    const config = await configuracionRepository.upsert(CLAVE_TASA_CONVERSION, String(peso), actorId);
    return Number(config.valor);
  },

  // Id de la primera semana (cronológicamente) a la que se le cargó
  // Programación de Corte alguna vez — usada para decidir si un aviso de
  // Rechazos de Logística de una semana previa a esa debe ignorarse (ver
  // rechazoCorteService.syncSemanaWebhook): esas semanas quedaron fuera del
  // seguimiento de Corbana desde antes de que este existiera.
  async getPrimeraSemanaProgramacionId() {
    const config = await configuracionRepository.findByClave(CLAVE_PRIMERA_SEMANA_PROGRAMACION);
    const valor = config?.valor ? Number(config.valor) : NaN;
    return Number.isInteger(valor) ? valor : null;
  },

  async setPrimeraSemanaProgramacionId(semanaId, actorId) {
    await configuracionRepository.upsert(CLAVE_PRIMERA_SEMANA_PROGRAMACION, String(semanaId), actorId);
  },

  async getAppVersionInfo(app = 'movil') {
    const config = await configuracionRepository.findByClave(claveAppVersion(app));
    if (!config?.valor) return APP_VERSION_DEFAULT;
    try {
      return { ...APP_VERSION_DEFAULT, ...JSON.parse(config.valor) };
    } catch {
      return APP_VERSION_DEFAULT;
    }
  },

  async setAppVersionInfo(info, actorId, app = 'movil') {
    const valor = JSON.stringify({
      latestVersion: info.latestVersion,
      minSupportedVersion: info.minSupportedVersion,
      downloadUrl: info.downloadUrl || '',
      releaseNotes: info.releaseNotes || '',
    });
    const config = await configuracionRepository.upsert(claveAppVersion(app), valor, actorId);
    return JSON.parse(config.valor);
  },

  async getMarcaApp() {
    const config = await configuracionRepository.findByClave(CLAVE_MARCA_APP);
    if (!config?.valor) return MARCA_APP_DEFAULT;
    try {
      return { ...MARCA_APP_DEFAULT, ...JSON.parse(config.valor) };
    } catch {
      return MARCA_APP_DEFAULT;
    }
  },

  async setMarcaApp(info, actorId) {
    const valor = JSON.stringify({
      nombreApp: info.nombreApp || MARCA_APP_DEFAULT.nombreApp,
      logoUrl: info.logoUrl || null,
    });
    const config = await configuracionRepository.upsert(CLAVE_MARCA_APP, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Config de a quién poner en copia (CC) en los avisos de Sanidad Vegetal
  // — Evaluación de Labores (cargue y revisión aprobada), además de los
  // usuarios con el rol revisor configurado (ver
  // laborCultural.service.js#obtenerDestinatariosRevisores). Guarda tres
  // formas de agregar gente en copia — correos sueltos, roles completos
  // (cualquier usuario con ese rol, sin importar la finca) y usuarios
  // puntuales — la resolución a emails reales (roles/usuarios → email) se
  // hace en laborCultural.service.js#resolverCcCompleto, que sí tiene
  // acceso a los modelos User/Role.
  async getLaborRevisorCc() {
    const config = await configuracionRepository.findByClave(CLAVE_LABOR_REVISOR_CC);
    if (!config?.valor) return LABOR_REVISOR_CC_DEFAULT;
    try {
      const guardado = JSON.parse(config.valor);
      // Compatibilidad con el formato viejo (un array plano de correos).
      if (Array.isArray(guardado)) return { ...LABOR_REVISOR_CC_DEFAULT, correos: guardado };
      return { ...LABOR_REVISOR_CC_DEFAULT, ...guardado };
    } catch {
      return LABOR_REVISOR_CC_DEFAULT;
    }
  },

  async setLaborRevisorCc(cc, actorId) {
    const valor = JSON.stringify({
      correos: Array.isArray(cc?.correos) ? cc.correos : [],
      rolesUuids: Array.isArray(cc?.rolesUuids) ? cc.rolesUuids : [],
      usuariosUuids: Array.isArray(cc?.usuariosUuids) ? cc.usuariosUuids : [],
    });
    const config = await configuracionRepository.upsert(CLAVE_LABOR_REVISOR_CC, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Config de quién recibe el correo semanal de Alertas de Sanidad Vegetal
  // (fincas con YLI bajo / Índice de Infección alto) — mismo formato que
  // getLaborRevisorCc: correos sueltos, roles completos y usuarios puntuales.
  // Resolución a emails reales en evaluacion.service.js#resolverDestinatariosAlertas.
  async getAlertasSanidadDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_ALERTAS_SANIDAD_DESTINATARIOS);
    if (!config?.valor) return ALERTAS_SANIDAD_DESTINATARIOS_DEFAULT;
    try {
      // Normaliza al leer: si una config vieja quedó con objetos adentro,
      // la API igual devuelve strings limpios (así el modal del panel
      // muestra bien lo seleccionado y el envío no revienta).
      return normalizarDestinatarios({ ...ALERTAS_SANIDAD_DESTINATARIOS_DEFAULT, ...JSON.parse(config.valor) });
    } catch {
      return ALERTAS_SANIDAD_DESTINATARIOS_DEFAULT;
    }
  },

  async setAlertasSanidadDestinatarios(destinatarios, actorId) {
    // Guarda siempre strings — así una config vieja contaminada se sanea al
    // volver a guardar.
    const valor = JSON.stringify(normalizarDestinatarios(destinatarios));
    const config = await configuracionRepository.upsert(CLAVE_ALERTAS_SANIDAD_DESTINATARIOS, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Quién recibe la alerta de la Estación Meteorológica cuando pasa más de
  // 24 horas sin enviar datos (se revisa todos los días a las 6 a.m. hora
  // Colombia, ver jobs/estacionSinDatos.job.js). Mismo formato que las demás
  // configs de destinatarios: correos sueltos, roles y usuarios puntuales.
  async getEstacionAlertaDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_ESTACION_ALERTA_DESTINATARIOS);
    if (!config?.valor) return ESTACION_ALERTA_DESTINATARIOS_DEFAULT;
    try {
      return normalizarDestinatarios({ ...ESTACION_ALERTA_DESTINATARIOS_DEFAULT, ...JSON.parse(config.valor) });
    } catch {
      return ESTACION_ALERTA_DESTINATARIOS_DEFAULT;
    }
  },

  async setEstacionAlertaDestinatarios(destinatarios, actorId) {
    const valor = JSON.stringify(normalizarDestinatarios(destinatarios));
    const config = await configuracionRepository.upsert(CLAVE_ESTACION_ALERTA_DESTINATARIOS, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Open-Meteo: cada cuánto se actualiza el clima de las fincas (DIARIA,
  // SEMANAL o MENSUAL) y cuándo fue la última actualización.
  async getOpenMeteoConfig() {
    const config = await configuracionRepository.findByClave(CLAVE_OPEN_METEO_CONFIG);
    if (!config?.valor) return OPEN_METEO_CONFIG_DEFAULT;
    try {
      const v = JSON.parse(config.valor);
      return {
        frecuencia: OPEN_METEO_FRECUENCIAS.includes(v.frecuencia) ? v.frecuencia : 'DIARIA',
        ultimaActualizacion: v.ultimaActualizacion || null,
      };
    } catch {
      return OPEN_METEO_CONFIG_DEFAULT;
    }
  },

  async setOpenMeteoConfig(parcial, actorId) {
    const actual = await this.getOpenMeteoConfig();
    const nuevo = { ...actual };
    if (parcial.frecuencia !== undefined) {
      if (!OPEN_METEO_FRECUENCIAS.includes(parcial.frecuencia)) throw ApiError.badRequest('Frecuencia no válida');
      nuevo.frecuencia = parcial.frecuencia;
    }
    if (parcial.ultimaActualizacion !== undefined) nuevo.ultimaActualizacion = parcial.ultimaActualizacion;
    const config = await configuracionRepository.upsert(CLAVE_OPEN_METEO_CONFIG, JSON.stringify(nuevo), actorId);
    return JSON.parse(config.valor);
  },

  // Bases de las columnas de Unidades Calóricas (global, la edita el
  // Administrador desde Estación Meteorológica).
  async getEstacionUcBases() {
    const config = await configuracionRepository.findByClave(CLAVE_ESTACION_UC_BASES);
    if (!config?.valor) return ESTACION_UC_BASES_DEFAULT;
    try {
      return normalizarUcBases(JSON.parse(config.valor));
    } catch {
      return ESTACION_UC_BASES_DEFAULT;
    }
  },

  async setEstacionUcBases(bases, actorId) {
    const valor = JSON.stringify(normalizarUcBases(bases));
    const config = await configuracionRepository.upsert(CLAVE_ESTACION_UC_BASES, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Config de quién recibe el correo de Programación de Aspersiones (aviso
  // al enviar y notificación al cancelar), además del destinatario puntual
  // de la finca que se escoge al enviar el aviso. Los roles se resuelven
  // filtrando por la finca de cada programación — solo los usuarios de ese
  // rol que tengan esa finca habilitada (o que no tengan ninguna finca
  // asignada, es decir que ven todas) reciben el correo. Los usuarios
  // puntuales y los correos sueltos siempre van en copia, sin importar la
  // finca. Resolución completa en
  // aspersionProgramacion.service.js#resolverDestinatariosConfigurados.
  async getAspersionDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_ASPERSION_DESTINATARIOS);
    if (!config?.valor) return ASPERSION_DESTINATARIOS_DEFAULT;
    try {
      return normalizarDestinatariosAspersion({ ...ASPERSION_DESTINATARIOS_DEFAULT, ...JSON.parse(config.valor) });
    } catch {
      return ASPERSION_DESTINATARIOS_DEFAULT;
    }
  },

  async setAspersionDestinatarios(destinatarios, actorId) {
    const valor = JSON.stringify(normalizarDestinatariosAspersion(destinatarios));
    const config = await configuracionRepository.upsert(CLAVE_ASPERSION_DESTINATARIOS, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Config de quién recibe el resumen semanal (Excel) de Programación de
  // Aspersiones — un correo aparte del aviso por aspersión, con el mismo
  // Excel descargable del Calendario, adjunto. Resolución a emails reales
  // en aspersionProgramacion.service.js#enviarResumenSemanal (reutiliza el
  // helper compartido resolverDestinatarios, sin filtro de finca).
  async getAspersionResumenSemanalDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS);
    if (!config?.valor) return ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS_DEFAULT;
    try {
      return normalizarDestinatarios({ ...ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS_DEFAULT, ...JSON.parse(config.valor) });
    } catch {
      return ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS_DEFAULT;
    }
  },

  // Destinatarios del Informe semanal de producción: correos sueltos + roles + usuarios (sin filtro de finca). Sin configurar = nadie.
  // Avisos de asistencia: a quién le llega cada correo (roles + usuarios, según sus fincas y lugares asignados), si el colaborador
  // también recibe el suyo (correo y/o notificación en la app) y qué colaboradores no generan avisos (exentos).
  // Antes solo existía `jornadaIncompleta`, que también se usaba para los informes: si los informes no se han configurado, heredan esa lista.
  async getAsistenciaAlertasDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_ASISTENCIA_ALERTAS_DESTINATARIOS);
    let g = {};
    try {
      g = config?.valor ? JSON.parse(config.valor) : {};
    } catch {
      g = {};
    }
    const lista = (x) => [...new Set((Array.isArray(x) ? x : []).filter((v) => typeof v === 'string'))];
    const grupo = (x, base = {}) => ({ rolesUuids: lista(x?.rolesUuids ?? base.rolesUuids), usuariosUuids: lista(x?.usuariosUuids ?? base.usuariosUuids) });
    const alColaborador = (x, def) => ({ correo: typeof x?.correo === 'boolean' ? x.correo : def.correo, app: typeof x?.app === 'boolean' ? x.app : def.app });
    const jornada = grupo(g.jornadaIncompleta);
    return {
      jornadaIncompleta: { ...jornada, alColaborador: alColaborador(g.jornadaIncompleta?.alColaborador, { correo: false, app: true }) },
      ausencia: { ...grupo(g.ausencia), activo: Boolean(g.ausencia?.activo), alColaborador: alColaborador(g.ausencia?.alColaborador, { correo: false, app: false }) },
      informeSemanal: grupo(g.informeSemanal, jornada),
      informeMensual: grupo(g.informeMensual, jornada),
      exentos: { colaboradoresUuids: lista(g.exentos?.colaboradoresUuids) },
    };
  },

  async setAsistenciaAlertasDestinatarios(datos, actorId) {
    const actual = await this.getAsistenciaAlertasDestinatarios();
    const lista = (x, def) => (Array.isArray(x) ? [...new Set(x.filter((v) => typeof v === 'string'))] : def);
    const grupo = (x, def) => ({ rolesUuids: lista(x?.rolesUuids, def.rolesUuids), usuariosUuids: lista(x?.usuariosUuids, def.usuariosUuids) });
    const bool = (v, def) => (typeof v === 'boolean' ? v : def);
    const alCol = (x, def) => ({ correo: bool(x?.correo, def.correo), app: bool(x?.app, def.app) });
    const valor = {
      jornadaIncompleta: { ...grupo(datos?.jornadaIncompleta, actual.jornadaIncompleta), alColaborador: alCol(datos?.jornadaIncompleta?.alColaborador, actual.jornadaIncompleta.alColaborador) },
      ausencia: {
        ...grupo(datos?.ausencia, actual.ausencia),
        activo: bool(datos?.ausencia?.activo, actual.ausencia.activo),
        alColaborador: alCol(datos?.ausencia?.alColaborador, actual.ausencia.alColaborador),
      },
      informeSemanal: grupo(datos?.informeSemanal, actual.informeSemanal),
      informeMensual: grupo(datos?.informeMensual, actual.informeMensual),
      exentos: { colaboradoresUuids: lista(datos?.exentos?.colaboradoresUuids, actual.exentos.colaboradoresUuids) },
    };
    await configuracionRepository.upsert(CLAVE_ASISTENCIA_ALERTAS_DESTINATARIOS, JSON.stringify(valor), actorId);
    return valor;
  },

  // Configuración de las estimaciones de fincas: quién recibe copia de los correos (re-estimaciones y envíos fuera de plazo) y el límite
  // de envío de la semana actual (día de la semana y hora de Bogotá). Sin configurar = sin copias y sin límite.
  async getEstimacionConfig() {
    const vacio = { rolesUuids: [], usuariosUuids: [], limite: { activo: false, dia: 3, hora: '15:00' } };
    const config = await configuracionRepository.findByClave(CLAVE_ESTIMACION_REESTIMACION_DESTINATARIOS);
    if (!config?.valor) return vacio;
    try {
      const g = JSON.parse(config.valor);
      return {
        rolesUuids: normalizarUuids(g.rolesUuids),
        usuariosUuids: normalizarUuids(g.usuariosUuids),
        limite: { ...vacio.limite, ...(g.limite || {}) },
      };
    } catch {
      return vacio;
    }
  },

  async setEstimacionConfig(datos, actorId) {
    const dia = Number(datos?.limite?.dia);
    const hora = String(datos?.limite?.hora || '15:00');
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) throw ApiError.badRequest('Día límite no válido');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw ApiError.badRequest('Hora límite no válida (HH:mm)');
    const valor = {
      rolesUuids: [...new Set(normalizarUuids(datos?.rolesUuids))],
      usuariosUuids: [...new Set(normalizarUuids(datos?.usuariosUuids))],
      limite: { activo: Boolean(datos?.limite?.activo), dia, hora },
    };
    await configuracionRepository.upsert(CLAVE_ESTIMACION_REESTIMACION_DESTINATARIOS, JSON.stringify(valor), actorId);
    return valor;
  },

  // Última semana (y límite) para la que ya se envió el aviso de «venció el límite de estimaciones»: evita repetirlo.
  async getEstimacionLimiteAvisado() {
    return (await configuracionRepository.findByClave(CLAVE_ESTIMACION_LIMITE_AVISADO))?.valor || null;
  },

  async setEstimacionLimiteAvisado(marca) {
    await configuracionRepository.upsert(CLAVE_ESTIMACION_LIMITE_AVISADO, marca, null);
  },

  // Quién recibe el correo semanal de objetivos de evaluación sin cumplir: correos sueltos, roles y usuarios (tuerca del módulo Objetivos).
  async getObjetivosDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_OBJETIVOS_DESTINATARIOS);
    const vacio = { correos: [], rolesUuids: [], usuariosUuids: [] };
    if (!config?.valor) return vacio;
    try {
      return normalizarDestinatarios({ ...vacio, ...JSON.parse(config.valor) });
    } catch {
      return vacio;
    }
  },

  async setObjetivosDestinatarios(destinatarios, actorId) {
    const config = await configuracionRepository.upsert(CLAVE_OBJETIVOS_DESTINATARIOS, JSON.stringify(normalizarDestinatarios(destinatarios)), actorId);
    return JSON.parse(config.valor);
  },

  // Quién recibe el aviso de mantenimiento próximo o vencido por kilometraje / horas: correos sueltos, roles y usuarios (tuerca de Programaciones).
  // Además de las personas en copia: cuántos días antes se avisa un mantenimiento programado y si el aviso llega al responsable.
  async getMantenimientoDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_MANTENIMIENTO_DESTINATARIOS);
    const vacio = normalizarMantenimientoAlertas({});
    if (!config?.valor) return vacio;
    try {
      return normalizarMantenimientoAlertas(JSON.parse(config.valor));
    } catch {
      return vacio;
    }
  },

  async setMantenimientoDestinatarios(destinatarios, actorId) {
    const config = await configuracionRepository.upsert(CLAVE_MANTENIMIENTO_DESTINATARIOS, JSON.stringify(normalizarMantenimientoAlertas(destinatarios)), actorId);
    return JSON.parse(config.valor);
  },

  // Interruptor general de los objetivos de evaluación. Apagado: la app móvil carga y sube sin restricción de estaciones, no se
  // muestra el avance y no se envía el correo de incumplimiento. Por defecto encendido.
  async getObjetivosActivos() {
    return (await configuracionRepository.findByClave(CLAVE_OBJETIVOS_ACTIVOS))?.valor !== 'false';
  },

  async setObjetivosActivos(activos, actorId) {
    await configuracionRepository.upsert(CLAVE_OBJETIVOS_ACTIVOS, activos ? 'true' : 'false', actorId);
    return Boolean(activos);
  },

  // Última semana para la que ya se envió el correo de objetivos de evaluación sin cumplir: evita repetirlo.
  async getObjetivosIncumplidosAvisado() {
    return (await configuracionRepository.findByClave(CLAVE_OBJETIVOS_AVISADO))?.valor || null;
  },

  async setObjetivosIncumplidosAvisado(marca) {
    await configuracionRepository.upsert(CLAVE_OBJETIVOS_AVISADO, marca, null);
  },

  // Meta de horas trabajadas por semana (sitio + tránsito) para el informe «Horas por semana».
  async getAsistenciaMetaHoras() {
    const config = await configuracionRepository.findByClave(CLAVE_ASISTENCIA_META_HORAS);
    const n = Number(config?.valor);
    return Number.isFinite(n) && n > 0 ? n : META_HORAS_DEFAULT;
  },

  async setAsistenciaMetaHoras(horas, actorId) {
    const n = Number(horas);
    if (!Number.isFinite(n) || n <= 0 || n > 168) throw ApiError.badRequest('La meta debe estar entre 1 y 168 horas por semana');
    const valor = Math.round(n * 100) / 100;
    await configuracionRepository.upsert(CLAVE_ASISTENCIA_META_HORAS, String(valor), actorId);
    return valor;
  },

  // Radio (metros) alrededor de la latitud/longitud de una finca sin perímetro (KML): fuera de ese radio la marcación cuenta como fuera del área.
  async getAsistenciaRadioFinca() {
    const config = await configuracionRepository.findByClave(CLAVE_ASISTENCIA_RADIO_FINCA);
    const n = Number(config?.valor);
    return Number.isFinite(n) && n > 0 ? n : RADIO_FINCA_DEFAULT_M;
  },

  async setAsistenciaRadioFinca(metros, actorId) {
    const n = Number(metros);
    if (!Number.isFinite(n) || n < 10 || n > 50000) throw ApiError.badRequest('El radio debe estar entre 10 y 50000 metros');
    const valor = Math.round(n);
    await configuracionRepository.upsert(CLAVE_ASISTENCIA_RADIO_FINCA, String(valor), actorId);
    return valor;
  },

  async getInformeSemanalDestinatarios() {
    const config = await configuracionRepository.findByClave(CLAVE_INFORME_SEMANAL_DESTINATARIOS);
    const vacio = { correos: [], rolesUuids: [], usuariosUuids: [] };
    if (!config?.valor) return vacio;
    try {
      return normalizarDestinatarios({ ...vacio, ...JSON.parse(config.valor) });
    } catch {
      return vacio;
    }
  },

  async setInformeSemanalDestinatarios(destinatarios, actorId) {
    const valor = JSON.stringify(normalizarDestinatarios(destinatarios));
    const config = await configuracionRepository.upsert(CLAVE_INFORME_SEMANAL_DESTINATARIOS, valor, actorId);
    return JSON.parse(config.valor);
  },

  async setAspersionResumenSemanalDestinatarios(destinatarios, actorId) {
    const valor = JSON.stringify(normalizarDestinatarios(destinatarios));
    const config = await configuracionRepository.upsert(CLAVE_ASPERSION_RESUMEN_SEMANAL_DESTINATARIOS, valor, actorId);
    return JSON.parse(config.valor);
  },

  // Umbrales (líneas de referencia) del gráfico de Suma Bruta por Hoja —
  // ver evaluacion.service.js#alertasSemanaCerrada para el uso de `alerta`
  // como disparador de alerta por finca.
  async getSbHojaUmbrales() {
    const config = await configuracionRepository.findByClave(CLAVE_SB_HOJA_UMBRALES);
    if (!config?.valor) return SB_HOJA_UMBRALES_DEFAULT;
    try {
      const guardado = JSON.parse(config.valor);
      return { ...SB_HOJA_UMBRALES_DEFAULT, ...guardado };
    } catch {
      return SB_HOJA_UMBRALES_DEFAULT;
    }
  },

  async setSbHojaUmbrales(umbrales, actorId) {
    const advertencia = Number(umbrales?.advertencia);
    const alerta = Number(umbrales?.alerta);
    const valor = JSON.stringify({
      advertencia: Number.isFinite(advertencia) ? advertencia : SB_HOJA_UMBRALES_DEFAULT.advertencia,
      alerta: Number.isFinite(alerta) ? alerta : SB_HOJA_UMBRALES_DEFAULT.alerta,
    });
    const config = await configuracionRepository.upsert(CLAVE_SB_HOJA_UMBRALES, valor, actorId);
    return JSON.parse(config.valor);
  },

  async getMezclaParametros() {
    const config = await configuracionRepository.findByClave(CLAVE_MEZCLA_PARAMETROS);
    if (!config?.valor) return MEZCLA_PARAMETROS_DEFAULT;
    try {
      const guardado = JSON.parse(config.valor);
      return { ...MEZCLA_PARAMETROS_DEFAULT, ...guardado };
    } catch {
      return MEZCLA_PARAMETROS_DEFAULT;
    }
  },

  async setMezclaParametros(parametros, actorId) {
    const phMinimo = Number(parametros?.phMinimo);
    const phMaximo = Number(parametros?.phMaximo);
    const ceMaxima = Number(parametros?.ceMaxima);
    if (Number.isFinite(phMinimo) && Number.isFinite(phMaximo) && phMinimo > phMaximo) {
      throw ApiError.badRequest('El pH mínimo no puede ser mayor al pH máximo');
    }
    // Roles (uuids) autorizados a APROBAR una prueba de mezcla ya convertida
    // en elaborado. Vacío = solo Administrador.
    const aprobadoresRolesUuids = Array.isArray(parametros?.aprobadoresRolesUuids)
      ? parametros.aprobadoresRolesUuids.filter((u) => typeof u === 'string' && u.length > 0)
      : [];
    const reguladorPhDosisGL = Number(parametros?.reguladorPhDosisGL);
    if (Number.isFinite(reguladorPhDosisGL) && reguladorPhDosisGL <= 0) {
      throw ApiError.badRequest('La dosis del regulador de pH debe ser mayor a 0');
    }
    const valor = JSON.stringify({
      phMinimo: Number.isFinite(phMinimo) ? phMinimo : MEZCLA_PARAMETROS_DEFAULT.phMinimo,
      phMaximo: Number.isFinite(phMaximo) ? phMaximo : MEZCLA_PARAMETROS_DEFAULT.phMaximo,
      ceMaxima: Number.isFinite(ceMaxima) ? ceMaxima : MEZCLA_PARAMETROS_DEFAULT.ceMaxima,
      aprobadoresRolesUuids,
      reguladorPhDosisGL: Number.isFinite(reguladorPhDosisGL) && reguladorPhDosisGL > 0 ? reguladorPhDosisGL : MEZCLA_PARAMETROS_DEFAULT.reguladorPhDosisGL,
    });
    const config = await configuracionRepository.upsert(CLAVE_MEZCLA_PARAMETROS, valor, actorId);
    return JSON.parse(config.valor);
  },
};

export default configuracionService;

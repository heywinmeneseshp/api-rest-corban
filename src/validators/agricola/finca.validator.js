import Joi from 'joi';

const uuidParam = Joi.string().guid({ version: 'uuidv4' }).required();

export const listFincasSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().allow('').max(150),
    // Opt-in: excluye fincas marcadas `esExterna` (exportan cajas a través
    // nuestro pero no son propias — no reciben seguimiento de labores,
    // racimos, precipitación, etc.). Usado por esos selectores; el listado
    // de Maestros → Fincas y Programación de Corte siguen trayendo todas.
    soloOperativas: Joi.boolean(),
    // Opt-in: agrega areaTotal y areaProduccion (suma de los lotes activos de cada finca).
    incluirAreas: Joi.boolean(),
  }),
});

export const getFincaSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listFincaLotesSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    // Solo tiene efecto si el usuario es Administrador — el service lo
    // ignora en silencio para cualquier otro rol.
    incluirEliminados: Joi.boolean(),
    // Opt-in: trae también los lotes de las fincas hermanas de Grupo de
    // Finca. Por defecto false para no romper la sincronización de la app
    // móvil, que asume que esta respuesta nunca trae lotes de otra finca.
    incluirGrupo: Joi.boolean(),
  }),
});

export const listFincaAreaHistorialSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({
    limit: Joi.number().integer().min(1).max(1000),
  }),
});

export const createFincaSchema = Joi.object({
  body: Joi.object({
    codigo: Joi.string().min(1).max(20).required(),
    nombre: Joi.string().min(2).max(150).required(),
    estado: Joi.boolean(),
    esExterna: Joi.boolean(),
    requiereCajaNacional: Joi.boolean(),
    tipoAgricultura: Joi.string().valid('ORGANICA', 'CONVENCIONAL'),
    permiteAsistencia: Joi.boolean(),
    grupoFincaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null),
    latitud: Joi.number().min(-90).max(90).allow(null),
    longitud: Joi.number().min(-180).max(180).allow(null),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const updateFincaSchema = Joi.object({
  body: Joi.object({
    codigo: Joi.string().min(1).max(20),
    nombre: Joi.string().min(2).max(150),
    estado: Joi.boolean(),
    esExterna: Joi.boolean(),
    requiereCajaNacional: Joi.boolean(),
    tipoAgricultura: Joi.string().valid('ORGANICA', 'CONVENCIONAL'),
    permiteAsistencia: Joi.boolean(),
    grupoFincaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null),
    latitud: Joi.number().min(-90).max(90).allow(null),
    longitud: Joi.number().min(-180).max(180).allow(null),
    // Perímetro para el mapa — array de pares [lat, lng] (mínimo 3 puntos
    // para que sea un polígono real); null limpia el perímetro guardado.
    perimetro: Joi.array()
      .items(Joi.array().length(2).items(Joi.number()))
      .min(3)
      .allow(null),
  }).min(1),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const syncBanaricaSchema = Joi.object({
  body: Joi.object({
    consecutivos: Joi.array().items(Joi.string()).min(1).required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

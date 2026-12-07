import Joi from 'joi';

export const createAlmacenSchema = Joi.object({
  body: Joi.object({
    codigo: Joi.string().trim().max(20).allow(null, ''),
    nombre: Joi.string().trim().max(150).required(),
    descripcion: Joi.string().allow(null, '').max(500),
    tipo: Joi.string().valid('ALMACEN', 'CENTRO_COSTO').default('ALMACEN'),
    parentUuid: Joi.string().uuid().allow(null),
    ubicacionFincaUuid: Joi.string().uuid().allow(null),
    responsableUuid: Joi.string().uuid().allow(null),
    estado: Joi.boolean().default(true),
    usaPrecinto: Joi.boolean().default(false),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const updateAlmacenSchema = Joi.object({
  body: Joi.object({
    codigo: Joi.string().trim().max(20).allow(null, ''),
    nombre: Joi.string().trim().max(150),
    descripcion: Joi.string().allow(null, '').max(500),
    tipo: Joi.string().valid('ALMACEN', 'CENTRO_COSTO'),
    parentUuid: Joi.string().uuid().allow(null),
    ubicacionFincaUuid: Joi.string().uuid().allow(null),
    responsableUuid: Joi.string().uuid().allow(null),
    estado: Joi.boolean(),
    usaPrecinto: Joi.boolean(),
  }).min(1),
  params: Joi.object({ uuid: Joi.string().uuid().required() }),
  query: Joi.object({}),
});

export const getAlmacenSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: Joi.string().uuid().required() }),
  query: Joi.object({}),
});

export const listAlmacenSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    search: Joi.string().allow('', null),
    tipo: Joi.string().valid('ALMACEN', 'CENTRO_COSTO'),
    parentUuid: Joi.string().uuid(),
    estado: Joi.boolean(),
  }),
});

// Cierre/apertura con precinto (multipart: `foto` de 1 a 3 imágenes).
const precintoBody = {
  uuid: Joi.string().guid({ version: 'uuidv4' }).allow('', null),
  serial: Joi.string().trim().min(1).max(100).required(),
  observacion: Joi.string().trim().max(1000).allow('', null),
  // JSON: [{ lat, lng, precision, capturadaEn }] por foto, en el mismo orden (se estampa en la foto).
  metaFotos: Joi.string().max(4000).allow('', null),
  realizadoEn: Joi.string().isoDate().allow('', null),
  // Data URL PNG de la firma, solo si el usuario aún no tiene firma en su perfil.
  firma: Joi.string().max(2_000_000).allow('', null),
};
export const cerrarPrecintoSchema = Joi.object({
  body: Joi.object(precintoBody),
  params: Joi.object({ uuid: Joi.string().uuid().required() }),
  query: Joi.object({}),
});
export const abrirPrecintoSchema = Joi.object({
  body: Joi.object({ ...precintoBody, precintoRoto: Joi.boolean().truthy('true').falsy('false').default(false) }),
  params: Joi.object({ uuid: Joi.string().uuid().required() }),
  query: Joi.object({}),
});
export const archivoPrecintoSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ eventoUuid: Joi.string().uuid().required() }),
  query: Joi.object({ i: Joi.number().integer().min(0).max(2), firma: Joi.string().valid('1') }),
});

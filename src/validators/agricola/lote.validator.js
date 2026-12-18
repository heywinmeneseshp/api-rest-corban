import Joi from 'joi';

const uuidParam = Joi.string().guid({ version: 'uuidv4' }).required();
const uuidRef = Joi.string().guid({ version: 'uuidv4' });

export const listLotesSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().allow('').max(150),
    fincaUuid: uuidRef,
  }),
});

export const getLoteSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listLotePlantasSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
  }),
});

// El nombre del lote es siempre numérico (ej: "01", "02"), sin letras ni
// otros caracteres — así coincide con el número real del lote en campo.
const nombreLote = Joi.string()
  .pattern(/^\d+$/)
  .max(150)
  .messages({ 'string.pattern.base': 'El nombre del lote debe contener solo números (ej: 01, 02).' });

export const createLoteSchema = Joi.object({
  body: Joi.object({
    fincaUuid: uuidRef.required(),
    // El código se genera automáticamente ({codigoFinca}-{consecutivo}), pero
    // se acepta opcionalmente por si se quiere forzar uno específico.
    codigo: Joi.string().min(1).max(20),
    nombre: nombreLote.required(),
    // El área bruta puede ser 0.
    area: Joi.number().min(0).precision(2),
    // Área de fumigación (≤ área bruta); null la quita.
    areaFumigacion: Joi.number().min(0).precision(2).allow(null),
    estado: Joi.boolean(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const updateLoteSchema = Joi.object({
  body: Joi.object({
    fincaUuid: uuidRef,
    codigo: Joi.string().min(1).max(20),
    nombre: nombreLote,
    // El área bruta puede ser 0.
    area: Joi.number().min(0).precision(2),
    // Área de fumigación (≤ área bruta); null la quita.
    areaFumigacion: Joi.number().min(0).precision(2).allow(null),
    estado: Joi.boolean(),
    // Perímetro para el mapa — pares [lat, lng] (mín. 3 puntos); null lo limpia.
    perimetro: Joi.array().items(Joi.array().length(2).items(Joi.number())).min(3).allow(null),
  }).min(1),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listAreaProduccionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
  }),
});

export const createAreaProduccionSchema = Joi.object({
  body: Joi.object({
    // El área en producción puede ser 0 (lote sin producción por ahora).
    area: Joi.number().min(0).precision(2).required(),
    // Área total del lote en el momento del registro (opcional).
    areaTotal: Joi.number().min(0).precision(2).allow(null),
    // Semana a la que pertenece el valor (por defecto la actual); una anterior exige permiso.
    semanaUuid: Joi.string().guid({ version: 'uuidv4' }),
    fecha: Joi.date().raw(), // (en desuso: la fecha real de guardado la pone el servidor)
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listManejoSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({ fincaUuid: uuidParam }),
});

export const cambiarManejoSchema = Joi.object({
  body: Joi.object({ organico: Joi.boolean().required() }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

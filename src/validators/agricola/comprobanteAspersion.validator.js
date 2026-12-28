import Joi from 'joi';

const uuidParam = Joi.string().guid({ version: 'uuidv4' }).required();

export const getComprobanteAspersionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

// Aprobar (emitir): la firma de quien aprueba solo se manda la primera vez (si no tiene firma en su perfil).
export const emitirComprobanteSchema = Joi.object({
  body: Joi.object({ firma: Joi.string().max(1500000).allow(null, '') }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listComprobanteAspersionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    estado: Joi.string().valid('BORRADOR', 'EMITIDO', 'ANULADO'),
    fincaUuid: Joi.string().guid(),
    semanaUuid: Joi.string().guid(),
    search: Joi.string().allow('', null),
    fechaDesde: Joi.date().iso(),
    fechaHasta: Joi.date().iso(),
    fechaAspersionDesde: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
    fechaAspersionHasta: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
    eliminados: Joi.boolean(),
  }),
});

export const updateComprobanteAspersionSchema = Joi.object({
  body: Joi.object({
    piloto: Joi.string().trim().max(150).allow(null, ''),
    // Con dron: piloto y asistentes del listado de colaboradores.
    pilotoColaboradorUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null),
    asistentesUuids: Joi.array().items(Joi.string().guid({ version: 'uuidv4' })).max(30),
    // Aspersión con dron dividida entre equipos (2 o más): piloto, dron, hectáreas y asistentes de cada uno.
    equipos: Joi.array()
      .items(
        Joi.object({
          pilotoColaboradorUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
          aeronave: Joi.string().trim().max(150).required(),
          hectareas: Joi.number().positive().allow(null, ''),
          asistentesUuids: Joi.array().items(Joi.string().guid({ version: 'uuidv4' })).max(30).default([]),
          temperaturaInicial: Joi.number().min(-10).max(60).allow(null),
          temperaturaFinal: Joi.number().min(-10).max(60).allow(null),
          velocidadViento: Joi.number().min(0).allow(null),
          humedadRelativaFinal: Joi.number().min(0).max(100).allow(null),
          horaInicio: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
          horaFinal: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
        }),
      )
      .max(20),
    medio: Joi.string().valid('AVION', 'DRON', 'TERRESTRE').allow(null),
    hectareasAplicadas: Joi.number().positive(),
    galonesTotales: Joi.number().min(0),
    observaciones: Joi.string().allow(null, '').max(1000),
    aeronave: Joi.string().trim().max(150).allow(null, ''),
    volumenAplicacionHa: Joi.number().min(0).allow(null),
    temperaturaInicial: Joi.number().min(-10).max(60).allow(null),
    temperaturaFinal: Joi.number().min(-10).max(60).allow(null),
    velocidadViento: Joi.number().min(0).allow(null),
    humedadRelativaFinal: Joi.number().min(0).max(100).allow(null),
    horaInicio: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
    horaFinal: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
    // Datos del reporte operacional de fumigación.
    tipoEquipo: Joi.string().trim().max(150).allow(null, ''),
    alturaVuelo: Joi.string().trim().max(50).allow(null, ''),
    anchoDeposicion: Joi.number().min(0).max(1000).allow(null),
    concentracionIa: Joi.number().min(0).max(100000).allow(null),
    personaAutoriza: Joi.string().trim().max(150).allow(null, ''),
    tiempoReentrada: Joi.number().min(0).max(1000).allow(null),
    tiempoCarencia: Joi.number().min(0).max(10000).allow(null),
    manipuladores: Joi.array()
      .items(Joi.object({ manipuladorUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null), colaboradorUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null), nombre: Joi.string().trim().max(150).required(), documento: Joi.string().trim().max(30).allow(null, '') }))
      .max(20),
  }).min(1),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const anularComprobanteAspersionSchema = Joi.object({
  body: Joi.object({
    motivo: Joi.string().trim().min(5).max(500).required(),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

// Hectáreas asperjadas por colaborador (pilotos de dron y asistentes).
export const reporteHectareasSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    desde: Joi.date().iso(),
    hasta: Joi.date().iso(),
    colaboradorUuid: Joi.string().guid({ version: 'uuidv4' }),
    cargoUuid: Joi.string().guid({ version: 'uuidv4' }),
    soloEmitidos: Joi.boolean(),
  }),
});

// Un recorrido (KML) puntual del comprobante.
export const kmlComprobanteSchema = Joi.object({
  body: Joi.object({}),
  // kmlUuid: cualquier versión de UUID (los recorridos migrados del KML único se crearon con UUID() de MySQL, versión 1).
  params: Joi.object({ uuid: uuidParam, kmlUuid: Joi.string().guid().required() }),
  query: Joi.object({}),
});

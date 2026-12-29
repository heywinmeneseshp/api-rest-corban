import Joi from 'joi';

const uuidParam = Joi.string().guid({ version: 'uuidv4' }).required();
const uuidRef = Joi.string().guid({ version: 'uuidv4' });
const texto = (max) => Joi.string().trim().max(max).allow('', null);

const cuerpo = {
  tema: Joi.string().trim().max(200),
  objetivos: Joi.string().trim().max(5000).allow('', null),
  temasTratados: Joi.string().trim().max(5000).allow('', null),
  dirigidaA: texto(255),
  fecha: Joi.date().iso(),
  hora: Joi.string().pattern(/^\d{2}:\d{2}$/).allow('', null),
  duracion: texto(60),
  competencias: texto(255),
  frecuencia: texto(100),
  frecuenciaCada: Joi.number().integer().min(1).max(365).allow(null),
  frecuenciaUnidad: Joi.string().valid('DIAS', 'SEMANAS', 'MESES').allow(null, ''),
  materialDidactico: texto(255),
  entidad: texto(150),
  capacitadorNombre: texto(150),
  fincaUuid: uuidRef.allow(null, ''),
  lugarUuid: uuidRef.allow(null, ''),
  enlaces: Joi.array().items(Joi.object({ titulo: texto(200), url: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(1000).required() })).max(30),
  preguntas: Joi.array()
    .items(
      Joi.object({
        texto: Joi.string().trim().max(500).required(),
        tipo: Joi.string().valid('ABIERTA', 'OPCIONES').default('ABIERTA'),
        opciones: Joi.array().items(Joi.string().trim().max(200)).max(10).when('tipo', { is: 'OPCIONES', then: Joi.array().min(2).required() }),
        respuestaCorrecta: Joi.string().trim().max(200).allow('', null),
      }),
    )
    .max(30),
  userUuids: Joi.array().items(uuidRef).max(500),
  colaboradorUuids: Joi.array().items(uuidRef).max(500),
};

export const crearCapacitacionSchema = Joi.object({
  body: Joi.object({ ...cuerpo, tema: cuerpo.tema.required(), fecha: cuerpo.fecha.required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const actualizarCapacitacionSchema = Joi.object({
  body: Joi.object(cuerpo).min(1),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const capacitacionUuidSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const responderInvitacionSchema = Joi.object({
  body: Joi.object({ respuesta: Joi.string().valid('ACEPTADA', 'RECHAZADA').required() }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listarCapacitacionesSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    estado: Joi.string().valid('PROGRAMADA', 'ABIERTA', 'CERRADA'),
    fincaUuid: uuidRef,
    desde: Joi.date().iso(),
    hasta: Joi.date().iso(),
  }),
});

const trazosFirma = Joi.object({
  ancho: Joi.number().min(10).max(5000).required(),
  alto: Joi.number().min(10).max(5000).required(),
  trazos: Joi.array().items(Joi.array().items(Joi.array().items(Joi.number()).length(2)).min(1).max(2000)).min(1).max(200).required(),
});

// Datos que faltan en la ficha del colaborador y se piden al marcar (cédula, sexo, cargo y firma).
const datosFicha = Joi.object({
  documento: Joi.string().trim().min(3).max(30),
  sexo: Joi.string().valid('M', 'F'),
  cargo: Joi.string().trim().max(100),
  firma: trazosFirma,
});

const respuestas = Joi.array()
  .items(Joi.object({ preguntaUuid: uuidRef.required(), respuesta: Joi.string().trim().max(2000).allow('') }))
  .max(30)
  .default([]);

export const marcarCapacitacionSchema = Joi.object({
  body: Joi.object({ respuestas, datos: datosFicha }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const firmaCapacitadorSchema = Joi.object({
  body: Joi.object({
    firma: Joi.object({
      ancho: Joi.number().min(10).max(5000).required(),
      alto: Joi.number().min(10).max(5000).required(),
      trazos: Joi.array()
        .items(Joi.array().items(Joi.array().items(Joi.number()).length(2)).min(1).max(2000))
        .min(1)
        .max(200)
        .required(),
    }).required(),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const marcarBiometricoSchema = Joi.object({
  body: Joi.object({ descriptor: Joi.array().items(Joi.number()).length(128).required(), respuestas, datos: datosFicha }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

import Joi from 'joi';

const uuidParam = Joi.string().guid({ version: 'uuidv4' }).required();
const TIPOS = ['SIGATOKA_NEGRA', 'DEFOLIADOR', 'FERTILIZACION'];

export const createAspersionSchema = Joi.object({
  body: Joi.object({
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
    fecha: Joi.date().iso().required(),
    // Programación parcial: días con sus hectáreas; deben sumar las hectáreas totales y empezar en `fecha`.
    partes: Joi.array()
      .items(Joi.object({ fecha: Joi.date().iso().required(), hectareas: Joi.number().positive().required() }))
      .min(2)
      .max(15),
    // Array: el aviso permite marcar más de una casilla a la vez (Sigatoka
    // Negra + Defoliador, por ejemplo).
    tipo: Joi.array().items(Joi.string().valid(...TIPOS)).min(1).required(),
    mezclaUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
    almacenUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
    // Con qué se hace la aspersión — selección única (Avión, Dron o Terrestre).
    medio: Joi.string().valid('AVION', 'DRON', 'TERRESTRE').required(),
    // Pista de la que sale (opcional): sus correos reciben el aviso de la pista.
    pistaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
    hectareas: Joi.number().positive().required(),
    // Se sugiere sola (dosis × hectáreas) pero el operador la puede
    // corregir a mano antes de guardar — ver aspersionProgramacion.service.js.
    cantidad: Joi.number().positive(),
    // Ajuste puntual por insumo, opcional — si un artículo no viene acá,
    // esa línea nace con el valor calculado de la receta (ver
    // aspersionProgramacion.service.js#create).
    componentes: Joi.array().items(
      Joi.object({
        articuloUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
        cantidad: Joi.number().positive().required(),
        // Solo para insumos ADICIONALES (que no están en la receta): unidad en que viene la cantidad (por defecto, la del artículo).
        unidadUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
      }),
    ),
    representanteCorbanaNombre: Joi.string().trim().max(150).allow(null, ''),
    administradorFincaNombre: Joi.string().trim().max(150).allow(null, ''),
    observaciones: Joi.string().allow(null, '').max(1000),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const updateAspersionSchema = Joi.object({
  body: Joi.object({
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }),
    fecha: Joi.date().iso(),
    partes: Joi.array()
      .items(Joi.object({ fecha: Joi.date().iso().required(), hectareas: Joi.number().positive().required() }))
      .min(2)
      .max(15),
    tipo: Joi.array().items(Joi.string().valid(...TIPOS)).min(1),
    mezclaUuid: Joi.string().guid({ version: 'uuidv4' }),
    almacenUuid: Joi.string().guid({ version: 'uuidv4' }),
    medio: Joi.string().valid('AVION', 'DRON', 'TERRESTRE'),
    pistaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
    hectareas: Joi.number().positive(),
    cantidad: Joi.number().positive(),
    componentes: Joi.array().items(
      Joi.object({
        articuloUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
        cantidad: Joi.number().positive().required(),
        // Solo para insumos ADICIONALES (que no están en la receta): unidad en que viene la cantidad (por defecto, la del artículo).
        unidadUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
      }),
    ),
    representanteCorbanaNombre: Joi.string().trim().max(150).allow(null, ''),
    administradorFincaNombre: Joi.string().trim().max(150).allow(null, ''),
    observaciones: Joi.string().allow(null, '').max(1000),
  }).min(1),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const revertirEjecucionSchema = Joi.object({
  body: Joi.object({ motivo: Joi.string().trim().min(3).max(300).required() }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const reprogramarAspersionSchema = Joi.object({
  body: Joi.object({
    fecha: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    motivo: Joi.string().trim().max(300).allow('', null),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

// Solo Administrador: pasar a Ejecutada sin descontar inventario.
export const marcarEjecutadaSchema = Joi.object({
  body: Joi.object({ fechaEjecucion: Joi.date().iso().allow(null, '') }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const getAspersionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listAspersionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }),
    semanaUuid: Joi.string().guid({ version: 'uuidv4' }),
    mezclaUuid: Joi.string().guid({ version: 'uuidv4' }),
    estado: Joi.string().valid('PROGRAMADA', 'REVISADA', 'ENVIADA', 'EJECUTADA', 'CANCELADA'),
    tipo: Joi.string().valid(...TIPOS),
    fechaDesde: Joi.date().iso(),
    fechaHasta: Joi.date().iso(),
    search: Joi.string().allow('', null),
    // Orden por fecha: 'desc' (más reciente primero, por defecto) o 'asc' (más antigua primero).
    orden: Joi.string().valid('asc', 'desc'),
  }),
});

export const ejecutarAspersionSchema = Joi.object({
  body: Joi.object({
    // true solo en el reenvío tras confirmar la advertencia de stock
    // insuficiente (ver aspersionProgramacion.service.js#ejecutar).
    forzarSaldoNegativo: Joi.boolean().default(false),
    // Insumos agregados en campo al ejecutar (no están en la receta): se suman como adicionales y se descuentan.
    insumosAdicionales: Joi.array()
      .items(
        Joi.object({
          articuloUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
          cantidad: Joi.number().positive().required(),
          unidadUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
        }),
      )
      .max(20)
      .default([]),
    // Datos del modal de ejecutar: con ellos se crea el comprobante de
    // aplicación en borrador (ver comprobanteAspersion.service.js). Todo
    // opcional — se pueden completar después en el comprobante.
    comprobante: Joi.object({
      piloto: Joi.string().trim().max(150).allow(null, ''),
      // Con dron: piloto (cargo «Piloto de Dron») y asistentes del listado de colaboradores.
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
      hectareasAplicadas: Joi.number().positive(),
      galonesTotales: Joi.number().min(0),
      observaciones: Joi.string().allow(null, '').max(1000),
      // Datos de la aplicación (todos opcionales): aeronave, volumen por
      // hectárea (gal/ha), clima y horario (HH:MM).
      // Ejecución parcial: fecha en que se hará la parte restante (por defecto, el día siguiente).
      fechaParteRestante: Joi.date().iso(),
      // Ejecución parcial: true = hoy se prepara y descuenta toda la mezcla (la parte restante no descuenta).
      prepararTodo: Joi.boolean(),
      // Cantidades modificadas al ejecutar, en la unidad de la fila. En parcial "solo hoy" son las de hoy; si no, las de toda la mezcla.
      cantidadesAjustadas: Joi.array()
        .items(Joi.object({ componenteUuid: Joi.string().guid({ version: 'uuidv4' }).required(), cantidad: Joi.number().positive().required() }))
        .max(50),
      // Esta aspersión es del mismo ciclo que otra de la MISMA finca (aplicación en varios días).
      cicloConAspersionUuid: Joi.string().guid({ version: 'uuidv4' }),
      aeronave: Joi.string().trim().max(150).allow(null, ''),
      volumenAplicacionHa: Joi.number().min(0).allow(null),
      temperaturaInicial: Joi.number().min(-10).max(60).allow(null),
      temperaturaFinal: Joi.number().min(-10).max(60).allow(null),
      velocidadViento: Joi.number().min(0).allow(null),
      humedadRelativaFinal: Joi.number().min(0).max(100).allow(null),
      horaInicio: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
      horaFinal: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow(null, ''),
    }),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const actualizarComponenteAspersionSchema = Joi.object({
  body: Joi.object({
    cantidad: Joi.number().positive().required(),
  }),
  params: Joi.object({ uuid: uuidParam, componenteUuid: Joi.string().guid({ version: 'uuidv4' }).required() }),
  query: Joi.object({}),
});

export const unirCicloSchema = Joi.object({
  body: Joi.object({ aspersionUuid: Joi.string().guid({ version: 'uuidv4' }).required() }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const listUsuariosFincaSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ fincaUuid: uuidParam }),
  query: Joi.object({}),
});

export const enviarCorreoAspersionSchema = Joi.object({
  body: Joi.object({
    // multipart/form-data: llega como string, separado por comas.
    // Puede venir vacío: una aspersión sin destinatarios de finca igual se
    // envía a los correos de su pista (ver enviarCorreo en el servicio).
    destinatarios: Joi.string().trim().allow('').default(''),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

// ─── Dron: preparar / verificar el sello (multipart: los campos llegan como texto) ───
export const prepararAspersionSchema = Joi.object({
  body: Joi.object({
    serial: Joi.string().trim().min(1).max(100).required(),
    fechaSello: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    horaSello: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
    forzarSaldoNegativo: Joi.boolean().truthy('true').falsy('false').default(false),
    // JSON: [{ lat, lng, precision, capturadaEn }] por foto, en el mismo orden (se estampa en la foto).
    metaFotos: Joi.string().max(4000).allow('', null),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const verificarSelloSchema = Joi.object({
  body: Joi.object({
    resultado: Joi.string().valid('NORMAL', 'NOVEDAD').required(),
    uuid: Joi.string().guid({ version: 'uuidv4' }).allow('', null),
    observacion: Joi.string().trim().max(1000).allow('', null),
    metaFotos: Joi.string().max(4000).allow('', null),
  }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const resolverNovedadSchema = Joi.object({
  body: Joi.object({ resolucion: Joi.string().trim().min(3).max(1000).required() }),
  params: Joi.object({ uuid: uuidParam }),
  query: Joi.object({}),
});

export const fotoSelloSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ fotoUuid: uuidParam }),
  query: Joi.object({ i: Joi.number().integer().min(0).max(2).default(0) }),
});

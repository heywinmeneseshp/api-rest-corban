import Joi from 'joi';

const querySchema = Joi.object({
  fincaUuids: Joi.string(), // CSV de uuids; vacío = todas las fincas permitidas
  semanaInicioUuid: Joi.string().guid({ version: 'uuidv4' }),
  semanas: Joi.number().integer().min(1).max(53).default(8), // hasta un año calendario completo
  pctNoCosechado: Joi.number().min(0).max(0.9),
  // Simulación: pronostica como si hoy fuera esta fecha (pasada) y compara con lo que realmente ocurrió. Ignora semanaInicioUuid.
  ratioPasadas: Joi.number().integer().min(0).max(156),
  ratioFuturas: Joi.number().integer().min(0).max(53),
  simularDesde: Joi.string().isoDate(),
});

export const getPronosticoSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: querySchema,
});

export const exportarPronosticoSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: querySchema,
});

// Ratio editado a mano: con ratio null se quita la edición.
export const guardarRatioManualSchema = Joi.object({
  body: Joi.object({
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
    semanaCodigo: Joi.string().pattern(/^S\d{1,2}-\d{4}$/).required(),
    ratio: Joi.number().min(0).max(5).allow(null).required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

// Patrón de corte para estimar: % por edad (8 a 12) que suman 100; con porcentajes null se vuelve al promedio de las liquidadas.
const pct = Joi.number().min(0).max(100).required();
export const guardarPatronManualSchema = Joi.object({
  body: Joi.object({
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
    porcentajes: Joi.object({ 8: pct, 9: pct, 10: pct, 11: pct, 12: pct }).allow(null).required(),
    aprovechamiento: Joi.number().min(1).max(100).allow(null, ''),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

// Envío por correo de la proyección: los filtros van en la query (los mismos de /exportar).
// Resumen de Cajas por producto que se guarda con la versión: { [semanaCodigo]: { total, porProducto: { [uuid]: cajas } } }.
const resumenProductos = Joi.object()
  .pattern(
    Joi.string().pattern(/^S\d{1,2}-\d{4}$/),
    Joi.object({ total: Joi.number().min(0).required(), porProducto: Joi.object().pattern(Joi.string().guid(), Joi.number().allow(null)).required() }),
  )
  .allow(null);
export const guardarVersionSchema = Joi.object({
  body: Joi.object({ nombre: Joi.string().trim().max(120).allow('', null), productos: resumenProductos }),
  params: Joi.object({}),
  query: querySchema,
});
export const ajusteProductoSchema = Joi.object({
  body: Joi.object({
    semanaCodigo: Joi.string().pattern(/^S\d{1,2}-\d{4}$/).required(),
    productoUuid: Joi.string().guid().required(),
    cajas: Joi.number().min(0).max(1000000).allow(null).required(),
    cajasAntes: Joi.number().min(0).max(1000000).allow(null),
    origen: Joi.string().valid('MANUAL', 'VERSION'),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const abreviaturaProductoSchema = Joi.object({
  body: Joi.object({ productoUuid: Joi.string().guid().required(), abreviatura: Joi.string().trim().max(20).allow('', null).required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const asignarTransportadoraSchema = Joi.object({
  body: Joi.object({ fincaUuid: Joi.string().guid().required(), transportadoraUuid: Joi.string().guid().allow(null, '').required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const correosTransportadoraSchema = Joi.object({
  body: Joi.object({ transportadoraUuid: Joi.string().guid().required(), correos: Joi.array().items(Joi.string().trim().max(150)).max(20).required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const enviarTransportadorasSchema = Joi.object({
  body: Joi.object({
    envios: Joi.array()
      .items(Joi.object({ transportadoraUuid: Joi.string().guid().required(), adjunto: Joi.object({ nombre: Joi.string().max(200).required(), base64: Joi.string().required() }).required() }))
      .min(1)
      .max(50)
      .required(),
    copia: Joi.array().items(Joi.string().trim().max(150)).max(50).default([]),
    mensaje: Joi.string().trim().max(2000).allow('', null),
    semana: Joi.string().trim().max(20).allow('', null),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const configEnvioTransportadorasSchema = Joi.object({
  body: Joi.object({
    copia: Joi.array().items(Joi.string().trim().max(150)).max(50).default([]),
    excluidas: Joi.array().items(Joi.string().guid()).max(100).default([]),
    mensaje: Joi.string().max(2000).allow('', null),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const corregirProductoFincaSchema = Joi.object({
  body: Joi.object({ fincaUuid: Joi.string().guid().required(), productoUuid: Joi.string().guid().required(), permitido: Joi.boolean().allow(null).required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const historialAjusteSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({ semanaCodigo: Joi.string().pattern(/^S\d{1,2}-\d{4}$/).required(), productoUuid: Joi.string().guid().required() }),
});
const correos = Joi.array().items(Joi.string().trim().email()).min(1).max(50);
export const enviarPronosticoSchema = Joi.object({
  body: Joi.object({
    destinatarios: correos.required(),
    mensaje: Joi.string().trim().max(2000).allow('', null),
    // Excel armado en la web (p. ej. cajas por producto) para enviar en vez del general.
    nombre: Joi.string().trim().max(120).allow('', null),
    productos: resumenProductos,
    adjunto: Joi.object({ nombre: Joi.string().trim().pattern(/\.xlsx$/).max(200).required(), base64: Joi.string().base64().max(6000000).required() }).allow(null),
  }),
  params: Joi.object({}),
  query: querySchema,
});
export const destinatariosEnvioSchema = Joi.object({
  body: Joi.object({ destinatarios: Joi.array().items(Joi.string().trim().email()).max(50).required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});

// Cajas adicionales a mano: con cajas null (o 0) se quitan.
export const guardarCajasAdicionalesSchema = Joi.object({
  body: Joi.object({
    fincaUuid: Joi.string().guid({ version: 'uuidv4' }).allow(null, ''),
    semanaCodigo: Joi.string().pattern(/^S\d{1,2}-\d{4}$/).required(),
    cajas: Joi.number().min(0).max(10000000).allow(null).required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

// Reparto por producto de la proyección semanal (las reglas se validan en el servicio, igual que en los escenarios anuales).
export const guardarProductosSemanalSchema = Joi.object({
  body: Joi.object({
    productos: Joi.array()
      .items(
        Joi.object({
          productoUuid: Joi.string().guid({ version: 'uuidv4' }).required(),
          modo: Joi.string().valid('PORCENTAJE', 'RESTO', 'CONTENEDORES', 'FINCA', 'MANUAL').default('PORCENTAJE'),
          porcentaje: Joi.number().min(0).max(100).allow(null),
          contenedores: Joi.number().min(0).allow(null),
          cajasContenedor: Joi.number().min(0).allow(null),
          cadaSemanas: Joi.number().integer().min(1).max(52).default(1),
          desdeSemana: Joi.number().integer().min(1).max(53).default(1),
          fincaUuids: Joi.array().items(Joi.string().guid({ version: 'uuidv4' })).default([]),

          semanasManual: Joi.object().pattern(Joi.string().pattern(/^\d{1,2}$/), Joi.number().min(0).max(1000)).allow(null),
        }),
      )
      .max(50)
      .required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

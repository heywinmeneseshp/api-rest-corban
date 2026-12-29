import Joi from 'joi';

const uuidRef = Joi.string().guid({ version: 'uuidv4' });
// Vector facial: 128 números calculados en el dispositivo (no es una foto).
const descriptor = Joi.array().items(Joi.number()).length(128);

export const enrolarRostroSchema = Joi.object({
  body: Joi.object({
    muestras: Joi.array()
      .items(Joi.object({ pose: Joi.string().max(20).allow('', null), descriptor: descriptor.required() }))
      .min(1)
      .max(8)
      .required(),
    consentimiento: Joi.boolean().default(false),
    reforzar: Joi.boolean().default(false),
  }),
  params: Joi.object({ colaboradorUuid: uuidRef.required() }),
  query: Joi.object({}),
});

export const borrarRostroSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ colaboradorUuid: uuidRef.required() }),
  query: Joi.object({}),
});

export const descriptoresRostroSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ colaboradorUuid: uuidRef.required() }),
  query: Joi.object({}),
});

export const rostrosEstadoSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({ fincaUuid: uuidRef, modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL') }),
});

export const probarRostroSchema = Joi.object({
  body: Joi.object({ fincaUuid: uuidRef, descriptor: descriptor.required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});

// Una marcación por elemento. El uuid lo genera el móvil (idempotencia ante reenvíos de la cola offline).
export const registrarMarcacionesSchema = Joi.object({
  body: Joi.object({
    marcaciones: Joi.array()
      .items(
        Joi.object({
          uuid: uuidRef.required(),
          // Dónde marcó: una finca o un lugar de asistencia (oficina...). Las versiones anteriores de la app solo mandan finca.
          fincaUuid: uuidRef.allow(null),
          lugarUuid: uuidRef.allow(null),
          tipo: Joi.string().valid('ENTRADA', 'SALIDA', 'AUTO').required(), // AUTO: el servidor decide según la última marcación
          fechaHora: Joi.date().iso().required(),
          lat: Joi.number().min(-90).max(90).allow(null),
          lng: Joi.number().min(-180).max(180).allow(null),
          descriptor: descriptor.required(),
          // Salida sin entrada previa: solo se registra si la persona confirmó que sí quiere marcarla.
          confirmarSinEntrada: Joi.boolean().default(false),
        }).or('fincaUuid', 'lugarUuid'),
      )
      .min(1)
      .max(200)
      .required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const listarAsistenciaSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(200),
    fincaUuid: uuidRef,
    modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL'),
    lugarUuid: uuidRef,
    colaboradorUuid: uuidRef,
    search: Joi.string().allow('').max(150),
    alerta: Joi.string().valid('FUERA', 'SIN_GPS').allow(''),
    tipo: Joi.string().valid('ENTRADA', 'SALIDA'),
    desde: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
    hasta: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

export const jornadasAsistenciaSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(200),
    fincaUuid: uuidRef,
    modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL'),
    lugarUuid: uuidRef,
    colaboradorUuid: uuidRef,
    search: Joi.string().allow('').max(150),
    alerta: Joi.string().valid('FUERA', 'SIN_GPS').allow(''),
    desde: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
    hasta: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

const camposLugar = {
  nombre: Joi.string().trim().min(2).max(120),
  tipo: Joi.string().valid('OFICINA', 'PLANTA', 'BODEGA', 'OTRO'),
  direccion: Joi.string().trim().max(200).allow('', null),
  lat: Joi.number().min(-90).max(90).allow(null),
  lng: Joi.number().min(-180).max(180).allow(null),
  radioMetros: Joi.number().integer().min(10).max(5000),
  estado: Joi.boolean(),
};

export const listarLugaresSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({ activos: Joi.boolean() }),
});

export const crearLugarSchema = Joi.object({
  body: Joi.object({ ...camposLugar, nombre: camposLugar.nombre.required() }),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const actualizarLugarSchema = Joi.object({
  body: Joi.object(camposLugar).min(1),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});

export const eliminarLugarSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});

export const resolverSolicitudRostroSchema = Joi.object({
  body: Joi.object({ nota: Joi.string().trim().max(300).allow('', null) }),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});

const horaHHMM = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/);
export const marcacionManualSchema = Joi.object({
  body: Joi.object({
    colaboradorUuid: uuidRef.required(),
    fecha: Joi.date().iso().required(),
    entrada: horaHHMM.allow('', null),
    salida: horaHHMM.allow('', null),
    motivo: Joi.string().trim().min(3).max(255).required(),
  }).or('entrada', 'salida'),
  params: Joi.object({}),
  query: Joi.object({}),
});

export const eliminarMarcacionSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});

// ─── Novedades ───
const TIPOS_NOVEDAD = ['VACACIONES', 'COMPENSATORIO_GANADO', 'COMPENSATORIO_TOMADO', 'INCAPACIDAD', 'PERMISO_REMUNERADO', 'PERMISO_NO_REMUNERADO', 'LICENCIA', 'CALAMIDAD', 'COMPENSACION_VACACIONES'];
const datosNovedad = {
  tipo: Joi.string().valid(...TIPOS_NOVEDAD),
  fechaDesde: Joi.date().iso(),
  fechaHasta: Joi.date().iso(),
  horas: Joi.number().positive().max(10000).allow(null),
  dias: Joi.number().positive().max(1000).allow(null),
  referencia: Joi.string().max(100).allow('', null),
  observaciones: Joi.string().max(1000).allow('', null),
};
export const listarNovedadesSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().allow('').max(150),
    tipo: Joi.string().valid(...TIPOS_NOVEDAD).allow(''),
    desde: Joi.date().iso().allow(''),
    hasta: Joi.date().iso().allow(''),
    modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL'),
  }),
});
export const crearNovedadSchema = Joi.object({
  body: Joi.object({
    ...datosNovedad,
    colaboradorUuid: uuidRef.required(),
    tipo: datosNovedad.tipo.required(),
    fechaDesde: datosNovedad.fechaDesde.required(),
    fechaHasta: datosNovedad.fechaHasta.required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});
export const actualizarNovedadSchema = Joi.object({
  body: Joi.object(datosNovedad).min(1),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});
export const novedadUuidSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ uuid: uuidRef.required() }),
  query: Joi.object({}),
});
export const saldoNovedadSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({ colaboradorUuid: uuidRef.required() }),
  query: Joi.object({
    desde: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(''),
    hasta: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(''),
    excluirUuid: uuidRef.allow(''),
  }),
});

// Informe semanal (semanaUuid) o mensual (anio + mes) de asistencia.
export const informeAsistenciaSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    periodo: Joi.string().valid('semana', 'mes').required(),
    semanaUuid: uuidRef,
    anio: Joi.number().integer().min(2020).max(2100),
    mes: Joi.number().integer().min(1).max(12),
    fincaUuid: uuidRef,
    lugarUuid: uuidRef,
    colaboradorUuid: uuidRef,
    modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL'),
    search: Joi.string().allow('').max(150),
  }),
});

export const listarDiasLaboralesSchema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({ modulo: Joi.string().valid('GENERAL', 'SANIDAD_VEGETAL'), search: Joi.string().allow('').max(150) }),
});

// Días laborales (lunes→domingo, '1'/'0') y si marca asistencia, para varios colaboradores a la vez.
export const configurarDiasLaboralesSchema = Joi.object({
  params: Joi.object({}),
  query: Joi.object({}),
  body: Joi.object({
    colaboradorUuids: Joi.array().items(Joi.string().guid()).min(1).max(2000).required(),
    diasLaborales: Joi.string().pattern(/^[01]{7}$/).allow(null),
    horario: Joi.array().items(Joi.number().min(0).max(24)).length(7).allow(null),
    marcaAsistencia: Joi.boolean(),
  }).or('diasLaborales', 'horario', 'marcaAsistencia'),
});

export const guardarHorarioSitioSchema = Joi.object({
  params: Joi.object({}),
  query: Joi.object({}),
  body: Joi.object({
    tipo: Joi.string().valid('FINCA', 'LUGAR').required(),
    uuid: Joi.string().guid().required(),
    horario: Joi.array().items(Joi.number().min(0).max(24)).length(7).allow(null).required(),
  }),
});

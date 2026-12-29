import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Capacitaciones (Colaboradores): ver la migración 20261231000058-capacitaciones.cjs.
export const ESTADOS_CAPACITACION = ['PROGRAMADA', 'ABIERTA', 'CERRADA'];

const auditoria = {
  createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
};

export class Capacitacion extends Model {}
Capacitacion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    tema: { type: DataTypes.STRING(200), allowNull: false },
    objetivos: { type: DataTypes.TEXT, allowNull: true },
    temasTratados: { type: DataTypes.TEXT, allowNull: true, field: 'temas_tratados' },
    dirigidaA: { type: DataTypes.STRING(255), allowNull: true, field: 'dirigida_a' },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    hora: { type: DataTypes.STRING(5), allowNull: true },
    duracion: { type: DataTypes.STRING(60), allowNull: true },
    competencias: { type: DataTypes.STRING(255), allowNull: true },
    frecuencia: { type: DataTypes.STRING(100), allowNull: true },
    // Programación: cada N días/semanas/meses (null = única vez). Al cerrarla se crea la siguiente (origenId = la anterior).
    frecuenciaCada: { type: DataTypes.INTEGER, allowNull: true, field: 'frecuencia_cada' },
    frecuenciaUnidad: { type: DataTypes.ENUM('DIAS', 'SEMANAS', 'MESES'), allowNull: true, field: 'frecuencia_unidad' },
    origenId: { type: DataTypes.INTEGER, allowNull: true, field: 'origen_id' },
    // Firma del capacitador dibujada en App Finca: { ancho, alto, trazos: [[[x, y], ...], ...] }.
    firmaCapacitador: { type: DataTypes.JSON, allowNull: true, field: 'firma_capacitador' },
    firmaCapacitadorEn: { type: DataTypes.DATE, allowNull: true, field: 'firma_capacitador_en' },
    firmaCapacitadorPor: { type: DataTypes.INTEGER, allowNull: true, field: 'firma_capacitador_por' },
    materialDidactico: { type: DataTypes.STRING(255), allowNull: true, field: 'material_didactico' },
    entidad: { type: DataTypes.STRING(150), allowNull: true },
    capacitadorNombre: { type: DataTypes.STRING(150), allowNull: true, field: 'capacitador_nombre' },
    fincaId: { type: DataTypes.INTEGER, allowNull: true, field: 'finca_id' },
    lugarId: { type: DataTypes.INTEGER, allowNull: true, field: 'lugar_id' },
    estado: { type: DataTypes.ENUM(...ESTADOS_CAPACITACION), allowNull: false, defaultValue: 'PROGRAMADA' },
    habilitadaEn: { type: DataTypes.DATE, allowNull: true, field: 'habilitada_en' },
    cerradaEn: { type: DataTypes.DATE, allowNull: true, field: 'cerrada_en' },
    ...auditoria,
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'Capacitacion', tableName: 'capacitaciones', underscored: true, paranoid: true },
);

export class CapacitacionEnlace extends Model {}
CapacitacionEnlace.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    capacitacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'capacitacion_id' },
    titulo: { type: DataTypes.STRING(200), allowNull: true },
    url: { type: DataTypes.STRING(1000), allowNull: false },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...auditoria,
  },
  { sequelize, modelName: 'CapacitacionEnlace', tableName: 'capacitacion_enlaces', underscored: true },
);

export class CapacitacionPregunta extends Model {}
CapacitacionPregunta.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    capacitacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'capacitacion_id' },
    texto: { type: DataTypes.STRING(500), allowNull: false },
    tipo: { type: DataTypes.ENUM('ABIERTA', 'OPCIONES'), allowNull: false, defaultValue: 'ABIERTA' },
    opciones: { type: DataTypes.JSON, allowNull: true },
    // Respuesta correcta (solo preguntas de opciones; null = no se califica).
    respuestaCorrecta: { type: DataTypes.STRING(200), allowNull: true, field: 'respuesta_correcta' },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...auditoria,
  },
  { sequelize, modelName: 'CapacitacionPregunta', tableName: 'capacitacion_preguntas', underscored: true },
);

export class CapacitacionInvitado extends Model {}
CapacitacionInvitado.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    capacitacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'capacitacion_id' },
    userId: { type: DataTypes.INTEGER, allowNull: true, field: 'user_id' },
    colaboradorId: { type: DataTypes.INTEGER, allowNull: true, field: 'colaborador_id' },
    asistioEn: { type: DataTypes.DATE, allowNull: true, field: 'asistio_en' },
    metodo: { type: DataTypes.ENUM('APP', 'BIOMETRICO'), allowNull: true },
    registradoPor: { type: DataTypes.INTEGER, allowNull: true, field: 'registrado_por' },
    distancia: { type: DataTypes.DECIMAL(8, 4), allowNull: true },
    // Calificación: aciertos de las preguntas calificables.
    aciertos: { type: DataTypes.INTEGER, allowNull: true },
    calificables: { type: DataTypes.INTEGER, allowNull: true },
    // Respuesta a la invitación (campana de la web).
    respuesta: { type: DataTypes.ENUM('ACEPTADA', 'RECHAZADA'), allowNull: true },
    respondidaEn: { type: DataTypes.DATE, allowNull: true, field: 'respondida_en' },
    ...auditoria,
  },
  { sequelize, modelName: 'CapacitacionInvitado', tableName: 'capacitacion_invitados', underscored: true },
);

export class CapacitacionRespuesta extends Model {}
CapacitacionRespuesta.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    invitadoId: { type: DataTypes.INTEGER, allowNull: false, field: 'invitado_id' },
    preguntaId: { type: DataTypes.INTEGER, allowNull: false, field: 'pregunta_id' },
    respuesta: { type: DataTypes.TEXT, allowNull: false },
    correcta: { type: DataTypes.BOOLEAN, allowNull: true },
    ...auditoria,
  },
  { sequelize, modelName: 'CapacitacionRespuesta', tableName: 'capacitacion_respuestas', underscored: true },
);

export default Capacitacion;

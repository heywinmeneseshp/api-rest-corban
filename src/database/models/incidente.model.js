import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

const { INTEGER, UUID, UUIDV4, STRING, TEXT, BOOLEAN, DATE, DATEONLY } = DataTypes;
const base = () => ({
  id: { type: INTEGER, autoIncrement: true, primaryKey: true },
  uuid: { type: UUID, defaultValue: UUIDV4, allowNull: false, unique: true },
});

// Incidente o accidente: reporte, investigación (causas y conclusión) y cierre.
export class Incidente extends Model {}
Incidente.init(
  {
    ...base(),
    numero: { type: INTEGER, allowNull: false },
    tipo: { type: STRING(20), allowNull: false },
    gravedad: { type: STRING(10), allowNull: false },
    fecha: { type: DATEONLY, allowNull: false },
    hora: { type: STRING(5) },
    // Dónde ocurrió (texto libre).
    lugar: { type: STRING(200) },
    // Destino: finca o lugar al que se envía para que lo gestionen allá (a lo sumo uno de los dos).
    fincaId: { type: INTEGER, field: 'finca_id' },
    lugarId: { type: INTEGER, field: 'lugar_id' },
    titulo: { type: STRING(200), allowNull: false },
    descripcion: { type: TEXT, allowNull: false },
    personas: { type: TEXT },
    hayLesionados: { type: BOOLEAN, allowNull: false, defaultValue: false, field: 'hay_lesionados' },
    // Dato reservado: solo lo ven quien reportó, quien investiga y quien gestiona.
    lesionados: { type: TEXT },
    danos: { type: TEXT },
    atencionInmediata: { type: TEXT, field: 'atencion_inmediata' },
    equipoId: { type: INTEGER, field: 'equipo_id' },
    // Quien reporta indica que el equipo no puede operar (el cambio en Equipos lo aplica quien tiene permiso).
    equipoFueraServicio: { type: BOOLEAN, allowNull: false, defaultValue: false, field: 'equipo_fuera_servicio' },
    ordenId: { type: INTEGER, field: 'orden_id' },
    estado: { type: STRING(20), allowNull: false, defaultValue: 'REPORTADO' },
    responsableId: { type: INTEGER, field: 'responsable_id' },
    causaPreliminar: { type: TEXT, field: 'causa_preliminar' },
    causaDefinitiva: { type: TEXT, field: 'causa_definitiva' },
    conclusion: { type: TEXT },
    usuarioId: { type: INTEGER, allowNull: false, field: 'usuario_id' },
    cerradoEn: { type: DATE, field: 'cerrado_en' },
    cerradoPorId: { type: INTEGER, field: 'cerrado_por_id' },
    createdBy: { type: INTEGER, field: 'created_by' },
    updatedBy: { type: INTEGER, field: 'updated_by' },
    deletedBy: { type: INTEGER, field: 'deleted_by' },
  },
  { sequelize, modelName: 'Incidente', tableName: 'incidentes', underscored: true, paranoid: true },
);

export class IncidenteAccion extends Model {}
IncidenteAccion.init(
  {
    ...base(),
    incidenteId: { type: INTEGER, allowNull: false, field: 'incidente_id' },
    descripcion: { type: STRING(1000), allowNull: false },
    responsableId: { type: INTEGER, field: 'responsable_id' },
    responsableExterno: { type: STRING(150), field: 'responsable_externo' },
    fechaLimite: { type: DATEONLY, field: 'fecha_limite' },
    estado: { type: STRING(12), allowNull: false, defaultValue: 'PENDIENTE' },
    observacion: { type: STRING(1000) },
    cumplidaEn: { type: DATE, field: 'cumplida_en' },
    cumplidaPorId: { type: INTEGER, field: 'cumplida_por_id' },
    createdBy: { type: INTEGER, field: 'created_by' },
  },
  { sequelize, modelName: 'IncidenteAccion', tableName: 'incidente_acciones', underscored: true },
);

// Usuario en copia: ve el incidente y recibe el aviso.
export class IncidenteCopia extends Model {}
IncidenteCopia.init(
  {
    id: base().id,
    incidenteId: { type: INTEGER, allowNull: false, field: 'incidente_id' },
    userId: { type: INTEGER, allowNull: false, field: 'user_id' },
  },
  { sequelize, modelName: 'IncidenteCopia', tableName: 'incidente_copias', underscored: true },
);

export class IncidenteAdjunto extends Model {}
IncidenteAdjunto.init(
  {
    ...base(),
    incidenteId: { type: INTEGER, allowNull: false, field: 'incidente_id' },
    idDrive: { type: STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: STRING(500), field: 'url_drive' },
    nombreOriginal: { type: STRING(255), field: 'nombre_original' },
    mime: { type: STRING(150) },
    createdBy: { type: INTEGER, field: 'created_by' },
  },
  { sequelize, modelName: 'IncidenteAdjunto', tableName: 'incidente_adjuntos', underscored: true },
);

import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// PQRS: petición, queja, reclamo o sugerencia de un usuario. ABIERTA → EN_PROCESO → CERRADA.
export class Pqr extends Model {}

Pqr.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    numero: { type: DataTypes.INTEGER, allowNull: false },
    tipo: { type: DataTypes.STRING(20), allowNull: false },
    asunto: { type: DataTypes.STRING(200), allowNull: false },
    descripcion: { type: DataTypes.TEXT, allowNull: false },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ABIERTA' },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false, field: 'usuario_id' },
    cerradaEn: { type: DataTypes.DATE, allowNull: true, field: 'cerrada_en' },
    // Último cambio de una persona (mensaje, complemento, copias o estado): las demás la ven «con novedades».
    actualizadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'actualizado_por_id' },
    actualizadoEn: { type: DataTypes.DATE, allowNull: true, field: 'actualizado_en' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'Pqr', tableName: 'pqrs', underscored: true, timestamps: true, paranoid: true },
);

export class PqrMensaje extends Model {}

PqrMensaje.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    pqrId: { type: DataTypes.INTEGER, allowNull: false, field: 'pqr_id' },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false, field: 'usuario_id' },
    mensaje: { type: DataTypes.TEXT, allowNull: false },
    // true = lo escribió alguien que gestiona PQRS (respuesta); false = el usuario que la envió.
    esRespuesta: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'es_respuesta' },
  },
  { sequelize, modelName: 'PqrMensaje', tableName: 'pqr_mensajes', underscored: true, timestamps: true },
);

// Soporte (archivo en Drive) de la PQRS (mensajeId null) o de un mensaje de la conversación.
export class PqrAdjunto extends Model {}

PqrAdjunto.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    pqrId: { type: DataTypes.INTEGER, allowNull: false, field: 'pqr_id' },
    mensajeId: { type: DataTypes.INTEGER, allowNull: true, field: 'mensaje_id' },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: DataTypes.STRING(500), allowNull: true, field: 'url_drive' },
    nombreOriginal: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_original' },
    mime: { type: DataTypes.STRING(100), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'PqrAdjunto', tableName: 'pqr_adjuntos', underscored: true, timestamps: true },
);

// Usuario en copia: ve la PQRS y escribe en el turno de quien la envió.
export class PqrCopia extends Model {}

PqrCopia.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    pqrId: { type: DataTypes.INTEGER, allowNull: false, field: 'pqr_id' },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false, field: 'usuario_id' },
    agregadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'agregado_por_id' },
  },
  { sequelize, modelName: 'PqrCopia', tableName: 'pqr_copias', underscored: true, timestamps: true },
);

export default Pqr;

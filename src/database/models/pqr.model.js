import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// PQR: petición, queja, reclamo o sugerencia de un usuario. ABIERTA → EN_PROCESO → CERRADA.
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
    // true = lo escribió alguien que gestiona PQR (respuesta); false = el usuario que la envió.
    esRespuesta: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'es_respuesta' },
  },
  { sequelize, modelName: 'PqrMensaje', tableName: 'pqr_mensajes', underscored: true, timestamps: true },
);

export default Pqr;

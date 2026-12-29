import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Archivo de soporte de una novedad de asistencia (guardado en Google Drive).
export class AsistenciaNovedadSoporte extends Model {}

AsistenciaNovedadSoporte.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    novedadId: { type: DataTypes.INTEGER, allowNull: false, field: 'novedad_id' },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    nombreOriginal: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_original' },
    mime: { type: DataTypes.STRING(120), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'AsistenciaNovedadSoporte', tableName: 'asistencia_novedad_soportes', underscored: true },
);

export default AsistenciaNovedadSoporte;

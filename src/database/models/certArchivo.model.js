import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertArchivo extends Model {}

CertArchivo.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    entidad: { type: DataTypes.STRING(20), allowNull: false },
    entidadId: { type: DataTypes.INTEGER, allowNull: false, field: 'entidad_id' },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: DataTypes.STRING(500), allowNull: true, field: 'url_drive' },
    nombreOriginal: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_original' },
    mime: { type: DataTypes.STRING(100), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'CertArchivo', tableName: 'cert_archivos', underscored: true, timestamps: true },
);

export default CertArchivo;

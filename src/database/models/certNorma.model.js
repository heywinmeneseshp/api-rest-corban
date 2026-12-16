import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertNorma extends Model {}

CertNorma.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    entidad: { type: DataTypes.STRING(150), allowNull: true },
    descripcion: { type: DataTypes.STRING(500), allowNull: true },
    diasAlerta: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60, field: 'dias_alerta' },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CertNorma', tableName: 'cert_normas', underscored: true, timestamps: true, paranoid: true },
);

export default CertNorma;

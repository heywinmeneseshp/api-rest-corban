import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertChecklistItem extends Model {}

CertChecklistItem.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    normaId: { type: DataTypes.INTEGER, allowNull: false, field: 'norma_id' },
    codigo: { type: DataTypes.STRING(30), allowNull: true },
    requisito: { type: DataTypes.STRING(500), allowNull: false },
    nivel: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'MENOR' },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CertChecklistItem', tableName: 'cert_checklist_items', underscored: true, timestamps: true, paranoid: true },
);

export default CertChecklistItem;

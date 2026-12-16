import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertAuditoria extends Model {}

CertAuditoria.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    normaId: { type: DataTypes.INTEGER, allowNull: false, field: 'norma_id' },
    fincaId: { type: DataTypes.INTEGER, allowNull: false, field: 'finca_id' },
    tipo: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'INTERNA' },
    fechaProgramada: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_programada' },
    fechaRealizada: { type: DataTypes.DATEONLY, allowNull: true, field: 'fecha_realizada' },
    auditor: { type: DataTypes.STRING(150), allowNull: true },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PROGRAMADA' },
    resultado: { type: DataTypes.STRING(500), allowNull: true },
    puntaje: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CertAuditoria', tableName: 'cert_auditorias', underscored: true, timestamps: true, paranoid: true },
);

export default CertAuditoria;

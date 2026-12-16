import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertCertificado extends Model {}

CertCertificado.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    normaId: { type: DataTypes.INTEGER, allowNull: false, field: 'norma_id' },
    fincaId: { type: DataTypes.INTEGER, allowNull: false, field: 'finca_id' },
    numero: { type: DataTypes.STRING(80), allowNull: true },
    enteCertificador: { type: DataTypes.STRING(150), allowNull: true, field: 'ente_certificador' },
    fechaEmision: { type: DataTypes.DATEONLY, allowNull: true, field: 'fecha_emision' },
    fechaVencimiento: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_vencimiento' },
    alcance: { type: DataTypes.STRING(500), allowNull: true },
    observacion: { type: DataTypes.STRING(500), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CertCertificado', tableName: 'cert_certificados', underscored: true, timestamps: true, paranoid: true },
);

export default CertCertificado;

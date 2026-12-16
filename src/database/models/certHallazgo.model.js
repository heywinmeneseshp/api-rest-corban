import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Certificaciones y auditorías (ver migración 20261231000087-certificaciones).
export class CertHallazgo extends Model {}

CertHallazgo.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    auditoriaId: { type: DataTypes.INTEGER, allowNull: false, field: 'auditoria_id' },
    itemId: { type: DataTypes.INTEGER, allowNull: true, field: 'item_id' },
    tipo: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'MENOR' },
    descripcion: { type: DataTypes.STRING(1000), allowNull: false },
    accion: { type: DataTypes.STRING(1000), allowNull: true },
    responsableId: { type: DataTypes.INTEGER, allowNull: true, field: 'responsable_id' },
    fechaLimite: { type: DataTypes.DATEONLY, allowNull: true, field: 'fecha_limite' },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ABIERTO' },
    cierreObservacion: { type: DataTypes.STRING(1000), allowNull: true, field: 'cierre_observacion' },
    cerradoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'cerrado_por_id' },
    cerradoEn: { type: DataTypes.DATE, allowNull: true, field: 'cerrado_en' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CertHallazgo', tableName: 'cert_hallazgos', underscored: true, timestamps: true, paranoid: true },
);

export default CertHallazgo;

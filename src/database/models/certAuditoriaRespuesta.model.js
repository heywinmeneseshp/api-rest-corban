import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Respuesta de una auditoría a un requisito del checklist: CUMPLE | NO_CUMPLE | NO_APLICA.
export class CertAuditoriaRespuesta extends Model {}

CertAuditoriaRespuesta.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    auditoriaId: { type: DataTypes.INTEGER, allowNull: false, field: 'auditoria_id' },
    itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
    respuesta: { type: DataTypes.STRING(20), allowNull: false },
    observacion: { type: DataTypes.STRING(500), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
  },
  { sequelize, modelName: 'CertAuditoriaRespuesta', tableName: 'cert_auditoria_respuestas', underscored: true, timestamps: true },
);

export default CertAuditoriaRespuesta;

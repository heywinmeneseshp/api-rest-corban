import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Soporte (foto o PDF de la factura) de un gasto de caja menor, guardado en Google Drive.
export class CajaMenorSoporte extends Model {}

CajaMenorSoporte.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    gastoId: { type: DataTypes.INTEGER, allowNull: false, field: 'gasto_id' },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: DataTypes.STRING(500), allowNull: true, field: 'url_drive' },
    nombreOriginal: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_original' },
    mime: { type: DataTypes.STRING(100), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'CajaMenorSoporte', tableName: 'caja_menor_soportes', underscored: true, timestamps: true },
);

export default CajaMenorSoporte;

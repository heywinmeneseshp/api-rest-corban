import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Caja nacional (mercado local): nombre y pesos en kg.
export class CajaNacional extends Model {}

CajaNacional.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    pesoBruto: { type: DataTypes.DECIMAL(8, 2), allowNull: false, field: 'peso_bruto' },
    pesoNeto: { type: DataTypes.DECIMAL(8, 2), allowNull: false, field: 'peso_neto' },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CajaNacional', tableName: 'cajas_nacionales', underscored: true, timestamps: true, paranoid: true },
);

export default CajaNacional;

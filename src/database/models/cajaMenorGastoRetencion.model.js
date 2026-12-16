import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Retención aplicada a un gasto de caja menor (se descuenta de lo que se le paga al proveedor).
export class CajaMenorGastoRetencion extends Model {}

CajaMenorGastoRetencion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    gastoId: { type: DataTypes.INTEGER, allowNull: false, field: 'gasto_id' },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    tipo: { type: DataTypes.STRING(30), allowNull: false }, // RETEFUENTE | RETEICA | RETEIVA | OTRA
    descripcion: { type: DataTypes.STRING(100), allowNull: true },
    porcentaje: { type: DataTypes.DECIMAL(7, 4), allowNull: true },
    valor: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  },
  { sequelize, modelName: 'CajaMenorGastoRetencion', tableName: 'caja_menor_gasto_retenciones', underscored: true, timestamps: true },
);

export default CajaMenorGastoRetencion;

import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Un renglón (concepto con su valor) de la factura de un gasto de caja menor.
export class CajaMenorGastoConcepto extends Model {}

CajaMenorGastoConcepto.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    gastoId: { type: DataTypes.INTEGER, allowNull: false, field: 'gasto_id' },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    concepto: { type: DataTypes.STRING(255), allowNull: false },
    cantidad: { type: DataTypes.DECIMAL(12, 3), allowNull: false, defaultValue: 1 },
    valorUnitario: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'valor_unitario' },
    valor: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  },
  { sequelize, modelName: 'CajaMenorGastoConcepto', tableName: 'caja_menor_gasto_conceptos', underscored: true, timestamps: true },
);

export default CajaMenorGastoConcepto;

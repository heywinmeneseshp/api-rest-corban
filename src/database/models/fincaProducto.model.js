import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Corrección a mano de si una finca puede hacer un producto. Sin fila, vale lo aprendido de Programación de corte
// (los productos que la finca ha programado en los últimos 12 meses).
export class FincaProducto extends Model {}

FincaProducto.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    fincaId: { type: DataTypes.INTEGER, allowNull: false, field: 'finca_id' },
    productoId: { type: DataTypes.INTEGER, allowNull: false, field: 'producto_id' },
    permitido: { type: DataTypes.BOOLEAN, allowNull: false },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
  },
  { sequelize, modelName: 'FincaProducto', tableName: 'finca_productos', underscored: true, timestamps: true },
);

export default FincaProducto;

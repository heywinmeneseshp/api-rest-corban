import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Un cargue masivo (archivo) de movimientos de racimos. Revertirlo elimina (soft delete) todos sus movimientos; restaurarlo los devuelve.
export class RacimoCargue extends Model {}

RacimoCargue.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    archivo: { type: DataTypes.STRING(255), allowNull: true },
    hash: { type: DataTypes.STRING(64), allowNull: true },
    totalFilas: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'total_filas' },
    movimientos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ACTIVO' },
    revertidoAt: { type: DataTypes.DATE, allowNull: true, field: 'revertido_at' },
    revertidoPor: { type: DataTypes.INTEGER, allowNull: true, field: 'revertido_por' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'RacimoCargue', tableName: 'racimo_cargues', underscored: true },
);

export default RacimoCargue;

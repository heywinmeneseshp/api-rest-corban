import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Usuario (además del responsable) que puede manejar una caja menor.
export class CajaMenorUsuario extends Model {}

CajaMenorUsuario.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    cajaId: { type: DataTypes.INTEGER, allowNull: false, field: 'caja_id' },
    userId: { type: DataTypes.INTEGER, allowNull: false, field: 'user_id' },
  },
  { sequelize, modelName: 'CajaMenorUsuario', tableName: 'caja_menor_usuarios', underscored: true, timestamps: true },
);

export default CajaMenorUsuario;

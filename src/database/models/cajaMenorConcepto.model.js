import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Catálogo de caja menor (se llena solo al guardar gastos y se administra en Maestros → Cajas menores).
export class CajaMenorConcepto extends Model {}

CajaMenorConcepto.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    nombre: { type: DataTypes.STRING(255), allowNull: false },

    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  { sequelize, modelName: 'CajaMenorConcepto', tableName: 'caja_menor_conceptos', underscored: true, timestamps: true },
);

export default CajaMenorConcepto;

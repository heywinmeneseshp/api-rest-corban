import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Manejo de un lote desde una semana de embolse (ver loteManejo.service.js). Sin registros = convencional.
export class LoteManejo extends Model {}

LoteManejo.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    loteId: { type: DataTypes.INTEGER, allowNull: false, field: 'lote_id' },
    organico: { type: DataTypes.BOOLEAN, allowNull: false },
    // Primera semana de embolse (cinta) a la que aplica.
    semanaId: { type: DataTypes.INTEGER, allowNull: false, field: 'semana_id' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'LoteManejo', tableName: 'lote_manejos', underscored: true, timestamps: true },
);

export default LoteManejo;

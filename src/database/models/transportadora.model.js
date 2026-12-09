import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Transportadora: maestro que se sincroniza desde Logística (api-rest-banarica /transportadoras). No se crea a mano.
export class Transportadora extends Model {}

Transportadora.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    idLogistica: { type: DataTypes.INTEGER, allowNull: false, unique: true, field: 'id_logistica' },
    consecutivo: { type: DataTypes.STRING(30), allowNull: true },
    nombre: { type: DataTypes.STRING(200), allowNull: false },
    telefono: { type: DataTypes.STRING(60), allowNull: true },
    email: { type: DataTypes.STRING(150), allowNull: true },
    // En Logística: activa = !isBlock.
    // Correos a los que se le envía su estimación de contenedores (uno o varios).
    correos: { type: DataTypes.JSON, allowNull: true },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  { sequelize, modelName: 'Transportadora', tableName: 'transportadoras', underscored: true, timestamps: true },
);

export default Transportadora;

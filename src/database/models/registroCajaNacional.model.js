import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Registro de cajas nacionales de una finca en una fecha. Guarda los pesos de la caja al momento de registrar.
export class RegistroCajaNacional extends Model {}

RegistroCajaNacional.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    fincaId: { type: DataTypes.INTEGER, allowNull: false, field: 'finca_id' },
    semanaId: { type: DataTypes.INTEGER, allowNull: true, field: 'semana_id' },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    cajaNacionalId: { type: DataTypes.INTEGER, allowNull: false, field: 'caja_nacional_id' },
    cantidad: { type: DataTypes.INTEGER, allowNull: false },
    pesoBruto: { type: DataTypes.DECIMAL(8, 2), allowNull: false, field: 'peso_bruto' },
    pesoNeto: { type: DataTypes.DECIMAL(8, 2), allowNull: false, field: 'peso_neto' },
    observacion: { type: DataTypes.STRING(255), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'RegistroCajaNacional', tableName: 'registros_caja_nacional', underscored: true, timestamps: true, paranoid: true },
);

export default RegistroCajaNacional;

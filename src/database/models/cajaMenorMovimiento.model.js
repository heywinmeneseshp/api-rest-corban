import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Movimiento interno de una caja menor entre sus dos bolsillos: RETIRO (cuenta → efectivo) o CONSIGNACION (efectivo → cuenta).
// No cambia el saldo total de la caja. Soporte opcional (foto del comprobante) en Google Drive.
export class CajaMenorMovimiento extends Model {}

CajaMenorMovimiento.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    cajaId: { type: DataTypes.INTEGER, allowNull: false, field: 'caja_id' },
    tipo: { type: DataTypes.ENUM('RETIRO', 'CONSIGNACION'), allowNull: false },
    valor: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    observacion: { type: DataTypes.STRING(255), allowNull: true },
    soporteIdDrive: { type: DataTypes.STRING(100), allowNull: true, field: 'soporte_id_drive' },
    soporteUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'soporte_url' },
    soporteNombre: { type: DataTypes.STRING(255), allowNull: true, field: 'soporte_nombre' },
    soporteMime: { type: DataTypes.STRING(100), allowNull: true, field: 'soporte_mime' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CajaMenorMovimiento', tableName: 'caja_menor_movimientos', underscored: true, timestamps: true, paranoid: true },
);

export default CajaMenorMovimiento;

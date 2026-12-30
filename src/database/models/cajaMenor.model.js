import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Caja menor: fondo fijo en efectivo asignado a un usuario responsable (opcionalmente de una finca).
export class CajaMenor extends Model {}

CajaMenor.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    responsableId: { type: DataTypes.INTEGER, allowNull: false, field: 'responsable_id' },
    fincaId: { type: DataTypes.INTEGER, allowNull: true, field: 'finca_id' },
    montoFondo: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'monto_fondo' },
    // Correos (separados por coma) a los que se envía el PDF de las legalizaciones.
    // Número con que empieza el consecutivo de las legalizaciones de la caja.
    consecutivoInicial: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'consecutivo_inicial' },
    correosDestino: { type: DataTypes.TEXT, allowNull: true, field: 'correos_destino' },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    // Dos bolsillos (efectivo / cuenta bancaria): saldo de cada uno al empezar a llevarlos (`bolsillosDesde`).
    bolsillosDesde: { type: DataTypes.DATE, allowNull: true, field: 'bolsillos_desde' },
    saldoInicialEfectivo: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'saldo_inicial_efectivo' },
    saldoInicialBanco: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'saldo_inicial_banco' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CajaMenor', tableName: 'cajas_menores', underscored: true, timestamps: true, paranoid: true },
);

export default CajaMenor;

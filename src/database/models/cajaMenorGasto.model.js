import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Gasto pagado con la caja menor. Con `legalizacionId` ya está incluido en una legalización y no se edita.
export class CajaMenorGasto extends Model {}

CajaMenorGasto.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    cajaId: { type: DataTypes.INTEGER, allowNull: false, field: 'caja_id' },
    legalizacionId: { type: DataTypes.INTEGER, allowNull: true, field: 'legalizacion_id' },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    concepto: { type: DataTypes.STRING(255), allowNull: false },
    proveedor: { type: DataTypes.STRING(150), allowNull: true },
    nit: { type: DataTypes.STRING(30), allowNull: true },
    tipoDocumento: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'FACTURA', field: 'tipo_documento' }, // FACTURA | CUENTA_COBRO | RECIBO_CAJA
    numeroFactura: { type: DataTypes.STRING(50), allowNull: true, field: 'numero_factura' },
    // valor_bruto = suma de los conceptos; valor = lo que sale de la caja (bruto − retenciones).
    valorBruto: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'valor_bruto' },
    totalRetenciones: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'total_retenciones' },
    valor: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    // Con qué se pagó: EFECTIVO o BANCO (transferencia / tarjeta desde la cuenta).
    medioPago: { type: DataTypes.ENUM('EFECTIVO', 'BANCO'), allowNull: false, defaultValue: 'EFECTIVO', field: 'medio_pago' },
    observacion: { type: DataTypes.STRING(500), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CajaMenorGasto', tableName: 'caja_menor_gastos', underscored: true, timestamps: true, paranoid: true },
);

export default CajaMenorGasto;

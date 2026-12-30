import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Legalización de caja menor: agrupa gastos para pedir su reembolso. PENDIENTE → REEMBOLSADA (repone el fondo).
export class CajaMenorLegalizacion extends Model {}

CajaMenorLegalizacion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    cajaId: { type: DataTypes.INTEGER, allowNull: false, field: 'caja_id' },
    numero: { type: DataTypes.INTEGER, allowNull: false },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    total: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PENDIENTE' },
    observacion: { type: DataTypes.STRING(255), allowNull: true },
    reembolsadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'reembolsado_por_id' },
    // Responsable de la caja al crear la legalización (no cambia si después se cambia el de la caja).
    responsableId: { type: DataTypes.INTEGER, allowNull: true, field: 'responsable_id' },
    correoEnviadoEn: { type: DataTypes.DATE, allowNull: true, field: 'correo_enviado_en' },
    correoEnviadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'correo_enviado_por_id' },
    reembolsadoEn: { type: DataTypes.DATE, allowNull: true, field: 'reembolsado_en' },
    // A dónde llegó el reembolso: BANCO (consignado a la cuenta) o EFECTIVO.
    reembolsoDestino: { type: DataTypes.ENUM('EFECTIVO', 'BANCO'), allowNull: true, field: 'reembolso_destino' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  { sequelize, modelName: 'CajaMenorLegalizacion', tableName: 'caja_menor_legalizaciones', underscored: true, timestamps: true, paranoid: true },
);

export default CajaMenorLegalizacion;

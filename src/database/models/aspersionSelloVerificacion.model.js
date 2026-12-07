import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Verificación del sello antes de ejecutar (o reanudar) una parte de la aspersión: foto nueva del sello y resultado.
// NOVEDAD bloquea la aspersión hasta que un supervisor la resuelve (resueltaPorId / resolucion).
export class AspersionSelloVerificacion extends Model {}

AspersionSelloVerificacion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    aspersionProgramacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'aspersion_programacion_id' },
    selloId: { type: DataTypes.INTEGER, allowNull: false, field: 'sello_id' },
    resultado: { type: DataTypes.ENUM('NORMAL', 'NOVEDAD'), allowNull: false },
    observacion: { type: DataTypes.TEXT, allowNull: true },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: DataTypes.STRING(500), allowNull: true, field: 'url_drive' },
    nombreDrive: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_drive' },
    // Fotos adicionales (hasta 2 más): [{ idDrive, urlDrive, nombreDrive }].
    fotosExtra: { type: DataTypes.JSON, allowNull: true, field: 'fotos_extra' },
    resueltaPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'resuelta_por_id' },
    resueltaEn: { type: DataTypes.DATE, allowNull: true, field: 'resuelta_en' },
    resolucion: { type: DataTypes.TEXT, allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  {
    sequelize,
    modelName: 'AspersionSelloVerificacion',
    tableName: 'aspersion_sello_verificaciones',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  },
);

export default AspersionSelloVerificacion;

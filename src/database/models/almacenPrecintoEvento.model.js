import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Cierre o apertura de un almacén con precinto de seguridad (ver almacenPrecinto.service.js).
// APERTURA: `serialEsperado` es el del último cierre; NOVEDAD si no coincide o el precinto está roto.
export class AlmacenPrecintoEvento extends Model {}

AlmacenPrecintoEvento.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    almacenId: { type: DataTypes.INTEGER, allowNull: false, field: 'almacen_id' },
    tipo: { type: DataTypes.ENUM('CIERRE', 'APERTURA'), allowNull: false },
    serial: { type: DataTypes.STRING(100), allowNull: false },
    serialEsperado: { type: DataTypes.STRING(100), allowNull: true, field: 'serial_esperado' },
    precintoRoto: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'precinto_roto' },
    resultado: { type: DataTypes.ENUM('NORMAL', 'NOVEDAD'), allowNull: true },
    observacion: { type: DataTypes.TEXT, allowNull: true },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    // Fotos adicionales (hasta 2 más): [{ idDrive }].
    fotosExtra: { type: DataTypes.JSON, allowNull: true, field: 'fotos_extra' },
    // Copia de la firma del usuario en ese momento (si después cambia su firma, esta se conserva).
    firmaDriveId: { type: DataTypes.STRING(100), allowNull: true, field: 'firma_drive_id' },
    // Hora real en campo (el celular sin señal la sube después).
    realizadoEn: { type: DataTypes.DATE, allowNull: false, field: 'realizado_en' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  {
    sequelize,
    modelName: 'AlmacenPrecintoEvento',
    tableName: 'almacen_precinto_eventos',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  },
);

export default AlmacenPrecintoEvento;

import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Sello de la mezcla preparada de una aspersión con dron (serial, fecha y hora escritos por quien prepara, y la foto del sello en Drive).
export class AspersionSello extends Model {}

AspersionSello.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    aspersionProgramacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'aspersion_programacion_id' },
    serial: { type: DataTypes.STRING(100), allowNull: false },
    fechaSello: { type: DataTypes.DATEONLY, allowNull: false, field: 'fecha_sello' },
    horaSello: { type: DataTypes.STRING(5), allowNull: false, field: 'hora_sello' },
    idDrive: { type: DataTypes.STRING(100), allowNull: false, field: 'id_drive' },
    urlDrive: { type: DataTypes.STRING(500), allowNull: true, field: 'url_drive' },
    nombreDrive: { type: DataTypes.STRING(255), allowNull: true, field: 'nombre_drive' },
    // Fotos adicionales (hasta 2 más): [{ idDrive, urlDrive, nombreDrive }].
    fotosExtra: { type: DataTypes.JSON, allowNull: true, field: 'fotos_extra' },
    // Resellado de una parte restante: sello del que viene la mezcla.
    selloAnteriorId: { type: DataTypes.INTEGER, allowNull: true, field: 'sello_anterior_id' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { sequelize, modelName: 'AspersionSello', tableName: 'aspersion_sellos', underscored: true, timestamps: true, createdAt: 'created_at', updatedAt: false },
);

export default AspersionSello;

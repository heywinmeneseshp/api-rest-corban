import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Aviso de asistencia (jornada incompleta o ausencia) ya enviado por un colaborador y un día.
export class AsistenciaAvisoJornada extends Model {}

AsistenciaAvisoJornada.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    colaboradorId: { type: DataTypes.INTEGER, allowNull: false, field: 'colaborador_id' },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    tipo: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'INCOMPLETA' }, // INCOMPLETA | AUSENCIA
    email: { type: DataTypes.STRING(150), allowNull: true },
  },
  {
    sequelize,
    modelName: 'AsistenciaAvisoJornada',
    tableName: 'asistencia_avisos_jornada',
    underscored: true,
  },
);

export default AsistenciaAvisoJornada;

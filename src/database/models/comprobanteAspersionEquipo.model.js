import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Equipo de una aspersión con dron dividida: un piloto con su dron, las hectáreas que asperjó y sus asistentes (colaboradores).
// Un mismo asistente puede estar en varios equipos. El comprobante es uno solo; cada equipo lleva su recorrido (KML).
export class ComprobanteAspersionEquipo extends Model {}

ComprobanteAspersionEquipo.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    comprobanteId: { type: DataTypes.INTEGER, allowNull: false, field: 'comprobante_id' },
    orden: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    pilotoColaboradorId: { type: DataTypes.INTEGER, allowNull: false, field: 'piloto_colaborador_id' },
    // Piloto que sale en el PDF y en el KML (certificado), igual que en el comprobante.
    pilotoVisibleColaboradorId: { type: DataTypes.INTEGER, allowNull: true, field: 'piloto_visible_colaborador_id' },
    aeronave: { type: DataTypes.STRING(150), allowNull: true },
    hectareas: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    asistentesIds: { type: DataTypes.JSON, allowNull: true, field: 'asistentes_ids' },
    // Clima y horario del vuelo de este equipo (las observaciones son del comprobante).
    temperaturaInicial: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'temperatura_inicial' },
    temperaturaFinal: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'temperatura_final' },
    velocidadViento: { type: DataTypes.DECIMAL(6, 1), allowNull: true, field: 'velocidad_viento' },
    humedadRelativaFinal: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'humedad_relativa_final' },
    horaInicio: { type: DataTypes.STRING(5), allowNull: true, field: 'hora_inicio' },
    horaFinal: { type: DataTypes.STRING(5), allowNull: true, field: 'hora_final' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  {
    sequelize,
    modelName: 'ComprobanteAspersionEquipo',
    tableName: 'comprobante_aspersion_equipos',
    underscored: true,
  },
);

export default ComprobanteAspersionEquipo;

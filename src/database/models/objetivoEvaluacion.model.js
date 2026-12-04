import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

// Meta semanal de cantidad de evaluaciones a cumplir, por finca o por lote
// (exactamente uno de los dos, validado en el servicio, no acá). Para el
// tipo "Conteo de Hojas" además se puede acotar a un rango de edad de la
// planta (semanas desde su embolse, ver utils/edadPlanta.js) — edadMinima/
// edadMaxima quedan null para los demás tipos.
export class ObjetivoEvaluacion extends Model {}

ObjetivoEvaluacion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    tipoEvaluacionId: { type: DataTypes.INTEGER, allowNull: false, field: 'tipo_evaluacion_id' },
    fincaId: { type: DataTypes.INTEGER, allowNull: true, field: 'finca_id' },
    loteId: { type: DataTypes.INTEGER, allowNull: true, field: 'lote_id' },
    cantidad: { type: DataTypes.INTEGER, allowNull: false },
    edadMinima: { type: DataTypes.INTEGER, allowNull: true, field: 'edad_minima' },
    edadMaxima: { type: DataTypes.INTEGER, allowNull: true, field: 'edad_maxima' },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  {
    sequelize,
    modelName: 'ObjetivoEvaluacion',
    tableName: 'objetivos_evaluacion',
    underscored: true,
    paranoid: true,
  },
);

// Histórico (tabla objetivos_evaluacion_historial): cada cambio que afecta la meta deja una foto con la fecha desde la que rige.
const CAMPOS_HISTORIAL = ['cantidad', 'edadMinima', 'edadMaxima', 'estado'];
const registrarHistorial = (o, { transaction } = {}, activo = Boolean(o.estado)) =>
  sequelize.query(
    `INSERT INTO objetivos_evaluacion_historial (objetivo_id, cantidad, edad_minima, edad_maxima, activo, desde, usuario_id, created_at)
     VALUES (:id, :cantidad, :edadMinima, :edadMaxima, :activo, NOW(), :usuario, NOW())`,
    {
      replacements: { id: o.id, cantidad: o.cantidad, edadMinima: o.edadMinima ?? null, edadMaxima: o.edadMaxima ?? null, activo, usuario: o.deletedBy ?? o.updatedBy ?? o.createdBy ?? null },
      transaction,
      logging: false,
    },
  );
ObjetivoEvaluacion.addHook('afterCreate', (o, opts) => registrarHistorial(o, opts));
ObjetivoEvaluacion.addHook('afterUpdate', (o, opts) => {
  if (CAMPOS_HISTORIAL.some((c) => o.changed(c))) return registrarHistorial(o, opts);
  return undefined;
});
ObjetivoEvaluacion.addHook('afterDestroy', (o, opts) => registrarHistorial(o, opts, false));

export default ObjetivoEvaluacion;

import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

export class AspersionProgramacion extends Model {}

AspersionProgramacion.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    numero: { type: DataTypes.STRING(50), allowNull: false, unique: true },
    fincaId: { type: DataTypes.INTEGER, allowNull: false, field: 'finca_id' },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    semanaId: { type: DataTypes.INTEGER, allowNull: true, field: 'semana_id' },
    // Array de uno o más de 'SIGATOKA_NEGRA' | 'DEFOLIADOR' | 'FERTILIZACION'
    // — el aviso en papel permite marcar varias casillas a la vez (pedido
    // explícito: "se puede seleccionar más de una").
    tipo: { type: DataTypes.JSON, allowNull: false, defaultValue: ['SIGATOKA_NEGRA'] },
    // Con qué se hace la aspersión — selección única (Avión o Dron), nunca
    // las dos a la vez.
    medio: { type: DataTypes.ENUM('AVION', 'DRON', 'TERRESTRE'), allowNull: true },
    // Pista de aviación de la que sale (sus correos reciben el aviso de la pista). Opcional.
    pistaId: { type: DataTypes.INTEGER, allowNull: true, field: 'pista_id' },
    // Revisión: quién la marcó como revisada y cuándo (su firma va en el aviso). Se borra al editar la programación.
    revisadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'revisado_por_id' },
    revisadoEn: { type: DataTypes.DATE, allowNull: true, field: 'revisado_en' },
    // Parte restante de una ejecución parcial cuya mezcla ya se preparó completa: al ejecutarla no se descuenta otra vez.
    insumosDescontados: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'insumos_descontados' },
    // Parte restante de una ejecución parcial: comprobante al que se suma cuando se ejecute.
    comprobanteParcialId: { type: DataTypes.INTEGER, allowNull: true, field: 'comprobante_parcial_id' },
    mezclaId: { type: DataTypes.INTEGER, allowNull: false, field: 'mezcla_id' },
    almacenId: { type: DataTypes.INTEGER, allowNull: false, field: 'almacen_id' },
    hectareas: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    cantidadCalculada: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'cantidad_calculada' },
    estado: {
      type: DataTypes.ENUM('PROGRAMADA', 'EJECUTADA', 'CANCELADA'),
      allowNull: false,
      defaultValue: 'PROGRAMADA',
    },
    fechaEjecucion: { type: DataTypes.DATEONLY, allowNull: true, field: 'fecha_ejecucion' },
    movimientoDocumento: { type: DataTypes.STRING(50), allowNull: true, unique: true, field: 'movimiento_documento' },
    representanteCorbanaNombre: { type: DataTypes.STRING(150), allowNull: true, field: 'representante_corbana_nombre' },
    administradorFincaNombre: { type: DataTypes.STRING(150), allowNull: true, field: 'administrador_finca_nombre' },
    observaciones: { type: DataTypes.TEXT, allowNull: true },
    // Última vez que se envió el aviso por correo (ver
    // aspersionProgramacion.service.js#enviarCorreo) — el frontend lo usa
    // para pintar el ícono de correo en verde y para ocultar "Eliminar"
    // una vez que el aviso ya salió a la finca.
    correoEnviadoEn: { type: DataTypes.DATE, allowNull: true, field: 'correo_enviado_en' },
    // Ciclo (aplicación) al que pertenece y n.º de parte dentro de él: una aplicación puede
    // hacerse en varios días; FRAC cuenta el ciclo como UNA aplicación.
    cicloUuid: { type: DataTypes.UUID, allowNull: true, field: 'ciclo_uuid' },
    cicloParte: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'ciclo_parte' },
    // Dron: mezcla preparada y sellada (ya salió de inventario: insumosDescontados). El sello es del ciclo; la parte restante lo hereda.
    selloId: { type: DataTypes.INTEGER, allowNull: true, field: 'sello_id' },
    preparadoPorId: { type: DataTypes.INTEGER, allowNull: true, field: 'preparado_por_id' },
    preparadoEn: { type: DataTypes.DATE, allowNull: true, field: 'preparado_en' },
    // Verificación del sello con novedad: no se ejecuta hasta que un supervisor la resuelve.
    bloqueadaSello: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'bloqueada_sello' },
    usuarioId: { type: DataTypes.INTEGER, allowNull: true, field: 'usuario_id' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  {
    sequelize,
    modelName: 'AspersionProgramacion',
    tableName: 'aspersion_programaciones',
    underscored: true,
    paranoid: true,
  },
);

export default AspersionProgramacion;

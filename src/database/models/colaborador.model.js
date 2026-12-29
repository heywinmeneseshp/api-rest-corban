import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../connection.js';

export class Colaborador extends Model {}

Colaborador.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    uuid: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false, unique: true },
    nombre: { type: DataTypes.STRING(150), allowNull: false },
    apellido: { type: DataTypes.STRING(150), allowNull: true },
    documento: { type: DataTypes.STRING(30), allowNull: true },
    // Sexo (M/F): lo pide el formato de registro de capacitaciones.
    sexo: { type: DataTypes.ENUM('M', 'F'), allowNull: true },
    // Firma dibujada en App Finca (trazos), pedida al marcar una capacitación si no la tiene.
    firmaTrazos: { type: DataTypes.JSON, allowNull: true, field: 'firma_trazos' },
    email: { type: DataTypes.STRING(150), allowNull: true },
    cargo: { type: DataTypes.STRING(100), allowNull: true },
    // Cargo del maestro (Maestros → Cargos); `cargo` guarda la copia de su nombre.
    cargoId: { type: DataTypes.INTEGER, allowNull: true, field: 'cargo_id' },
    telefono: { type: DataTypes.STRING(30), allowNull: true },
    // Vacaciones: causa 15 días hábiles por año desde el ingreso (proporcional) y descuenta los ya disfrutados antes del sistema.
    fechaIngreso: { type: DataTypes.DATEONLY, allowNull: true, field: 'fecha_ingreso' },
    vacacionesPrevias: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 0, field: 'vacaciones_previas' },
    // Lugar predeterminado: una finca o un lugar de asistencia (oficina...), nunca ambos. Solo es el habitual: puede marcar en otro.
    fincaId: { type: DataTypes.INTEGER, allowNull: true, field: 'finca_id' },
    lugarId: { type: DataTypes.INTEGER, allowNull: true, field: 'lugar_id' },
    estado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    // Días que debe trabajar, lunes→domingo ('1'/'0'); null = lunes a sábado. Sin marcar asistencia no cuenta para ausentismo.
    diasLaborales: { type: DataTypes.STRING(7), allowNull: true, field: 'dias_laborales' },
    // Horario propio (JSON de 7 horas, lunes→domingo); null = el de su finca o lugar. Reemplaza a diasLaborales.
    horario: { type: DataTypes.STRING(80), allowNull: true },
    marcaAsistencia: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'marca_asistencia' },
    // Certificado como piloto de dron.
    pilotoCertificado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'piloto_certificado' },
    // Fincas cuya precipitación diaria revisa/aprueba en la app móvil (ids). Vacía o nula = todas.
    fincasPrecipitacion: { type: DataTypes.JSON, allowNull: true, field: 'fincas_precipitacion' },
    // GENERAL (Maestros → Colaboradores) o SANIDAD_VEGETAL (creado desde Sanidad Vegetal → Colaboradores).
    modulo: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'GENERAL' },
    // Autorización del tratamiento del dato biométrico (huella facial) y usuario vinculado (marca en su propio celular).
    rostroConsentimientoAt: { type: DataTypes.DATE, allowNull: true, field: 'rostro_consentimiento_at' },
    userId: { type: DataTypes.INTEGER, allowNull: true, unique: true, field: 'user_id' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    deletedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by' },
  },
  {
    sequelize,
    modelName: 'Colaborador',
    tableName: 'colaboradores',
    underscored: true,
    paranoid: true,
  },
);

export default Colaborador;

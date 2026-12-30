import { User } from './models/user.model.js';
import { Role } from './models/role.model.js';
import { Permiso } from './models/permiso.model.js';
import { MenuItem } from './models/menuItem.model.js';
import { RefreshToken } from './models/refreshToken.model.js';
import { UsuarioRol, RolPermiso, UsuarioFinca, UsuarioLugar, UsuarioAlmacen, ZonaFinca } from './models/pivotModels.js';

import { Finca } from './models/finca.model.js';
import { GrupoFinca } from './models/grupoFinca.model.js';
import { Zona } from './models/zona.model.js';
import { Lote } from './models/lote.model.js';
// Registra los cambios de área bruta y de fumigación de cada lote (hooks).
import './models/loteAreaHistorial.js';
import { Planta } from './models/planta.model.js';
import { CategoriaPlanta } from './models/categoriaPlanta.model.js';
import { TipoEvaluacion } from './models/tipoEvaluacion.model.js';
import { Semana } from './models/semana.model.js';
import { Evaluacion } from './models/evaluacion.model.js';
import { ObjetivoEvaluacion } from './models/objetivoEvaluacion.model.js';
import { Infeccion } from './models/infeccion.model.js';
import { HojaInfectada } from './models/hojaInfectada.model.js';
import { ConteoHojas } from './models/conteoHojas.model.js';
import { SumaBruta } from './models/sumaBruta.model.js';
import { EmisionFoliar } from './models/emisionFoliar.model.js';
import { FincaCapaMapa } from './models/fincaCapaMapa.model.js';
import { EstadioHoja } from './models/estadioHoja.model.js';
import { Configuracion } from './models/configuracion.model.js';
import { LoteAreaProduccion } from './models/loteAreaProduccion.model.js';
import { LoteAreaConfig } from './models/loteAreaConfig.model.js';
import { LoteAreaOmitido } from './models/loteAreaOmitido.model.js';
import { LoteAreaSolicitud } from './models/loteAreaSolicitud.model.js';
import { OpenMeteoClimaDiaria } from './models/openMeteoClimaDiaria.model.js';
import { MotivoRepique } from './models/motivoRepique.model.js';
import { MotivoRecuse } from './models/motivoRecuse.model.js';
import { RacimoMovimiento } from './models/racimoMovimiento.model.js';
import { RacimoCargue } from './models/racimoCargue.model.js';
import { PrecalibracionRegistro } from './models/precalibracionRegistro.model.js';
import { PrecalibracionSesion } from './models/precalibracionSesion.model.js';
import { PrecalibracionTraza } from './models/precalibracionTraza.model.js';
import { EvaluacionRecorrido } from './models/evaluacionRecorrido.model.js';
import { EvaluacionRecorridoPunto } from './models/evaluacionRecorridoPunto.model.js';
import { PrecalibracionEstimacion } from './models/precalibracionEstimacion.model.js';
import { ProyeccionEscenario } from './models/proyeccionEscenario.model.js';
import { ProyeccionArea } from './models/proyeccionArea.model.js';
import { ProyeccionProducto } from './models/proyeccionProducto.model.js';
import { ProduccionSemanal } from './models/produccionSemanal.model.js';
import { EstimacionFinca } from './models/estimacionFinca.model.js';
import { EstimacionFincaCambio } from './models/estimacionFincaCambio.model.js';
import { CategoriaLabor } from './models/categoriaLabor.model.js';
import { Labor } from './models/labor.model.js';
import { LaborSerie } from './models/laborSerie.model.js';
import { LaborSerieLote } from './models/laborSerieLote.model.js';
import { LaborOcurrencia } from './models/laborOcurrencia.model.js';
import { EstadioSigatoka } from './models/estadioSigatoka.model.js';
import { Colaborador } from './models/colaborador.model.js';
import { ColaboradorLabor } from './models/colaboradorLabor.model.js';
import { ColaboradorRostro } from './models/colaboradorRostro.model.js';
import { AsistenciaMarcacion } from './models/asistenciaMarcacion.model.js';
import { AsistenciaLugar } from './models/asistenciaLugar.model.js';
import { ColaboradorRostroSolicitud } from './models/colaboradorRostroSolicitud.model.js';
import { Pista } from './models/pista.model.js';
import { Cargo } from './models/cargo.model.js';
import { ProgramacionCorte } from './models/programacionCorte.model.js';
import { Producto } from './models/producto.model.js';
import { RechazoCorte } from './models/rechazoCorte.model.js';
import { Comunicado } from './models/comunicado.model.js';
import { PrecipitacionDiariaConfig } from './models/precipitacionDiariaConfig.model.js';
import { PrecipitacionDiaria } from './models/precipitacionDiaria.model.js';
import { Articulo } from './models/articulo.model.js';
import { ArticuloCategoria } from './models/articuloCategoria.model.js';
import { UnidadMedida } from './models/unidadMedida.model.js';
import { UnidadConversion } from './models/unidadConversion.model.js';
import { Almacen } from './models/almacen.model.js';
import { AlmacenPrecintoEvento } from './models/almacenPrecintoEvento.model.js';
import { Transportadora } from './models/transportadora.model.js';
import { CajaNacional } from './models/cajaNacional.model.js';
import { RegistroCajaNacional } from './models/registroCajaNacional.model.js';
import { CajaMenor } from './models/cajaMenor.model.js';
import { CertNorma } from './models/certNorma.model.js';
import { CertChecklistItem } from './models/certChecklistItem.model.js';
import { CertCertificado } from './models/certCertificado.model.js';
import { CertAuditoria } from './models/certAuditoria.model.js';
import { CertHallazgo } from './models/certHallazgo.model.js';
import { CertArchivo } from './models/certArchivo.model.js';
import { CertAuditoriaRespuesta } from './models/certAuditoriaRespuesta.model.js';
import { CajaMenorGasto } from './models/cajaMenorGasto.model.js';
import { CajaMenorLegalizacion } from './models/cajaMenorLegalizacion.model.js';
import { Pqr, PqrMensaje, PqrAdjunto, PqrCopia } from './models/pqr.model.js';
import { Incidente, IncidenteAccion, IncidenteAdjunto, IncidenteCopia } from './models/incidente.model.js';
import { CajaMenorSoporte } from './models/cajaMenorSoporte.model.js';
import { CajaMenorMovimiento } from './models/cajaMenorMovimiento.model.js';
import { CajaMenorGastoConcepto } from './models/cajaMenorGastoConcepto.model.js';
import { CajaMenorConcepto } from './models/cajaMenorConcepto.model.js';
import { CajaMenorUsuario } from './models/cajaMenorUsuario.model.js';
import { CajaMenorGastoRetencion } from './models/cajaMenorGastoRetencion.model.js';
import { FincaProducto } from './models/fincaProducto.model.js';
import { Motivo } from './models/motivo.model.js';
import { MovimientoInventario } from './models/movimientoInventario.model.js';
import { ordenarRecetasAfterFind } from '../utils/ordenReceta.js';
import { Mezcla } from './models/mezcla.model.js';
import { MezclaVersion } from './models/mezclaVersion.model.js';
import { MezclaComponente } from './models/mezclaComponente.model.js';
import { MezclaEtapa } from './models/mezclaEtapa.model.js';
import { MezclaFoto } from './models/mezclaFoto.model.js';
import { MezclaHomogeneidad } from './models/mezclaHomogeneidad.model.js';
import { EstacionClimaDiaria } from './models/estacionClimaDiaria.model.js';
import { EstacionMeteorologica } from './models/estacionMeteorologica.model.js';
import { LecturaEquipo } from './models/lecturaEquipo.model.js';
import { ChecklistPlantilla } from './models/checklistPlantilla.model.js';
import { ChecklistPlantillaItem } from './models/checklistPlantillaItem.model.js';
import { OrdenChecklistItem } from './models/ordenChecklistItem.model.js';
import { OrdenHallazgo } from './models/ordenHallazgo.model.js';
import { ParteEquipo } from './models/parteEquipo.model.js';
import { ParteEquipoRegistro } from './models/parteEquipoRegistro.model.js';
import { OrdenParticipante } from './models/ordenParticipante.model.js';
import { OrdenAdjunto } from './models/ordenAdjunto.model.js';
import { EstacionMeteorologicaFinca } from './models/estacionMeteorologicaFinca.model.js';
import { Elaboracion } from './models/elaboracion.model.js';
import { Proforma } from './models/proforma.model.js';
import { ProformaDetalle } from './models/proformaDetalle.model.js';
import { Equipo } from './models/equipo.model.js';
import { EquipoTipo } from './models/equipoTipo.model.js';
import { FincaSemanaLiquidacion } from './models/fincaSemanaLiquidacion.model.js';
import { EquipoComponente } from './models/equipoComponente.model.js';
import { PlanMantenimiento } from './models/planMantenimiento.model.js';
import { ProgramacionMantenimiento } from './models/programacionMantenimiento.model.js';
import { OrdenMantenimiento } from './models/ordenMantenimiento.model.js';
import { OrdenDetalle } from './models/ordenDetalle.model.js';
import { OrdenManoObra } from './models/ordenManoObra.model.js';
import { OrdenServicio } from './models/ordenServicio.model.js';
import { Proveedor } from './models/proveedor.model.js';
import { Existencia } from './models/existencia.model.js';
import { ConteoInventario } from './models/conteoInventario.model.js';
import { ConteoInventarioDetalle } from './models/conteoInventarioDetalle.model.js';
import { Factura } from './models/factura.model.js';
import { FacturaDetalle } from './models/facturaDetalle.model.js';
import { AspersionProgramacion } from './models/aspersionProgramacion.model.js';
// Registra el historial de cambios de cada aspersión (hooks).
import './models/aspersionHistorial.js';
import { AspersionSello } from './models/aspersionSello.model.js';
import { AspersionSelloVerificacion } from './models/aspersionSelloVerificacion.model.js';
import { AspersionProgramacionComponente } from './models/aspersionProgramacionComponente.model.js';
import { ComprobanteAspersion } from './models/comprobanteAspersion.model.js';
import { ComprobanteAspersionParticipante } from './models/comprobanteAspersionParticipante.model.js';
import { ComprobanteAspersionParte } from './models/comprobanteAspersionParte.model.js';
import { ComprobanteAspersionKml } from './models/comprobanteAspersionKml.model.js';
import { ComprobanteAspersionEquipo } from './models/comprobanteAspersionEquipo.model.js';
import { AsistenciaAvisoJornada } from './models/asistenciaAvisoJornada.model.js';
import { AsistenciaAvisoSuperior } from './models/asistenciaAvisoSuperior.model.js';
import { AsistenciaNovedad } from './models/asistenciaNovedad.model.js';
import { AsistenciaNovedadSoporte } from './models/asistenciaNovedadSoporte.model.js';
import { Capacitacion, CapacitacionEnlace, CapacitacionPregunta, CapacitacionInvitado, CapacitacionRespuesta } from './models/capacitacion.model.js';
import { AspersionCantidadAjuste } from './models/aspersionCantidadAjuste.model.js';
import { IngredienteActivo } from './models/ingredienteActivo.model.js';
import { FracCodigo } from './models/fracCodigo.model.js';
import { GrupoQuimico } from './models/grupoQuimico.model.js';
import { ArticuloAlmacen } from './models/articuloAlmacen.model.js';
import { ArticuloIngredienteActivo } from './models/articuloIngredienteActivo.model.js';

const withAuditAssociations = (TargetModel) => {
  TargetModel.belongsTo(User, { as: 'creadoPor', foreignKey: 'createdBy' });
  TargetModel.belongsTo(User, { as: 'actualizadoPor', foreignKey: 'updatedBy' });
  TargetModel.belongsTo(User, { as: 'eliminadoPor', foreignKey: 'deletedBy' });
};

const withAuditAssociationsNoDelete = (TargetModel) => {
  TargetModel.belongsTo(User, { as: 'creadoPor', foreignKey: 'createdBy' });
  TargetModel.belongsTo(User, { as: 'actualizadoPor', foreignKey: 'updatedBy' });
};

let associationsReady = false;

export const setupAssociations = () => {
  // Idempotente: en entornos serverless (Vercel) un mismo contenedor
  // "caliente" puede invocar esta función más de una vez entre requests;
  // Sequelize no permite redefinir la misma asociación/alias dos veces.
  if (associationsReady) return;
  associationsReady = true;

  // Usuarios <-> Roles (N:M)
  User.belongsToMany(Role, {
    through: UsuarioRol,
    foreignKey: 'userId',
    otherKey: 'roleId',
    as: 'roles',
  });
  Role.belongsToMany(User, {
    through: UsuarioRol,
    foreignKey: 'roleId',
    otherKey: 'userId',
    as: 'usuarios',
  });
  UsuarioRol.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });
  UsuarioRol.belongsTo(Role, { foreignKey: 'roleId', as: 'rol' });

  // Usuarios <-> Fincas (N:M) — qué fincas puede administrar/ver cada
  // usuario. Administrador se salta esta restricción (ver auth.service.js).
  User.belongsToMany(Finca, {
    through: UsuarioFinca,
    foreignKey: 'userId',
    otherKey: 'fincaId',
    as: 'fincas',
  });
  Finca.belongsToMany(User, {
    through: UsuarioFinca,
    foreignKey: 'fincaId',
    otherKey: 'userId',
    as: 'usuarios',
  });
  User.belongsToMany(AsistenciaLugar, { through: UsuarioLugar, foreignKey: 'userId', otherKey: 'lugarId', as: 'lugares' });
  UsuarioFinca.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });
  UsuarioFinca.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  // Usuarios <-> Almacenes (N:M) — qué almacenes puede ver/seleccionar cada
  // usuario (y, por extensión, qué artículos asignados a esos almacenes).
  // Mismo criterio "abierto por defecto" que Fincas — ver
  // utils/almacenScope.js. Administrador se salta esta restricción.
  User.belongsToMany(Almacen, {
    through: UsuarioAlmacen,
    foreignKey: 'userId',
    otherKey: 'almacenId',
    as: 'almacenes',
  });
  Almacen.belongsToMany(User, {
    through: UsuarioAlmacen,
    foreignKey: 'almacenId',
    otherKey: 'userId',
    as: 'usuariosAsignados',
  });
  UsuarioAlmacen.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });
  UsuarioAlmacen.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });

  // Zonas <-> Fincas (N:M real) — una finca puede pertenecer a varias
  // zonas, a diferencia de GrupoFinca (1:N, "misma finca operativa
  // dividida en varios registros").
  Zona.belongsToMany(Finca, {
    through: ZonaFinca,
    foreignKey: 'zonaId',
    otherKey: 'fincaId',
    as: 'fincas',
  });
  Finca.belongsToMany(Zona, {
    through: ZonaFinca,
    foreignKey: 'fincaId',
    otherKey: 'zonaId',
    as: 'zonas',
  });
  ZonaFinca.belongsTo(Zona, { foreignKey: 'zonaId', as: 'zona' });
  ZonaFinca.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  // Roles <-> Permisos (N:M)
  Role.belongsToMany(Permiso, {
    through: RolPermiso,
    foreignKey: 'roleId',
    otherKey: 'permisoId',
    as: 'permisos',
  });
  Permiso.belongsToMany(Role, {
    through: RolPermiso,
    foreignKey: 'permisoId',
    otherKey: 'roleId',
    as: 'roles',
  });
  RolPermiso.belongsTo(Role, { foreignKey: 'roleId', as: 'rol' });
  RolPermiso.belongsTo(Permiso, { foreignKey: 'permisoId', as: 'permiso' });

  // Menu (árbol) + permiso asociado
  MenuItem.belongsTo(MenuItem, { foreignKey: 'parentId', as: 'padre' });
  MenuItem.hasMany(MenuItem, { foreignKey: 'parentId', as: 'hijos' });
  MenuItem.belongsTo(Permiso, { foreignKey: 'permisoId', as: 'permiso' });

  // Refresh tokens
  User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' });
  RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });

  // Auditoría (created_by / updated_by / deleted_by -> users.id) — Fase 1
  withAuditAssociations(Role);
  withAuditAssociations(Permiso);
  withAuditAssociations(MenuItem);
  withAuditAssociations(User);

  // Ubicación agrícola: Fincas -> Lotes -> Plantas
  Finca.hasMany(Lote, { foreignKey: 'fincaId', as: 'lotes' });
  Lote.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  // Estaciones meteorológicas: las fincas que usan los datos de cada una.
  EstacionMeteorologica.hasMany(EstacionMeteorologicaFinca, { foreignKey: 'estacionId', as: 'asignaciones' });
  EstacionMeteorologicaFinca.belongsTo(EstacionMeteorologica, { foreignKey: 'estacionId', as: 'estacion' });
  EstacionMeteorologicaFinca.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  // Grupo de Finca: fincas registradas por separado que operativamente son
  // una sola (ver utils/fincaScope.js). Opt-in: grupoFincaId nulo = sin
  // agrupar, comportamiento idéntico al de antes de esta feature.
  GrupoFinca.hasMany(Finca, { foreignKey: 'grupoFincaId', as: 'fincas' });
  Finca.belongsTo(GrupoFinca, { foreignKey: 'grupoFincaId', as: 'grupoFinca' });
  Finca.belongsTo(Transportadora, { foreignKey: 'transportadoraId', as: 'transportadora' });
  RegistroCajaNacional.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  RegistroCajaNacional.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });
  RegistroCajaNacional.belongsTo(CajaNacional, { foreignKey: 'cajaNacionalId', as: 'caja' });
  RegistroCajaNacional.belongsTo(User, { foreignKey: 'createdBy', as: 'creador' });
  CajaMenor.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  CajaMenor.belongsToMany(User, { through: CajaMenorUsuario, foreignKey: 'cajaId', otherKey: 'userId', as: 'usuarios' });
  CertChecklistItem.belongsTo(CertNorma, { foreignKey: 'normaId', as: 'norma' });
  CertNorma.hasMany(CertChecklistItem, { foreignKey: 'normaId', as: 'items' });
  CertCertificado.belongsTo(CertNorma, { foreignKey: 'normaId', as: 'norma' });
  CertCertificado.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  CertAuditoria.belongsTo(CertNorma, { foreignKey: 'normaId', as: 'norma' });
  CertAuditoria.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  CertAuditoria.hasMany(CertAuditoriaRespuesta, { foreignKey: 'auditoriaId', as: 'respuestas' });
  CertAuditoria.hasMany(CertHallazgo, { foreignKey: 'auditoriaId', as: 'hallazgos' });
  CertHallazgo.belongsTo(CertAuditoria, { foreignKey: 'auditoriaId', as: 'auditoria' });
  CertHallazgo.belongsTo(CertChecklistItem, { foreignKey: 'itemId', as: 'item' });
  CertHallazgo.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  CertHallazgo.belongsTo(User, { foreignKey: 'cerradoPorId', as: 'cerradoPor' });
  CajaMenor.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  CajaMenorGasto.belongsTo(CajaMenor, { foreignKey: 'cajaId', as: 'caja' });
  CajaMenorGasto.belongsTo(CajaMenorLegalizacion, { foreignKey: 'legalizacionId', as: 'legalizacion' });
  CajaMenorGasto.belongsTo(User, { foreignKey: 'createdBy', as: 'creador' });
  CajaMenorGasto.hasMany(CajaMenorSoporte, { foreignKey: 'gastoId', as: 'soportes' });
  CajaMenor.hasMany(CajaMenorMovimiento, { foreignKey: 'cajaId', as: 'movimientos' });
  CajaMenorMovimiento.belongsTo(User, { foreignKey: 'createdBy', as: 'creador' });
  CajaMenorGasto.hasMany(CajaMenorGastoConcepto, { foreignKey: 'gastoId', as: 'conceptos' });
  CajaMenorGasto.hasMany(CajaMenorGastoRetencion, { foreignKey: 'gastoId', as: 'retenciones' });
  CajaMenorLegalizacion.belongsTo(CajaMenor, { foreignKey: 'cajaId', as: 'caja' });
  CajaMenorLegalizacion.hasMany(CajaMenorGasto, { foreignKey: 'legalizacionId', as: 'gastos' });
  CajaMenorLegalizacion.belongsTo(User, { foreignKey: 'createdBy', as: 'creador' });
  CajaMenorLegalizacion.belongsTo(User, { foreignKey: 'reembolsadoPorId', as: 'reembolsadoPor' });
  CajaMenorLegalizacion.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  Pqr.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  Pqr.hasMany(PqrMensaje, { foreignKey: 'pqrId', as: 'mensajes' });
  PqrMensaje.belongsTo(Pqr, { foreignKey: 'pqrId', as: 'pqr' });
  PqrMensaje.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  Pqr.hasMany(PqrAdjunto, { foreignKey: 'pqrId', as: 'adjuntos' });
  Pqr.hasMany(PqrCopia, { foreignKey: 'pqrId', as: 'copias' });
  PqrCopia.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  Incidente.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  Incidente.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  Incidente.belongsTo(User, { foreignKey: 'cerradoPorId', as: 'cerradoPor' });
  Incidente.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  Incidente.belongsTo(AsistenciaLugar, { foreignKey: 'lugarId', as: 'destinoLugar' });
  Incidente.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  Incidente.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  Incidente.hasMany(IncidenteAccion, { foreignKey: 'incidenteId', as: 'acciones' });
  Incidente.hasMany(IncidenteAdjunto, { foreignKey: 'incidenteId', as: 'adjuntos' });
  Incidente.hasMany(IncidenteCopia, { foreignKey: 'incidenteId', as: 'copias' });
  IncidenteCopia.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });
  IncidenteAccion.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  IncidenteAccion.belongsTo(User, { foreignKey: 'cumplidaPorId', as: 'cumplidaPor' });
  Transportadora.hasMany(Finca, { foreignKey: 'transportadoraId', as: 'fincas' });
  FincaProducto.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  FincaProducto.belongsTo(Producto, { foreignKey: 'productoId', as: 'producto' });

  Lote.hasMany(Planta, { foreignKey: 'loteId', as: 'plantas' });
  Planta.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  // Objetivos de evaluación: meta semanal de cantidad, por finca o por
  // lote (exactamente uno de los dos, validado en el servicio).
  ObjetivoEvaluacion.belongsTo(TipoEvaluacion, { foreignKey: 'tipoEvaluacionId', as: 'tipoEvaluacion' });
  ObjetivoEvaluacion.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  ObjetivoEvaluacion.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  // Historial de área en producción (append-only, sin updated_by)
  Lote.hasMany(LoteAreaProduccion, { foreignKey: 'loteId', as: 'areaProduccionHistorial' });
  LoteAreaProduccion.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });
  LoteAreaProduccion.belongsTo(User, { foreignKey: 'createdBy', as: 'creadoPor' });
  LoteAreaProduccion.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  // Configuración de campaña de Área de Lotes: qué rol debe confirmar el
  // área total y en producción de todos los lotes de una finca, a partir de
  // qué fecha (ver services/agricola/loteAreaConfig.service.js).
  Finca.hasMany(LoteAreaConfig, { foreignKey: 'fincaId', as: 'areaLoteConfigs' });
  LoteAreaConfig.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  Role.hasMany(LoteAreaConfig, { foreignKey: 'rolId', as: 'areaLoteConfigs' });
  LoteAreaConfig.belongsTo(Role, { foreignKey: 'rolId', as: 'rol' });

  // Lotes ocultados del pendiente de área (solo dejan de verse en el modal
  // de confirmación — estadísticas, informes y Maestros los siguen leyendo
  // normal). Alcance por campaña (finca + fecha_objetivo).
  LoteAreaOmitido.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });
  LoteAreaOmitido.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  LoteAreaOmitido.belongsTo(User, { foreignKey: 'createdBy', as: 'creadoPor' });
  OpenMeteoClimaDiaria.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  LoteAreaSolicitud.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });
  LoteAreaSolicitud.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  LoteAreaSolicitud.belongsTo(User, { foreignKey: 'solicitadoPor', as: 'solicitante' });
  LoteAreaSolicitud.belongsTo(User, { foreignKey: 'resueltoPor', as: 'resolutor' });

  CategoriaPlanta.hasMany(Planta, { foreignKey: 'categoriaPlantaId', as: 'plantas' });
  Planta.belongsTo(CategoriaPlanta, { foreignKey: 'categoriaPlantaId', as: 'categoriaPlanta' });

  // Evaluaciones
  Planta.hasMany(Evaluacion, { foreignKey: 'plantaId', as: 'evaluaciones' });
  Evaluacion.belongsTo(Planta, { foreignKey: 'plantaId', as: 'planta' });

  User.hasMany(Evaluacion, { foreignKey: 'usuarioId', as: 'evaluaciones' });
  Evaluacion.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });

  TipoEvaluacion.hasMany(Evaluacion, { foreignKey: 'tipoEvaluacionId', as: 'evaluaciones' });
  Evaluacion.belongsTo(TipoEvaluacion, { foreignKey: 'tipoEvaluacionId', as: 'tipoEvaluacion' });

  Semana.hasMany(Evaluacion, { foreignKey: 'semanaId', as: 'evaluaciones' });
  Evaluacion.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  // Infección (1:1 con evaluación) + hojas infectadas (1:N con infección)
  Evaluacion.hasOne(Infeccion, { foreignKey: 'evaluacionId', as: 'infeccion' });
  Infeccion.belongsTo(Evaluacion, { foreignKey: 'evaluacionId', as: 'evaluacion' });

  Infeccion.hasMany(HojaInfectada, { foreignKey: 'infeccionId', as: 'hojas' });
  HojaInfectada.belongsTo(Infeccion, { foreignKey: 'infeccionId', as: 'infeccion' });

  // Conteo de hojas (1:1 con evaluación, referencia semana de embolse)
  Evaluacion.hasOne(ConteoHojas, { foreignKey: 'evaluacionId', as: 'conteoHojas' });
  ConteoHojas.belongsTo(Evaluacion, { foreignKey: 'evaluacionId', as: 'evaluacion' });
  Semana.hasMany(ConteoHojas, { foreignKey: 'semanaEmbolseId', as: 'conteosEmbolse' });
  ConteoHojas.belongsTo(Semana, { foreignKey: 'semanaEmbolseId', as: 'semanaEmbolse' });

  // Suma bruta (1:1 con evaluación) + estadios por hoja (1:N con suma bruta)
  Finca.hasMany(FincaCapaMapa, { foreignKey: 'fincaId', as: 'capasMapa' });
  FincaCapaMapa.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  Lote.hasMany(FincaCapaMapa, { foreignKey: 'loteId', as: 'capasMapa' });
  FincaCapaMapa.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  Evaluacion.hasOne(EmisionFoliar, { foreignKey: 'evaluacionId', as: 'emisionFoliar' });
  EmisionFoliar.belongsTo(Evaluacion, { foreignKey: 'evaluacionId', as: 'evaluacion' });

  Evaluacion.hasOne(SumaBruta, { foreignKey: 'evaluacionId', as: 'sumaBruta' });
  SumaBruta.belongsTo(Evaluacion, { foreignKey: 'evaluacionId', as: 'evaluacion' });

  SumaBruta.hasMany(EstadioHoja, { foreignKey: 'sumaBrutaId', as: 'estadios' });
  EstadioHoja.belongsTo(SumaBruta, { foreignKey: 'sumaBrutaId', as: 'sumaBruta' });

  // Inventario de racimos embolsados: movimientos por cohorte (finca + lote
  // + semana de embolse). EMBOLSE suma; REPIQUE/RECUSE/PROCESADO restan.
  Finca.hasMany(RacimoMovimiento, { foreignKey: 'fincaId', as: 'racimoMovimientos' });
  RacimoMovimiento.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  RacimoCargue.hasMany(RacimoMovimiento, { foreignKey: 'cargueId', as: 'movimientosCargue' });
  RacimoMovimiento.belongsTo(RacimoCargue, { foreignKey: 'cargueId', as: 'cargue' });
  RacimoCargue.belongsTo(User, { foreignKey: 'createdBy', as: 'creador' });
  RacimoCargue.belongsTo(User, { foreignKey: 'revertidoPor', as: 'revertidor' });

  Lote.hasMany(RacimoMovimiento, { foreignKey: 'loteId', as: 'racimoMovimientos' });
  RacimoMovimiento.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  Semana.hasMany(RacimoMovimiento, { foreignKey: 'semanaEmbolseId', as: 'racimosEmbolsados' });
  RacimoMovimiento.belongsTo(Semana, { foreignKey: 'semanaEmbolseId', as: 'semanaEmbolse' });

  Semana.hasMany(RacimoMovimiento, { foreignKey: 'semanaRegistroId', as: 'racimosRegistrados' });
  RacimoMovimiento.belongsTo(Semana, { foreignKey: 'semanaRegistroId', as: 'semanaRegistro' });

  MotivoRepique.hasMany(RacimoMovimiento, { foreignKey: 'motivoRepiqueId', as: 'movimientos' });
  RacimoMovimiento.belongsTo(MotivoRepique, { foreignKey: 'motivoRepiqueId', as: 'motivoRepique' });

  MotivoRecuse.hasMany(RacimoMovimiento, { foreignKey: 'motivoRecuseId', as: 'movimientos' });
  RacimoMovimiento.belongsTo(MotivoRecuse, { foreignKey: 'motivoRecuseId', as: 'motivoRecuse' });

  // Liquidación de semana por finca — informativa (no bloquea registro).
  Finca.hasMany(FincaSemanaLiquidacion, { foreignKey: 'fincaId', as: 'liquidaciones' });
  FincaSemanaLiquidacion.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Semana.hasMany(FincaSemanaLiquidacion, { foreignKey: 'semanaId', as: 'liquidacionesFinca' });
  FincaSemanaLiquidacion.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  // Producción semanal: cajas de 20kg por finca y semana
  Finca.hasMany(ProduccionSemanal, { foreignKey: 'fincaId', as: 'produccionSemanal' });
  ProduccionSemanal.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Semana.hasMany(ProduccionSemanal, { foreignKey: 'semanaId', as: 'produccionSemanal' });
  ProduccionSemanal.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  // Estimaciones de cajas por finca y semana (propias de cada usuario)
  Finca.hasMany(EstimacionFinca, { foreignKey: 'fincaId', as: 'estimaciones' });
  EstimacionFinca.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Semana.hasMany(EstimacionFinca, { foreignKey: 'semanaId', as: 'estimaciones' });
  EstimacionFinca.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  // Auditoría — Fase 2 (maestras con deleted_by, transaccionales sin deleted_by)
  withAuditAssociations(Finca);
  withAuditAssociations(GrupoFinca);
  withAuditAssociations(Zona);
  withAuditAssociations(ObjetivoEvaluacion);
  withAuditAssociations(Lote);
  withAuditAssociations(LoteAreaConfig);
  withAuditAssociations(Planta);
  withAuditAssociations(CategoriaPlanta);
  withAuditAssociations(TipoEvaluacion);
  withAuditAssociations(Semana);
  withAuditAssociationsNoDelete(Evaluacion);
  withAuditAssociationsNoDelete(Infeccion);
  withAuditAssociationsNoDelete(HojaInfectada);
  withAuditAssociationsNoDelete(ConteoHojas);
  withAuditAssociationsNoDelete(SumaBruta);
  withAuditAssociationsNoDelete(EmisionFoliar);
  withAuditAssociations(FincaCapaMapa);
  withAuditAssociationsNoDelete(EstadioHoja);
  withAuditAssociations(MotivoRepique);
  withAuditAssociations(MotivoRecuse);
  withAuditAssociations(RacimoMovimiento);
  withAuditAssociations(PrecalibracionRegistro);
  withAuditAssociations(PrecalibracionSesion);
  withAuditAssociations(PrecalibracionEstimacion);

  // Proyección anual: escenarios y su plan de hectáreas nuevas por finca y semana de entrada.
  withAuditAssociations(ProyeccionEscenario);
  ProyeccionEscenario.hasMany(ProyeccionArea, { foreignKey: 'escenarioId', as: 'areas' });
  ProyeccionArea.belongsTo(ProyeccionEscenario, { foreignKey: 'escenarioId', as: 'escenario' });
  ProyeccionArea.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  ProyeccionArea.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });
  ProyeccionEscenario.hasMany(ProyeccionProducto, { foreignKey: 'escenarioId', as: 'productos' });
  ProyeccionProducto.belongsTo(ProyeccionEscenario, { foreignKey: 'escenarioId', as: 'escenario' });
  ProyeccionProducto.belongsTo(Producto, { foreignKey: 'productoId', as: 'producto' });
  withAuditAssociations(ProduccionSemanal);
  withAuditAssociations(EstimacionFinca);
  EvaluacionRecorrido.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  EvaluacionRecorrido.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  EvaluacionRecorrido.hasMany(EvaluacionRecorridoPunto, { foreignKey: 'recorridoId', as: 'puntos' });
  EvaluacionRecorridoPunto.belongsTo(EvaluacionRecorrido, { foreignKey: 'recorridoId', as: 'recorrido' });
  EstimacionFincaCambio.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  EstimacionFincaCambio.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });
  EstimacionFincaCambio.belongsTo(User, { foreignKey: 'solicitadoBy', as: 'solicitadoPor' });
  EstimacionFincaCambio.belongsTo(User, { foreignKey: 'resueltoBy', as: 'resueltoPor' });

  // Calendario de Labores: CategoriaLabor -> Labor -> LaborSerie -> (LaborSerieLote | LaborOcurrencia)
  CategoriaLabor.hasMany(Labor, { foreignKey: 'categoriaLaborId', as: 'labores' });
  Labor.belongsTo(CategoriaLabor, { foreignKey: 'categoriaLaborId', as: 'categoria' });

  Labor.hasMany(LaborSerie, { foreignKey: 'laborId', as: 'series' });
  LaborSerie.belongsTo(Labor, { foreignKey: 'laborId', as: 'labor' });

  Finca.hasMany(LaborSerie, { foreignKey: 'fincaId', as: 'laborSeries' });
  LaborSerie.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Lote.hasMany(LaborSerie, { foreignKey: 'loteId', as: 'laborSeries' });
  LaborSerie.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  LaborSerie.hasMany(LaborSerieLote, { foreignKey: 'laborSerieId', as: 'lotesRotacion' });
  LaborSerieLote.belongsTo(LaborSerie, { foreignKey: 'laborSerieId', as: 'serie' });
  Lote.hasMany(LaborSerieLote, { foreignKey: 'loteId', as: 'laborSerieLotes' });
  LaborSerieLote.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  LaborSerie.hasMany(LaborOcurrencia, { foreignKey: 'serieId', as: 'ocurrencias' });
  LaborOcurrencia.belongsTo(LaborSerie, { foreignKey: 'serieId', as: 'serie' });

  Finca.hasMany(LaborOcurrencia, { foreignKey: 'fincaId', as: 'laborOcurrencias' });
  LaborOcurrencia.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Lote.hasMany(LaborOcurrencia, { foreignKey: 'loteId', as: 'laborOcurrencias' });
  LaborOcurrencia.belongsTo(Lote, { foreignKey: 'loteId', as: 'lote' });

  Labor.hasMany(LaborOcurrencia, { foreignKey: 'laborId', as: 'ocurrencias' });
  LaborOcurrencia.belongsTo(Labor, { foreignKey: 'laborId', as: 'labor' });

  withAuditAssociations(CategoriaLabor);
  withAuditAssociations(Labor);
  withAuditAssociations(LaborSerie);
  withAuditAssociations(LaborOcurrencia);

  // Valores configurables por estadio de Sigatoka para el cálculo de Suma Bruta.
  withAuditAssociations(EstadioSigatoka);

  // Colaboradores (trabajadores de campo, sin login) y su calificación
  // (1-5) por Labor — de acá sale la lista de responsables sugeridos.
  Finca.hasMany(Colaborador, { foreignKey: 'fincaId', as: 'colaboradores' });
  Colaborador.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  // Un colaborador puede tener (o no) un usuario del sistema.
  User.hasOne(Colaborador, { foreignKey: 'userId', as: 'colaborador' });

  Colaborador.hasMany(ColaboradorLabor, { foreignKey: 'colaboradorId', as: 'labores' });
  ColaboradorLabor.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });

  Labor.hasMany(ColaboradorLabor, { foreignKey: 'laborId', as: 'colaboradorLabores' });
  ColaboradorLabor.belongsTo(Labor, { foreignKey: 'laborId', as: 'labor' });

  Colaborador.hasMany(ColaboradorRostro, { foreignKey: 'colaboradorId', as: 'rostros' });
  ColaboradorRostro.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });
  Colaborador.belongsTo(User, { foreignKey: 'userId', as: 'usuario' });

  Colaborador.hasMany(AsistenciaMarcacion, { foreignKey: 'colaboradorId', as: 'marcaciones' });
  AsistenciaMarcacion.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });
  Finca.hasMany(AsistenciaMarcacion, { foreignKey: 'fincaId', as: 'marcacionesAsistencia' });
  AsistenciaMarcacion.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  AsistenciaLugar.hasMany(AsistenciaMarcacion, { foreignKey: 'lugarId', as: 'marcaciones' });
  AsistenciaMarcacion.belongsTo(AsistenciaLugar, { foreignKey: 'lugarId', as: 'lugar' });
  AsistenciaMarcacion.belongsTo(User, { foreignKey: 'createdBy', as: 'creador', constraints: false });
  Colaborador.belongsTo(AsistenciaLugar, { foreignKey: 'lugarId', as: 'lugar' });
  Colaborador.hasMany(ColaboradorRostroSolicitud, { foreignKey: 'colaboradorId', as: 'solicitudesRostro' });
  ColaboradorRostroSolicitud.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });
  ColaboradorRostroSolicitud.belongsTo(User, { foreignKey: 'solicitadoPor', as: 'solicitante' });
  ColaboradorRostroSolicitud.belongsTo(User, { foreignKey: 'resueltoPor', as: 'resolutor' });

  withAuditAssociations(Colaborador);
  withAuditAssociations(AsistenciaMarcacion);
  withAuditAssociations(AsistenciaLugar);

  // Programación de Corte (cargue masivo de cuándo se espera cortar cada
  // finca y cuántas cajas se programan) — mismo patrón que ProduccionSemanal.
  Finca.hasMany(ProgramacionCorte, { foreignKey: 'fincaId', as: 'programacionesCorte' });
  ProgramacionCorte.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Semana.hasMany(ProgramacionCorte, { foreignKey: 'semanaId', as: 'programacionesCorte' });
  ProgramacionCorte.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  Producto.hasMany(ProgramacionCorte, { foreignKey: 'productoId', as: 'programacionesCorte' });
  ProgramacionCorte.belongsTo(Producto, { foreignKey: 'productoId', as: 'producto' });

  Finca.hasMany(RechazoCorte, { foreignKey: 'fincaId', as: 'rechazosCorte' });
  RechazoCorte.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Semana.hasMany(RechazoCorte, { foreignKey: 'semanaId', as: 'rechazosCorte' });
  RechazoCorte.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });

  Producto.hasMany(RechazoCorte, { foreignKey: 'productoId', as: 'rechazosCorte' });
  RechazoCorte.belongsTo(Producto, { foreignKey: 'productoId', as: 'producto' });

  withAuditAssociations(ProgramacionCorte);
  withAuditAssociations(Producto);

  // Comunicados: log inmutable, solo createdBy (ver comunicado.model.js).
  Comunicado.belongsTo(User, { foreignKey: 'createdBy', as: 'creadoPor' });

  // Precipitación Diaria — relaciones reales agregadas después (la tabla se
  // creó con SQL crudo, ver precipitacionDiaria.service.js y la migración
  // 20260821000003-fk-precipitacion-diaria).
  Finca.hasMany(PrecipitacionDiariaConfig, { foreignKey: 'fincaId', as: 'precipitacionDiariaConfigs' });
  PrecipitacionDiariaConfig.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  Role.hasMany(PrecipitacionDiariaConfig, { foreignKey: 'rolId', as: 'precipitacionDiariaConfigs' });
  PrecipitacionDiariaConfig.belongsTo(Role, { foreignKey: 'rolId', as: 'rol' });

  // FK apunta a semanas.uuid (no a semanas.id) — la columna ya se llamaba
  // semana_inicio_uuid antes de que existiera esta relación formal.
  Semana.hasMany(PrecipitacionDiariaConfig, { foreignKey: 'semanaInicioUuid', sourceKey: 'uuid', as: 'precipitacionDiariaConfigs' });
  PrecipitacionDiariaConfig.belongsTo(Semana, { foreignKey: 'semanaInicioUuid', targetKey: 'uuid', as: 'semanaInicio' });

  Finca.hasMany(PrecipitacionDiaria, { foreignKey: 'fincaId', as: 'precipitacionesDiarias' });
  PrecipitacionDiaria.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });

  User.hasMany(PrecipitacionDiaria, { foreignKey: 'usuarioId', as: 'precipitacionesDiarias' });
  PrecipitacionDiaria.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });

  // Inventarios - FASE 1: Catálogo
  ArticuloCategoria.hasMany(Articulo, { foreignKey: 'categoriaId', as: 'articulos' });
  Articulo.belongsTo(ArticuloCategoria, { foreignKey: 'categoriaId', as: 'categoria' });

  UnidadMedida.hasMany(Articulo, { foreignKey: 'unidadMedidaId', as: 'articulos' });
  Articulo.belongsTo(UnidadMedida, { foreignKey: 'unidadMedidaId', as: 'unidadMedida' });
  Articulo.belongsTo(UnidadMedida, { foreignKey: 'dosisUnidadId', as: 'dosisUnidad' });

  UnidadMedida.hasMany(UnidadConversion, { foreignKey: 'unidadOrigenId', as: 'conversionesOrigen' });
  UnidadMedida.hasMany(UnidadConversion, { foreignKey: 'unidadDestinoId', as: 'conversionesDestino' });
  UnidadConversion.belongsTo(UnidadMedida, { foreignKey: 'unidadOrigenId', as: 'unidadOrigen' });
  UnidadConversion.belongsTo(UnidadMedida, { foreignKey: 'unidadDestinoId', as: 'unidadDestino' });

  // Almacenes jerárquicos (self) + ubicación en finca + responsable
  Almacen.hasMany(Almacen, { foreignKey: 'parentId', as: 'hijos' });
  Almacen.hasMany(AlmacenPrecintoEvento, { foreignKey: 'almacenId', as: 'precintoEventos' });
  AlmacenPrecintoEvento.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  AlmacenPrecintoEvento.belongsTo(User, { foreignKey: 'createdBy', as: 'registradoPor' });
  Almacen.belongsTo(Almacen, { foreignKey: 'parentId', as: 'padre' });
  Almacen.belongsTo(Finca, { foreignKey: 'ubicacionFincaId', as: 'finca' });
  Finca.hasMany(Almacen, { foreignKey: 'ubicacionFincaId', as: 'almacenes' });
  Almacen.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });

  // Articulos <-> Almacenes (N:M) — a qué almacenes está asignado un
  // artículo. Sin ninguna fila acá, el artículo es visible en todos los
  // almacenes (ver utils/almacenScope.js).
  Articulo.belongsToMany(Almacen, {
    through: ArticuloAlmacen,
    foreignKey: 'articuloId',
    otherKey: 'almacenId',
    as: 'almacenes',
  });
  Almacen.belongsToMany(Articulo, {
    through: ArticuloAlmacen,
    foreignKey: 'almacenId',
    otherKey: 'articuloId',
    as: 'articulos',
  });
  ArticuloAlmacen.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  ArticuloAlmacen.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });

  // Articulos <-> Ingredientes Activos (N:M, opcional) — qué ingredientes
  // activos componen un insumo (ver ingredienteActivoInsumo.service.js).
  Articulo.belongsToMany(IngredienteActivo, {
    through: ArticuloIngredienteActivo,
    foreignKey: 'articuloId',
    otherKey: 'ingredienteActivoId',
    as: 'ingredientesActivos',
  });
  IngredienteActivo.belongsToMany(Articulo, {
    through: ArticuloIngredienteActivo,
    foreignKey: 'ingredienteActivoId',
    otherKey: 'articuloId',
    as: 'articulos',
  });
  ArticuloIngredienteActivo.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  ArticuloIngredienteActivo.belongsTo(IngredienteActivo, { foreignKey: 'ingredienteActivoId', as: 'ingredienteActivo' });
  // Clasificación FRAC: ingrediente → grupo químico → código FRAC.
  GrupoQuimico.belongsTo(FracCodigo, { foreignKey: 'fracCodigoId', as: 'frac' });
  FracCodigo.hasMany(GrupoQuimico, { foreignKey: 'fracCodigoId', as: 'grupos' });
  IngredienteActivo.belongsTo(GrupoQuimico, { foreignKey: 'grupoQuimicoId', as: 'grupoQuimico' });
  GrupoQuimico.hasMany(IngredienteActivo, { foreignKey: 'grupoQuimicoId', as: 'ingredientes' });

  withAuditAssociations(ArticuloCategoria);
  withAuditAssociations(Articulo);
  withAuditAssociations(UnidadMedida);
  withAuditAssociations(Almacen);
  withAuditAssociationsNoDelete(UnidadConversion);

  // Inventarios - FASE 2: Motor de movimientos
  withAuditAssociations(Motivo);
  Almacen.hasMany(MovimientoInventario, { foreignKey: 'almacenId', as: 'movimientos' });
  MovimientoInventario.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Articulo.hasMany(MovimientoInventario, { foreignKey: 'articuloId', as: 'movimientos' });
  MovimientoInventario.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  UnidadMedida.hasMany(MovimientoInventario, { foreignKey: 'unidadId', as: 'movimientos' });
  MovimientoInventario.belongsTo(UnidadMedida, { foreignKey: 'unidadId', as: 'unidad' });
  Motivo.hasMany(MovimientoInventario, { foreignKey: 'motivoId', as: 'movimientos' });
  MovimientoInventario.belongsTo(Motivo, { foreignKey: 'motivoId', as: 'motivo' });
  MovimientoInventario.belongsTo(Proveedor, { foreignKey: 'proveedorId', as: 'proveedor' });
  User.hasMany(MovimientoInventario, { foreignKey: 'usuarioId', as: 'movimientosInventario' });
  MovimientoInventario.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });

  // Cache de saldo por (almacén, producto) — ver stock.helper.js. La fuente
  // de verdad sigue siendo movimientos_inventario (kárdex); esto solo evita
  // recalcular SUM() sobre todo el histórico en cada lectura/escritura.
  Almacen.hasMany(Existencia, { foreignKey: 'almacenId', as: 'existencias' });
  Existencia.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Articulo.hasMany(Existencia, { foreignKey: 'articuloId', as: 'existencias' });
  Existencia.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });

  // Conteos (toma de inventario físico) por almacén.
  ConteoInventario.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Almacen.hasMany(ConteoInventario, { foreignKey: 'almacenId', as: 'conteos' });
  ConteoInventario.belongsTo(ArticuloCategoria, { foreignKey: 'categoriaId', as: 'categoria' });
  ConteoInventario.belongsTo(Motivo, { foreignKey: 'motivoId', as: 'motivo' });
  ConteoInventario.hasMany(ConteoInventarioDetalle, { foreignKey: 'conteoId', as: 'detalle' });
  ConteoInventarioDetalle.belongsTo(ConteoInventario, { foreignKey: 'conteoId', as: 'conteo' });
  ConteoInventarioDetalle.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });

  // Inventarios - FASE 3: Mezclas y Elaboraciones
  Mezcla.hasMany(MezclaVersion, { foreignKey: 'mezclaId', as: 'versiones' });
  MezclaVersion.belongsTo(Mezcla, { foreignKey: 'mezclaId', as: 'mezcla' });

  MezclaVersion.hasMany(MezclaComponente, { foreignKey: 'mezclaVersionId', as: 'componentes' });
  MezclaComponente.belongsTo(MezclaVersion, { foreignKey: 'mezclaVersionId', as: 'version' });

  Mezcla.belongsTo(Articulo, { foreignKey: 'articuloElaboradoId', as: 'articuloElaborado' });
  Articulo.hasMany(Mezcla, { foreignKey: 'articuloElaboradoId', as: 'mezclas' });

  Mezcla.belongsTo(UnidadMedida, { foreignKey: 'unidadRendimientoId', as: 'unidadRendimiento' });
  Mezcla.belongsTo(UnidadMedida, { foreignKey: 'dosisPorHectareaUnidadId', as: 'dosisPorHectareaUnidad' });
  UnidadMedida.hasMany(Mezcla, { foreignKey: 'unidadRendimientoId', as: 'mezclasRendimiento' });

  MezclaComponente.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  Articulo.hasMany(MezclaComponente, { foreignKey: 'articuloId', as: 'mezclaComponentes' });

  MezclaComponente.belongsTo(UnidadMedida, { foreignKey: 'unidadId', as: 'unidad' });
  UnidadMedida.hasMany(MezclaComponente, { foreignKey: 'unidadId', as: 'mezclaComponentes' });

  MezclaVersion.hasMany(Elaboracion, { foreignKey: 'mezclaVersionId', as: 'elaboraciones' });
  Elaboracion.belongsTo(MezclaVersion, { foreignKey: 'mezclaVersionId', as: 'version' });

  Elaboracion.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Almacen.hasMany(Elaboracion, { foreignKey: 'almacenId', as: 'elaboraciones' });

  Elaboracion.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  User.hasMany(Elaboracion, { foreignKey: 'usuarioId', as: 'elaboraciones' });

  // Prueba de laboratorio (MezclaVersion extendida): almacén de donde
  // consume, elaboración a la que dio lugar (trazabilidad inversa),
  // etapas de medición y fotos de evidencia.
  MezclaVersion.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Almacen.hasMany(MezclaVersion, { foreignKey: 'almacenId', as: 'pruebasMezcla' });

  MezclaVersion.belongsTo(Elaboracion, { foreignKey: 'elaboracionId', as: 'elaboracionGenerada' });
  Elaboracion.hasOne(MezclaVersion, { foreignKey: 'elaboracionId', as: 'pruebaOrigen' });

  MezclaVersion.belongsTo(User, { foreignKey: 'createdBy', as: 'operador' });
  MezclaVersion.belongsTo(User, { foreignKey: 'finalizadaPorId', as: 'finalizadaPor' });
  MezclaVersion.belongsTo(User, { foreignKey: 'aprobadaPorId', as: 'aprobadaPor' });

  MezclaVersion.hasMany(MezclaEtapa, { foreignKey: 'mezclaVersionId', as: 'etapas' });
  MezclaEtapa.belongsTo(MezclaVersion, { foreignKey: 'mezclaVersionId', as: 'version' });

  MezclaEtapa.belongsTo(MezclaComponente, { foreignKey: 'componenteId', as: 'componente' });
  MezclaComponente.hasMany(MezclaEtapa, { foreignKey: 'componenteId', as: 'etapas' });

  // Insumo puntual de una corrección de pH (ej. regulador de pH) — distinto
  // de `componente`, que apunta a la receta permanente (mezcla_componentes).
  MezclaEtapa.belongsTo(Articulo, { foreignKey: 'articuloCorreccionId', as: 'articuloCorreccion' });
  MezclaEtapa.belongsTo(UnidadMedida, { foreignKey: 'unidadCorreccionId', as: 'unidadCorreccion' });

  MezclaEtapa.belongsTo(User, { foreignKey: 'createdBy', as: 'creadoPor' });

  MezclaVersion.hasMany(MezclaFoto, { foreignKey: 'mezclaVersionId', as: 'fotos' });
  MezclaFoto.belongsTo(MezclaVersion, { foreignKey: 'mezclaVersionId', as: 'version' });

  MezclaEtapa.hasMany(MezclaFoto, { foreignKey: 'mezclaEtapaId', as: 'fotos' });
  MezclaFoto.belongsTo(MezclaEtapa, { foreignKey: 'mezclaEtapaId', as: 'etapa' });

  MezclaVersion.hasMany(MezclaHomogeneidad, { foreignKey: 'mezclaVersionId', as: 'homogeneidad' });
  MezclaHomogeneidad.belongsTo(MezclaVersion, { foreignKey: 'mezclaVersionId', as: 'version' });
  MezclaHomogeneidad.hasMany(MezclaFoto, { foreignKey: 'mezclaHomogeneidadId', as: 'fotos' });
  MezclaFoto.belongsTo(MezclaHomogeneidad, { foreignKey: 'mezclaHomogeneidadId', as: 'homogeneidad' });
  MezclaHomogeneidad.belongsTo(User, { foreignKey: 'createdBy', as: 'creadoPor' });

  withAuditAssociations(Mezcla);

  // Inventarios - FASE 4: Proformas
  Proforma.hasMany(ProformaDetalle, { foreignKey: 'proformaId', as: 'detalles' });
  ProformaDetalle.belongsTo(Proforma, { foreignKey: 'proformaId', as: 'proforma' });
  ProformaDetalle.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  Articulo.hasMany(ProformaDetalle, { foreignKey: 'articuloId', as: 'proformaDetalles' });
  Proforma.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  User.hasMany(Proforma, { foreignKey: 'usuarioId', as: 'proformas' });
  withAuditAssociations(Proforma);

  // Factura real, generada al convertir una proforma (proforma.service.js#convertir).
  Proforma.hasOne(Factura, { foreignKey: 'proformaId', as: 'factura' });
  Factura.belongsTo(Proforma, { foreignKey: 'proformaId', as: 'proforma' });
  Factura.hasMany(FacturaDetalle, { foreignKey: 'facturaId', as: 'detalles' });
  FacturaDetalle.belongsTo(Factura, { foreignKey: 'facturaId', as: 'factura' });
  FacturaDetalle.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  Articulo.hasMany(FacturaDetalle, { foreignKey: 'articuloId', as: 'facturaDetalles' });
  Factura.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  User.hasMany(Factura, { foreignKey: 'usuarioId', as: 'facturas' });
  // Sin soft-delete: una factura emitida no se borra, se ANULA (ver `estado`).
  withAuditAssociationsNoDelete(Factura);

  // Inventarios - FASE 5: Equipos + repuestos compatibles
  Equipo.belongsTo(EquipoTipo, { foreignKey: 'tipoId', as: 'tipo' });
  EquipoTipo.hasMany(Equipo, { foreignKey: 'tipoId', as: 'equipos' });
  withAuditAssociations(EquipoTipo);
  Equipo.belongsTo(Almacen, { foreignKey: 'ubicacionId', as: 'ubicacion' });
  Almacen.hasMany(Equipo, { foreignKey: 'ubicacionId', as: 'equiposUbicados' });
  Equipo.belongsTo(Almacen, { foreignKey: 'centroCostoId', as: 'centroCosto' });
  Almacen.hasMany(Equipo, { foreignKey: 'centroCostoId', as: 'equiposCentroCosto' });
  Equipo.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  User.hasMany(Equipo, { foreignKey: 'responsableId', as: 'equiposResponsables' });
  // M2M repuestos compatibles
  Equipo.belongsToMany(Articulo, { through: EquipoComponente, foreignKey: 'equipoId', otherKey: 'articuloId', as: 'repuestosCompatibles' });
  Articulo.belongsToMany(Equipo, { through: EquipoComponente, foreignKey: 'articuloId', otherKey: 'equipoId', as: 'equiposCompatibles' });
  EquipoComponente.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  EquipoComponente.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  Equipo.hasMany(EquipoComponente, { foreignKey: 'equipoId', as: 'componentes' });
  Articulo.hasMany(EquipoComponente, { foreignKey: 'articuloId', as: 'equipoComponentes' });
  withAuditAssociations(Equipo);

  // Inventarios - FASE 6: Mantenimiento
  PlanMantenimiento.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  Equipo.hasMany(PlanMantenimiento, { foreignKey: 'equipoId', as: 'planesMantenimiento' });
  Equipo.hasMany(LecturaEquipo, { foreignKey: 'equipoId', as: 'lecturas' });

  // Checklist de mantenimiento: plantillas (plan -> plantilla), checklist y hallazgos de cada orden, partes con serie, participantes y adjuntos.
  ChecklistPlantilla.hasMany(ChecklistPlantillaItem, { foreignKey: 'plantillaId', as: 'items' });
  ChecklistPlantillaItem.belongsTo(ChecklistPlantilla, { foreignKey: 'plantillaId', as: 'plantilla' });
  PlanMantenimiento.belongsTo(ChecklistPlantilla, { foreignKey: 'plantillaId', as: 'plantilla' });
  OrdenMantenimiento.hasMany(OrdenChecklistItem, { foreignKey: 'ordenId', as: 'checklist' });
  OrdenChecklistItem.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'ordenMantenimiento' }); // no 'orden': choca con el atributo `orden` (posición del ítem)
  OrdenMantenimiento.hasMany(OrdenHallazgo, { foreignKey: 'ordenId', as: 'hallazgos' });
  OrdenHallazgo.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  OrdenHallazgo.belongsTo(OrdenChecklistItem, { foreignKey: 'checklistItemId', as: 'checklistItem' });
  OrdenHallazgo.belongsTo(ProgramacionMantenimiento, { foreignKey: 'programacionId', as: 'programacion' });
  OrdenHallazgo.belongsTo(ParteEquipo, { foreignKey: 'parteId', as: 'parte' });
  OrdenMantenimiento.hasMany(OrdenParticipante, { foreignKey: 'ordenId', as: 'participantes' });
  OrdenMantenimiento.belongsTo(Proveedor, { foreignKey: 'proveedorId', as: 'proveedor' });
  OrdenMantenimiento.hasMany(OrdenAdjunto, { foreignKey: 'ordenId', as: 'adjuntos' });
  OrdenAdjunto.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  Equipo.hasMany(ParteEquipo, { foreignKey: 'equipoId', as: 'partes' });
  ParteEquipo.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  ParteEquipo.hasMany(ParteEquipoRegistro, { foreignKey: 'parteId', as: 'registros' });
  ParteEquipoRegistro.belongsTo(ParteEquipo, { foreignKey: 'parteId', as: 'parte' });
  ParteEquipoRegistro.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  LecturaEquipo.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  LecturaEquipo.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  withAuditAssociations(PlanMantenimiento);

  ProgramacionMantenimiento.belongsTo(PlanMantenimiento, { foreignKey: 'planId', as: 'plan' });
  PlanMantenimiento.hasMany(ProgramacionMantenimiento, { foreignKey: 'planId', as: 'programaciones' });
  ProgramacionMantenimiento.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  Equipo.hasMany(ProgramacionMantenimiento, { foreignKey: 'equipoId', as: 'programacionesMantenimiento' });
  ProgramacionMantenimiento.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  User.hasMany(ProgramacionMantenimiento, { foreignKey: 'responsableId', as: 'programacionesMantenimiento' });
  withAuditAssociations(ProgramacionMantenimiento);

  OrdenMantenimiento.belongsTo(Equipo, { foreignKey: 'equipoId', as: 'equipo' });
  Equipo.hasMany(OrdenMantenimiento, { foreignKey: 'equipoId', as: 'ordenesMantenimiento' });
  OrdenMantenimiento.belongsTo(PlanMantenimiento, { foreignKey: 'planId', as: 'plan' });
  PlanMantenimiento.hasMany(OrdenMantenimiento, { foreignKey: 'planId', as: 'ordenes' });
  OrdenMantenimiento.belongsTo(ProgramacionMantenimiento, { foreignKey: 'programacionId', as: 'programacion' });
  ProgramacionMantenimiento.hasMany(OrdenMantenimiento, { foreignKey: 'programacionId', as: 'ordenes' });
  OrdenMantenimiento.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  Almacen.hasMany(OrdenMantenimiento, { foreignKey: 'almacenId', as: 'ordenesMantenimiento' });
  OrdenMantenimiento.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });
  User.hasMany(OrdenMantenimiento, { foreignKey: 'responsableId', as: 'ordenesResponsables' });
  OrdenMantenimiento.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  User.hasMany(OrdenMantenimiento, { foreignKey: 'usuarioId', as: 'ordenesCreadas' });

  OrdenDetalle.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  OrdenMantenimiento.hasMany(OrdenDetalle, { foreignKey: 'ordenId', as: 'detalles' });
  OrdenDetalle.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  Articulo.hasMany(OrdenDetalle, { foreignKey: 'articuloId', as: 'ordenDetalles' });
  OrdenDetalle.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });

  OrdenManoObra.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  OrdenMantenimiento.hasMany(OrdenManoObra, { foreignKey: 'ordenId', as: 'manoObra' });
  OrdenManoObra.belongsTo(User, { foreignKey: 'responsableId', as: 'responsable' });

  OrdenServicio.belongsTo(OrdenMantenimiento, { foreignKey: 'ordenId', as: 'orden' });
  OrdenMantenimiento.hasMany(OrdenServicio, { foreignKey: 'ordenId', as: 'servicios' });

  OrdenServicio.belongsTo(Proveedor, { foreignKey: 'proveedorId', as: 'proveedorRef' });
  Proveedor.hasMany(OrdenServicio, { foreignKey: 'proveedorId', as: 'servicios' });
  withAuditAssociations(Proveedor);

  withAuditAssociations(OrdenMantenimiento);

  // Programación de Aspersiones (Sanidad Vegetal) — cabecera con la finca,
  // fecha (resuelve semana), mezcla usada (con su receta/dosis) y almacén de
  // donde se descuentan los insumos al ejecutarse.
  AspersionProgramacion.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  AspersionProgramacion.belongsTo(Pista, { foreignKey: 'pistaId', as: 'pista' });

  // Cargo (maestro): uno por usuario y por colaborador; su nombre también se copia en la columna `cargo`.
  User.belongsTo(Cargo, { foreignKey: 'cargoId', as: 'cargoEtiqueta' });
  Colaborador.belongsTo(Cargo, { foreignKey: 'cargoId', as: 'cargoEtiqueta' });
  withAuditAssociations(Pista);
  Finca.hasMany(AspersionProgramacion, { foreignKey: 'fincaId', as: 'aspersiones' });
  AspersionProgramacion.belongsTo(Semana, { foreignKey: 'semanaId', as: 'semana' });
  AspersionProgramacion.belongsTo(Mezcla, { foreignKey: 'mezclaId', as: 'mezcla' });
  Mezcla.hasMany(AspersionProgramacion, { foreignKey: 'mezclaId', as: 'aspersiones' });
  AspersionProgramacion.belongsTo(Almacen, { foreignKey: 'almacenId', as: 'almacen' });
  AspersionProgramacion.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  AspersionProgramacion.belongsTo(User, { foreignKey: 'revisadoPorId', as: 'revisadoPor' });
  AspersionProgramacion.belongsTo(AspersionSello, { foreignKey: 'selloId', as: 'sello' });
  AspersionProgramacion.hasMany(AspersionSelloVerificacion, { foreignKey: 'aspersionProgramacionId', as: 'verificacionesSello' });
  AspersionSelloVerificacion.belongsTo(User, { foreignKey: 'createdBy', as: 'verificadoPor' });
  AspersionSello.belongsTo(User, { foreignKey: 'createdBy', as: 'selladoPor' });
  AspersionSello.belongsTo(AspersionProgramacion, { foreignKey: 'aspersionProgramacionId', as: 'aspersion' });
  AspersionSelloVerificacion.belongsTo(User, { foreignKey: 'resueltaPorId', as: 'resueltaPor' });
  AspersionSelloVerificacion.belongsTo(AspersionProgramacion, { foreignKey: 'aspersionProgramacionId', as: 'aspersion' });
  withAuditAssociations(AspersionProgramacion);

  // Snapshot editable por línea de "cuánto insumo se va a consumir" (ver
  // aspersionProgramacionComponente.model.js) — independiente de la receta
  // viva de la mezcla, así ejecutar() no depende de que la receta no haya
  // cambiado entre programar y ejecutar.
  AspersionProgramacion.hasMany(AspersionProgramacionComponente, { foreignKey: 'aspersionProgramacionId', as: 'componentes' });
  AspersionProgramacionComponente.belongsTo(AspersionProgramacion, { foreignKey: 'aspersionProgramacionId', as: 'aspersion' });
  AspersionProgramacionComponente.belongsTo(Articulo, { foreignKey: 'articuloId', as: 'articulo' });
  AspersionProgramacionComponente.belongsTo(UnidadMedida, { foreignKey: 'unidadId', as: 'unidad' });

  // Comprobante de aplicación. Una aspersión ejecutada puede tener varios:
  // uno vigente (BORRADOR o EMITIDO) y los que se anularon (ver
  // comprobanteAspersion.service.js#anular/regenerar).
  ComprobanteAspersion.belongsTo(AspersionProgramacion, { foreignKey: 'aspersionProgramacionId', as: 'aspersion' });
  AspersionProgramacion.hasMany(ComprobanteAspersion, { foreignKey: 'aspersionProgramacionId', as: 'comprobantes' });
  ComprobanteAspersion.belongsTo(User, { foreignKey: 'ejecutadoPorId', as: 'ejecutadoPor' });
  ComprobanteAspersion.belongsTo(User, { foreignKey: 'emitidoPorId', as: 'emitidoPor' });
  ComprobanteAspersion.belongsTo(User, { foreignKey: 'anuladoPorId', as: 'anuladoPor' });
  // Piloto de dron y asistentes (colaboradores): cada uno suma las hectáreas aplicadas del comprobante.
  ComprobanteAspersion.belongsTo(Colaborador, { foreignKey: 'pilotoColaboradorId', as: 'pilotoColaborador' });
  ComprobanteAspersion.belongsTo(Colaborador, { foreignKey: 'pilotoVisibleColaboradorId', as: 'pilotoVisible' });
  ComprobanteAspersion.hasMany(ComprobanteAspersionParticipante, { foreignKey: 'comprobanteId', as: 'participantes' });
  ComprobanteAspersion.hasMany(ComprobanteAspersionParte, { foreignKey: 'comprobanteId', as: 'partes' });
  ComprobanteAspersion.hasMany(ComprobanteAspersionKml, { foreignKey: 'comprobanteId', as: 'kmls' });
  ComprobanteAspersionKml.belongsTo(ComprobanteAspersion, { foreignKey: 'comprobanteId', as: 'comprobante' });
  // Aspersión con dron dividida entre varios equipos (piloto + dron + asistentes); cada KML puede ser de un equipo.
  ComprobanteAspersion.hasMany(ComprobanteAspersionEquipo, { foreignKey: 'comprobanteId', as: 'equipos' });
  ComprobanteAspersionEquipo.belongsTo(ComprobanteAspersion, { foreignKey: 'comprobanteId', as: 'comprobante' });
  ComprobanteAspersionEquipo.belongsTo(Colaborador, { foreignKey: 'pilotoColaboradorId', as: 'pilotoColaborador' });
  ComprobanteAspersionEquipo.belongsTo(Colaborador, { foreignKey: 'pilotoVisibleColaboradorId', as: 'pilotoVisible' });
  ComprobanteAspersionKml.belongsTo(ComprobanteAspersionEquipo, { foreignKey: 'equipoId', as: 'equipo' });
  ComprobanteAspersionParte.belongsTo(AspersionProgramacion, { foreignKey: 'aspersionProgramacionId', as: 'aspersion' });
  ComprobanteAspersionParte.belongsTo(ComprobanteAspersion, { foreignKey: 'comprobanteId', as: 'comprobante' });
  AspersionCantidadAjuste.belongsTo(User, { foreignKey: 'usuarioId', as: 'usuario' });
  AsistenciaNovedad.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });
  AsistenciaNovedad.hasMany(AsistenciaNovedadSoporte, { foreignKey: 'novedadId', as: 'soportes' });
  AsistenciaNovedadSoporte.belongsTo(AsistenciaNovedad, { foreignKey: 'novedadId', as: 'novedad' });

  // Capacitaciones (Colaboradores).
  Capacitacion.belongsTo(Finca, { foreignKey: 'fincaId', as: 'finca' });
  Capacitacion.belongsTo(AsistenciaLugar, { foreignKey: 'lugarId', as: 'lugar', constraints: false });
  Capacitacion.belongsTo(User, { foreignKey: 'createdBy', as: 'creador', constraints: false });
  Capacitacion.hasMany(CapacitacionEnlace, { foreignKey: 'capacitacionId', as: 'enlaces' });
  Capacitacion.hasMany(CapacitacionPregunta, { foreignKey: 'capacitacionId', as: 'preguntas' });
  Capacitacion.hasMany(CapacitacionInvitado, { foreignKey: 'capacitacionId', as: 'invitados' });
  CapacitacionInvitado.belongsTo(Capacitacion, { foreignKey: 'capacitacionId', as: 'capacitacion' });
  CapacitacionInvitado.belongsTo(User, { foreignKey: 'userId', as: 'usuario', constraints: false });
  CapacitacionInvitado.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador', constraints: false });
  CapacitacionInvitado.hasMany(CapacitacionRespuesta, { foreignKey: 'invitadoId', as: 'respuestas' });
  CapacitacionRespuesta.belongsTo(CapacitacionPregunta, { foreignKey: 'preguntaId', as: 'pregunta' });
  ComprobanteAspersionParticipante.belongsTo(ComprobanteAspersion, { foreignKey: 'comprobanteId', as: 'comprobante' });
  ComprobanteAspersionParticipante.belongsTo(Colaborador, { foreignKey: 'colaboradorId', as: 'colaborador' });
  withAuditAssociations(ComprobanteAspersion);

  withAuditAssociations(IngredienteActivo);

  // Orden único de los insumos de una receta en toda la API (principal
  // primero, luego el orden en que se agregaron) — ver utils/ordenReceta.js.
  for (const modelo of [Mezcla, MezclaVersion, Elaboracion, AspersionProgramacion]) {
    modelo.addHook('afterFind', 'ordenarRecetas', ordenarRecetasAfterFind);
  }
};

export {
  User,
  Transportadora,
  CajaNacional,
  RegistroCajaNacional,
  CajaMenor,
  CertNorma,
  CertChecklistItem,
  CertCertificado,
  CertAuditoria,
  CertHallazgo,
  CertArchivo,
  CertAuditoriaRespuesta,
  CajaMenorGasto,
  CajaMenorLegalizacion,
  Pqr,
  PqrMensaje,
  PqrAdjunto,
  PqrCopia,
  Incidente,
  IncidenteAccion,
  IncidenteAdjunto,
  IncidenteCopia,
  CajaMenorSoporte,
  CajaMenorMovimiento,
  CajaMenorGastoConcepto,
  CajaMenorConcepto,
  CajaMenorUsuario,
  CajaMenorGastoRetencion,
  FincaProducto,
  Role,
  Permiso,
  MenuItem,
  RefreshToken,
  UsuarioRol,
  RolPermiso,
  UsuarioFinca,
  Finca,
  GrupoFinca,
  Zona,
  ObjetivoEvaluacion,
  ZonaFinca,
  Lote,
  Planta,
  CategoriaPlanta,
  TipoEvaluacion,
  Semana,
  Evaluacion,
  Infeccion,
  HojaInfectada,
  ConteoHojas,
  SumaBruta,
  EmisionFoliar,
  FincaCapaMapa,
  EstadioHoja,
  Configuracion,
  LoteAreaProduccion,
  LoteAreaConfig,
  LoteAreaOmitido,
  LoteAreaSolicitud,
  OpenMeteoClimaDiaria,
  MotivoRepique,
  MotivoRecuse,
  RacimoMovimiento,
  RacimoCargue,
  PrecalibracionRegistro,
  PrecalibracionSesion,
  PrecalibracionTraza,
  PrecalibracionEstimacion,
  ProyeccionEscenario,
  ProyeccionArea,
  ProyeccionProducto,
  ProduccionSemanal,
  EstimacionFinca,
  EstimacionFincaCambio,
  EvaluacionRecorrido,
  EvaluacionRecorridoPunto,
  CategoriaLabor,
  Labor,
  LaborSerie,
  LaborSerieLote,
  LaborOcurrencia,
  EstadioSigatoka,
  Colaborador,
  ColaboradorLabor,
  ColaboradorRostro,
  AsistenciaMarcacion,
  AsistenciaLugar,
  ColaboradorRostroSolicitud,
  Pista,
  Cargo,
  ProgramacionCorte,
  Producto,
  RechazoCorte,
  Comunicado,
  PrecipitacionDiariaConfig,
  PrecipitacionDiaria,
  Articulo,
  ArticuloCategoria,
  UnidadMedida,
  UnidadConversion,
  Almacen,
  Motivo,
  MovimientoInventario,
  Mezcla,
  MezclaVersion,
  MezclaComponente,
  MezclaEtapa,
  MezclaFoto,
  MezclaHomogeneidad,
  EstacionClimaDiaria,
  EstacionMeteorologica,
  EstacionMeteorologicaFinca,
  LecturaEquipo,
  ChecklistPlantilla,
  ChecklistPlantillaItem,
  OrdenChecklistItem,
  OrdenHallazgo,
  ParteEquipo,
  ParteEquipoRegistro,
  OrdenParticipante,
  OrdenAdjunto,
  Elaboracion,
  Proforma,
  ProformaDetalle,
  Equipo,
  EquipoTipo,
  FincaSemanaLiquidacion,
  EquipoComponente,
  PlanMantenimiento,
  ProgramacionMantenimiento,
  OrdenMantenimiento,
  OrdenDetalle,
  OrdenManoObra,
  OrdenServicio,
  Proveedor,
  Existencia,
  ConteoInventario,
  ConteoInventarioDetalle,
  Factura,
  FacturaDetalle,
  AspersionProgramacion,
  AspersionProgramacionComponente,
  AspersionSello,
  AspersionSelloVerificacion,
  AlmacenPrecintoEvento,
  ComprobanteAspersion,
  ComprobanteAspersionParticipante,
  ComprobanteAspersionParte,
  ComprobanteAspersionKml,
  ComprobanteAspersionEquipo,
  AspersionCantidadAjuste,
  AsistenciaAvisoJornada,
  AsistenciaAvisoSuperior,
  AsistenciaNovedad,
  AsistenciaNovedadSoporte,
  Capacitacion,
  CapacitacionEnlace,
  CapacitacionPregunta,
  CapacitacionInvitado,
  CapacitacionRespuesta,
  UsuarioLugar,
  IngredienteActivo,
  FracCodigo,
  GrupoQuimico,
  UsuarioAlmacen,
  ArticuloAlmacen,
  ArticuloIngredienteActivo,
};

export default setupAssociations;

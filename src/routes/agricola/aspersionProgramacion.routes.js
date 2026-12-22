import { Router } from 'express';
import { aspersionProgramacionController } from '../../controllers/agricola/aspersionProgramacion.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { requireAdmin } from '../../middlewares/requireAdmin.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadPdfsAvisoAspersion, uploadExcelAspersion, uploadBulkFile, uploadFotoSello } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  createAspersionSchema,
  updateAspersionSchema,
  getAspersionSchema,
  marcarEjecutadaSchema,
  reprogramarAspersionSchema,
  revertirEjecucionSchema,
  listAspersionSchema,
  ejecutarAspersionSchema,
  enviarCorreoAspersionSchema,
  listUsuariosFincaSchema,
  actualizarComponenteAspersionSchema,
  unirCicloSchema,
  prepararAspersionSchema,
  verificarSelloSchema,
  resolverNovedadSchema,
  fotoSelloSchema,
} from '../../validators/agricola/aspersionProgramacion.validator.js';

const router = Router();

router.get('/', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), validate(listAspersionSchema), aspersionProgramacionController.list);
// Config de quién recibe el aviso/cancelación por correo (además del
// destinatario puntual elegido al enviar) — Solo Administrador, mismo
// patrón que /evaluaciones/alertas-destinatarios.
router.get('/destinatarios', auth, requireAdmin, aspersionProgramacionController.getDestinatarios);
router.put('/destinatarios', auth, requireAdmin, aspersionProgramacionController.updateDestinatarios);
// Config de quién recibe el resumen semanal (Excel) — Solo Administrador.
router.get('/resumen-semanal/destinatarios', auth, requireAdmin, aspersionProgramacionController.getResumenSemanalDestinatarios);
router.put('/resumen-semanal/destinatarios', auth, requireAdmin, aspersionProgramacionController.updateResumenSemanalDestinatarios);
// "Enviar semana" del Calendario — adjunta el Excel armado en el navegador
// y lo manda a los destinatarios del resumen semanal.
router.post(
  '/resumen-semanal/enviar',
  auth,
  permission(PERMISSIONS.SANIDAD_ASPERSIONES_ENVIAR_CORREO),
  uploadExcelAspersion,
  aspersionProgramacionController.enviarResumenSemanal,
);
// Usuarios asignados a una finca — para el selector de "Administrador de
// finca" al programar (mismo permiso que crear: solo lo necesita quien va a
// programar una aspersión).
router.get(
  '/fincas/:fincaUuid/usuarios',
  auth,
  permission(PERMISSIONS.SANIDAD_ASPERSIONES_CREAR),
  validate(listUsuariosFincaSchema),
  aspersionProgramacionController.listUsuariosFinca,
);
// Lista de insumos para la hoja "Insumos" de la plantilla de cargue
// masivo — gated por el mismo permiso que ver aspersiones (no
// inventario.articulos.ver, que solo tiene Administrador).
router.get('/mezclas-referencia', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), aspersionProgramacionController.listMezclasReferencia);
router.post('/', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_CREAR), validate(createAspersionSchema), aspersionProgramacionController.create);
// Cargue masivo desde Excel/CSV — antes de /:uuid por el mismo motivo que
// /destinatarios y /fincas/:fincaUuid/usuarios arriba.
router.post('/bulk-upload', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_CREAR), uploadBulkFile, aspersionProgramacionController.bulkCrear);
router.get('/:uuid', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), validate(getAspersionSchema), aspersionProgramacionController.getByUuid);
router.put('/:uuid', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR), validate(updateAspersionSchema), aspersionProgramacionController.update);
router.patch(
  '/:uuid/componentes/:componenteUuid',
  auth,
  permission(PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR),
  validate(actualizarComponenteAspersionSchema),
  aspersionProgramacionController.actualizarComponente,
);
router.delete('/:uuid', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_ELIMINAR), validate(getAspersionSchema), aspersionProgramacionController.remove);
router.post('/:uuid/cancelar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_ELIMINAR), validate(getAspersionSchema), aspersionProgramacionController.cancelar);
// Cambiar la fecha y anunciarlo por correo.
router.post('/:uuid/revertir-ejecucion', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_REVERTIR), validate(revertirEjecucionSchema), aspersionProgramacionController.revertirEjecucion);
router.post('/:uuid/reprogramar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR), uploadPdfsAvisoAspersion, validate(reprogramarAspersionSchema), aspersionProgramacionController.reprogramar);
// Revisión de la programación (su firma va en el aviso de aspersión).
// Solo Administrador: deja la programación como Enviada sin mandar el correo (el aviso se dio por otro medio).
router.post('/:uuid/marcar-enviada', auth, requireAdmin, validate(getAspersionSchema), aspersionProgramacionController.marcarEnviada);
// Solo Administrador: pasa a Ejecutada SIN tocar el inventario (insumos ya descontados o cubiertos por un conteo físico posterior).
router.post('/:uuid/marcar-ejecutada', auth, requireAdmin, validate(marcarEjecutadaSchema), aspersionProgramacionController.marcarEjecutada);
router.post('/:uuid/revisar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_REVISAR), validate(getAspersionSchema), aspersionProgramacionController.revisar);
router.delete('/:uuid/revisar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_REVISAR), validate(getAspersionSchema), aspersionProgramacionController.quitarRevision);
router.get('/:uuid/historial', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), validate(getAspersionSchema), aspersionProgramacionController.historial);
router.get('/:uuid/ciclo', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), validate(getAspersionSchema), aspersionProgramacionController.getCiclo);
router.get('/:uuid/candidatas-ciclo', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VER), validate(getAspersionSchema), aspersionProgramacionController.candidatasCiclo);
router.post('/:uuid/unir-ciclo', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR), validate(unirCicloSchema), aspersionProgramacionController.unirCiclo);
router.post('/:uuid/separar-ciclo', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR), validate(getAspersionSchema), aspersionProgramacionController.separarCiclo);
// Dron: preparar y sellar la mezcla (sale de inventario), verificar el sello antes de asperjar, resolver novedades del sello.
router.post('/:uuid/preparar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR), uploadFotoSello, validate(prepararAspersionSchema), aspersionProgramacionController.preparar);
router.post('/:uuid/resellar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR), uploadFotoSello, validate(prepararAspersionSchema), aspersionProgramacionController.resellar);
router.post('/:uuid/revertir-preparacion', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR), validate(revertirEjecucionSchema), aspersionProgramacionController.revertirPreparacion);
router.post('/:uuid/verificar-sello', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_VERIFICAR_SELLO), uploadFotoSello, validate(verificarSelloSchema), aspersionProgramacionController.verificarSello);
router.post('/:uuid/resolver-novedad', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD), validate(resolverNovedadSchema), aspersionProgramacionController.resolverNovedad);
// Fotos del sello: las ven quienes verifican/ejecutan (para comparar con el sello actual) y quienes resuelven novedades.
router.get('/sellos/trazabilidad', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD, PERMISSIONS.SANIDAD_ASPERSIONES_VERIFICAR_SELLO, PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR), aspersionProgramacionController.trazabilidadSellos);
router.get('/sellos/fotos/:fotoUuid', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD, PERMISSIONS.SANIDAD_ASPERSIONES_VERIFICAR_SELLO, PERMISSIONS.SANIDAD_ASPERSIONES_EJECUTAR, PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR), validate(fotoSelloSchema), aspersionProgramacionController.fotoSello);
router.post('/:uuid/ejecutar', auth, permission(PERMISSIONS.SANIDAD_ASPERSIONES_EJECUTAR), validate(ejecutarAspersionSchema), aspersionProgramacionController.ejecutar);
// Destinatarios sugeridos (resueltos de Configuración → Destinatarios para
// la finca de esta programación) — para prellenar el modal de envío.
router.get(
  '/:uuid/destinatarios-sugeridos',
  auth,
  permission(PERMISSIONS.SANIDAD_ASPERSIONES_ENVIAR_CORREO),
  validate(getAspersionSchema),
  aspersionProgramacionController.getDestinatariosSugeridos,
);
// PDF armado en el navegador (jsPDF), adjuntado y enviado por correo — igual
// que labores-culturales/visitas/:uuid/correo-revision.
router.post(
  '/:uuid/correo',
  auth,
  permission(PERMISSIONS.SANIDAD_ASPERSIONES_ENVIAR_CORREO),
  uploadPdfsAvisoAspersion,
  validate(enviarCorreoAspersionSchema),
  aspersionProgramacionController.enviarCorreo,
);

export default router;

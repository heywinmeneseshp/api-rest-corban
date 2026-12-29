import { Router } from 'express';
import { racimoMovimientoController } from '../../controllers/agricola/racimoMovimiento.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadBulkFile } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  listRacimoMovimientosSchema,
  getRacimoMovimientoSchema,
  createRacimoMovimientoSchema,
  updateRacimoMovimientoSchema,
  createRacimoMovimientosEnLoteSchema,
  registrarAreaProduccionSchema,
  deleteRacimoMovimientosEnLoteSchema,
  inventarioRacimosSchema,
  resumenCohorteSchema,
  reporteSaldosSchema,
  reporteMovimientosSemanaSchema,
  reporteEscaleraSchema,
  reporteEmbolsesSchema,
  exportarMovimientosSchema,
  exportarReporteSemanalSchema,
} from '../../validators/agricola/racimoMovimiento.validator.js';

// Reportes → Producción: basta con tener la pantalla (no hace falta el permiso de datos de Racimos).
const PRODUCCION_MOVIMIENTOS = [PERMISSIONS.RACIMO_MOVIMIENTO_VER, PERMISSIONS.MENU_RACIMOS_MOVIMIENTOS_SEMANA];
const PRODUCCION_GRAFICOS = [
  PERMISSIONS.RACIMO_MOVIMIENTO_VER,
  PERMISSIONS.MENU_RACIMOS_MOVIMIENTOS_SEMANA,
  PERMISSIONS.MENU_RACIMOS_REPORTE_EMBOLSES,
  PERMISSIONS.MENU_RACIMOS_REPORTE_REPIQUES,
];

const router = Router();

/**
 * @openapi
 * /racimo-movimientos/bulk-progress/{token}:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Progreso en tiempo real del cargue masivo
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/bulk-progress/:token', auth, racimoMovimientoController.bulkProgress);

/**
 * @openapi
 * /racimo-movimientos/inventario:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Inventario de racimos embolsados por cohorte (finca + lote + semana de embolse)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/inventario',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(inventarioRacimosSchema),
  racimoMovimientoController.inventario,
);

/**
 * @openapi
 * /racimo-movimientos/resumen-cohorte:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Resumen (embolsado/repicado/recusado/procesado/saldo) de una cohorte puntual
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/resumen-cohorte',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(resumenCohorteSchema),
  racimoMovimientoController.resumenCohorte,
);

/**
 * @openapi
 * /racimo-movimientos:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Listar movimientos de racimos
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Movimientos de Racimos]
 *     summary: Registrar movimiento de racimos (embolse, repique, recuse o corte)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Creado }
 */
router.get(
  '/',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(listRacimoMovimientosSchema),
  racimoMovimientoController.list,
);
router.post(
  '/',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_CREAR),
  validate(createRacimoMovimientoSchema),
  racimoMovimientoController.create,
);

/**
 * @openapi
 * /racimo-movimientos/lote:
 *   post:
 *     tags: [Movimientos de Racimos]
 *     summary: Registrar varios movimientos de racimos en una sola transacción (todo o nada)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Creado }
 */
// Área en producción de un lote que intenta embolsar con 0 ha: la deja quien registra el embolse (sin exigirle el permiso de editar lotes).
router.post(
  '/area-produccion',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_CREAR),
  validate(registrarAreaProduccionSchema),
  racimoMovimientoController.registrarAreaProduccion,
);

router.post(
  '/lote',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_CREAR),
  validate(createRacimoMovimientosEnLoteSchema),
  racimoMovimientoController.crearEnLote,
);

/**
 * @openapi
 * /racimo-movimientos/reporte-saldos:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Reporte de saldos por lotes y cintas (tabla dinámica)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/reporte-saldos',
  auth,
  // Racimos → Saldos × Lotes y Cintas: basta con tener la pantalla; el reporte ya se limita a las fincas asignadas del usuario.
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER, PERMISSIONS.MENU_RACIMOS_SALDOS_LOTES_CINTAS),
  validate(reporteSaldosSchema),
  racimoMovimientoController.reporteSaldos,
);

/**
 * @openapi
 * /racimo-movimientos/reporte-movimientos-semana:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Reporte de movimientos por lotes y cintas de UNA semana de registro puntual (no acumulado)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/reporte-escalera',
  auth,
  permission(...PRODUCCION_MOVIMIENTOS),
  validate(reporteEscaleraSchema),
  racimoMovimientoController.reporteEscalera,
);

router.get(
  '/reporte-movimientos-semana',
  auth,
  permission(...PRODUCCION_MOVIMIENTOS),
  validate(reporteMovimientosSemanaSchema),
  racimoMovimientoController.reporteMovimientosSemana,
);

/**
 * @openapi
 * /racimo-movimientos/reporte-embolses:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Total de embolses por semana en un año (general o por finca), para gráfico de líneas
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/reporte-embolses',
  auth,
  permission(...PRODUCCION_GRAFICOS),
  validate(reporteEmbolsesSchema),
  racimoMovimientoController.reporteEmbolses,
);

/**
 * @openapi
 * /racimo-movimientos/bulk-upload:
 *   post:
 *     tags: [Movimientos de Racimos]
 *     summary: Cargue masivo de movimientos históricos desde un archivo .csv/.xlsx
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post(
  '/bulk-upload',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_CREAR),
  uploadBulkFile,
  racimoMovimientoController.bulkUpload,
);

// Historial de cargues masivos: ver con el permiso de ver; revertir/restaurar con el de eliminar en bloque (Administrador por defecto).
router.get('/cargues', auth, permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER), racimoMovimientoController.cargues);
router.get('/cargues/:uuid/vista-previa', auth, permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR_MASIVO), racimoMovimientoController.vistaPreviaCargue);
router.post('/cargues/:uuid/revertir', auth, permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR_MASIVO), racimoMovimientoController.revertirCargue);
router.post('/cargues/:uuid/restaurar', auth, permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR_MASIVO), racimoMovimientoController.restaurarCargue);

/**
 * @openapi
 * /racimo-movimientos/exportar:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Exportar movimientos a Excel con los filtros actuales
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Archivo Excel }
 */
router.get(
  '/exportar',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(exportarMovimientosSchema),
  racimoMovimientoController.exportar,
);

/**
 * @openapi
 * /racimo-movimientos/exportar-semanal:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Descarga semanal en el formato exacto (Semana/Año/Finca/Lote/Edad/Novedad/Cantidad) para cargar en el sistema externo
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Archivo Excel }
 */
router.get(
  '/exportar-semanal',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(exportarReporteSemanalSchema),
  racimoMovimientoController.exportarReporteSemanal,
);

/**
 * @openapi
 * /racimo-movimientos/eliminar-en-lote:
 *   post:
 *     tags: [Movimientos de Racimos]
 *     summary: Eliminar varios movimientos de racimos de una sola vez (todo o nada)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post(
  '/eliminar-en-lote',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR_MASIVO),
  validate(deleteRacimoMovimientosEnLoteSchema),
  racimoMovimientoController.eliminarEnLote,
);

/**
 * @openapi
 * /racimo-movimientos/{uuid}:
 *   get:
 *     tags: [Movimientos de Racimos]
 *     summary: Obtener movimiento de racimos por UUID
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   delete:
 *     tags: [Movimientos de Racimos]
 *     summary: Eliminar movimiento de racimos (soft delete)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_VER),
  validate(getRacimoMovimientoSchema),
  racimoMovimientoController.getByUuid,
);
// Editar una línea: solo Administrador (el servicio lo exige además del permiso).
router.put(
  '/:uuid',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR),
  validate(updateRacimoMovimientoSchema),
  racimoMovimientoController.update,
);
router.delete(
  '/:uuid',
  auth,
  permission(PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR),
  validate(getRacimoMovimientoSchema),
  racimoMovimientoController.remove,
);

export default router;

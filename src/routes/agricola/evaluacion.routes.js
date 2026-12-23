import { ApiResponse } from '../../utils/ApiResponse.js';
import { ApiError } from '../../utils/ApiError.js';
import { objetivoEvaluacionService } from '../../services/agricola/objetivoEvaluacion.service.js';
import { productividadSanidadService } from '../../services/agricola/productividadSanidad.service.js';
import { evaluacionService } from '../../services/agricola/evaluacion.service.js';
import { Router } from 'express';
import { evaluacionController } from '../../controllers/agricola/evaluacion.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { requireAdmin } from '../../middlewares/requireAdmin.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  listEvaluacionesSchema,
  getEvaluacionSchema,
  createEvaluacionSchema,
  updateEvaluacionSchema,
  promedioPorSemanaSchema,
  indicadoresSchema,
  listObjetivosSchema,
  getObjetivoSchema,
  createObjetivoSchema,
  updateObjetivoSchema,
  progresoObjetivosSchema,
  matrizObjetivosSchema,
  guardarMatrizObjetivosSchema,
  setSbHojaUmbralesSchema,
} from '../../validators/agricola/evaluacion.validator.js';

const router = Router();

// Lectura de evaluaciones: además del permiso puntual `evaluacion.ver`,
// basta con poder ver cualquiera de los submenús de Sanidad Vegetal que
// muestran estos datos (Evaluaciones o Gráficos) — quien ve el módulo ve
// todo su contenido, sin tener que asignarle también `evaluacion.ver` por
// separado. Crear/editar/eliminar siguen exigiendo su permiso propio.
const VER_EVALUACIONES = [
  PERMISSIONS.EVALUACION_VER,
  PERMISSIONS.MENU_SANIDAD_VEGETAL_EVALUACIONES,
  PERMISSIONS.MENU_SANIDAD_VEGETAL_GRAFICOS,
];

/**
 * @openapi
 * /evaluaciones:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Listar evaluaciones
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Evaluaciones]
 *     summary: Crear evaluación
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Creado }
 */
router.get(
  '/',
  auth,
  permission(...VER_EVALUACIONES),
  validate(listEvaluacionesSchema),
  evaluacionController.list,
);
/**
 * @openapi
 * /evaluaciones/fincas-evaluadas-por-semana:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Número de fincas evaluadas en cada semana del año (total y por tipo de evaluación)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: anio, schema: { type: integer } }
 *     responses:
 *       200: { description: OK }
 */
router.get('/mapa-estaciones', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER, ...VER_EVALUACIONES), async (req, res, next) => {
  try {
    ApiResponse.send(res, { message: 'Mapa de estaciones', data: await evaluacionService.mapaEstaciones(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});
// Productividad de Sanidad Vegetal: cada vista con el permiso de su módulo y solo sus secciones.
const VISTAS_PRODUCTIVIDAD = {
  evaluaciones: { permisos: VER_EVALUACIONES, campos: ['evaluadores', 'cumplimiento', 'sinEvaluarSeguidas', 'historico'] },
  aspersion: { permisos: [PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_VER], campos: ['aspersion', 'gestion', 'historico'] },
  labores: { permisos: [PERMISSIONS.MENU_SANIDAD_VEGETAL_LABORES], campos: ['gestion'] },
};
const GESTION_POR_VISTA = {
  aspersion: ['comprobantes', 'emitidos', 'diasEjecucionPromedio', 'aspersionesEjecutadas', 'aspersionesTarde', 'diasKmlPromedio', 'conKml', 'sinKml', 'diasCierrePromedio', 'borradores', 'borradorMasAntiguoDias', 'enviadosCorreo', 'pctEnviados'],
  labores: ['visitas', 'visitasRevisadas', 'visitasPendientes', 'diasRevisionPromedio', 'porRevisor'],
};
for (const [vista, { permisos, campos }] of Object.entries(VISTAS_PRODUCTIVIDAD)) {
  router.get(vista === 'evaluaciones' ? '/productividad' : `/productividad/${vista}`, auth, permission(...permisos), async (req, res, next) => {
    try {
      const r = await productividadSanidadService.resumen(req.query, req.user);
      const data = r && { periodo: r.periodo, ...Object.fromEntries(campos.map((c) => [c, r[c]])) };
      // Evaluaciones: del histórico solo las semanas y lo de cada analista (lo de aspersión es de la otra vista).
      if (vista === 'evaluaciones' && data?.historico) data.historico = { semanas: r.historico.semanas, semanaVigente: r.historico.semanaVigente, evaluador: r.historico.evaluador, cumplimiento: r.historico.cumplimiento };
      if (vista !== 'evaluaciones' && data?.historico) {
        delete data.historico.evaluador;
        delete data.historico.cumplimiento;
      }
      if (data?.gestion) data.gestion = Object.fromEntries(GESTION_POR_VISTA[vista].map((c) => [c, r.gestion[c]]));
      ApiResponse.send(res, { message: 'Productividad de Sanidad Vegetal', data });
    } catch (err) {
      next(err);
    }
  });
}

router.get('/ciclos-por-finca', auth, permission(PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_VER), async (req, res, next) => {
  try {
    ApiResponse.send(res, { message: 'Ciclos de aspersión por finca (52 semanas)', data: await evaluacionService.ciclosPorFinca(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});

router.get('/areas-asperjadas-por-semana', auth, permission(PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_VER), async (req, res, next) => {
  try {
    ApiResponse.send(res, { message: 'Hectáreas asperjadas por semana', data: await evaluacionService.areasAsperjadasPorSemana(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});
router.get('/fincas-evaluadas-por-semana', auth, permission(...VER_EVALUACIONES), async (req, res, next) => {
  try {
    ApiResponse.send(res, { message: 'Fincas evaluadas por semana', data: await evaluacionService.fincasEvaluadasPorSemana(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});
router.post(
  '/',
  auth,
  permission(PERMISSIONS.EVALUACION_CREAR),
  validate(createEvaluacionSchema),
  evaluacionController.create,
);

/**
 * @openapi
 * /evaluaciones/suma-bruta-promedio:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Promedio de suma bruta por semana (todas las fincas o una en particular)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/suma-bruta-promedio',
  auth,
  permission(...VER_EVALUACIONES),
  validate(promedioPorSemanaSchema),
  evaluacionController.promedioSumaBruta,
);

/**
 * @openapi
 * /evaluaciones/suma-bruta-promedio-por-hoja:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Promedio de Suma Bruta desglosado por hoja (3, 4 o 5) y semana
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/suma-bruta-promedio-por-hoja',
  auth,
  permission(...VER_EVALUACIONES),
  validate(promedioPorSemanaSchema),
  evaluacionController.promedioSumaBrutaPorHoja,
);

/**
 * @openapi
 * /evaluaciones/conteo-promedio:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Promedio de hojas funcionales (conteo de hojas) por semana (todas las fincas o una en particular)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/conteo-promedio',
  auth,
  permission(...VER_EVALUACIONES),
  validate(promedioPorSemanaSchema),
  evaluacionController.promedioConteo,
);

// Emisión foliar (hojas nuevas por semana) por semana del año, para Gráficos.
router.get('/emision-foliar-semanal', auth, permission(...VER_EVALUACIONES), validate(promedioPorSemanaSchema), evaluacionController.emisionFoliarSemanal);

/**
 * @openapi
 * /evaluaciones/infeccion-promedio:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Promedio de YLI, YLS y hojas totales por semana (todas las fincas o una en particular)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/infeccion-promedio',
  auth,
  permission(...VER_EVALUACIONES),
  validate(promedioPorSemanaSchema),
  evaluacionController.promedioInfeccion,
);

/**
 * @openapi
 * /evaluaciones/indicadores:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Indicadores de evaluaciones por semana (conteo por tipo, usuario y finca + promedios)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/indicadores',
  auth,
  permission(...VER_EVALUACIONES),
  validate(indicadoresSchema),
  evaluacionController.indicadores,
);

/**
 * @openapi
 * /evaluaciones/alertas-semana:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Alertas por finca de la última semana cerrada (YLI bajo, Índice de Infección alto)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/alertas-semana',
  auth,
  permission(...VER_EVALUACIONES, PERMISSIONS.MENU_SANIDAD_VEGETAL_ALERTAS),
  evaluacionController.alertasSemana,
);

/**
 * @openapi
 * /evaluaciones/alertas-semana/enviar:
 *   post:
 *     tags: [Evaluaciones]
 *     summary: Envía por correo el resumen de alertas de la última semana cerrada (o la indicada) a los destinatarios configurados — Administrador
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post(
  '/alertas-semana/enviar',
  auth,
  requireAdmin,
  evaluacionController.enviarAlertasManual,
);

/**
 * @openapi
 * /evaluaciones/alertas-destinatarios:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Obtiene la config de destinatarios del correo de alertas de Sanidad Vegetal — Administrador
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Evaluaciones]
 *     summary: Guarda la config de destinatarios del correo de alertas de Sanidad Vegetal — Administrador
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/alertas-destinatarios',
  auth,
  requireAdmin,
  evaluacionController.getAlertasDestinatarios,
);
router.put(
  '/alertas-destinatarios',
  auth,
  requireAdmin,
  evaluacionController.setAlertasDestinatarios,
);

/**
 * @openapi
 * /evaluaciones/sb-hoja-umbrales:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Obtiene los umbrales (líneas de referencia) del gráfico de Suma Bruta por Hoja
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Evaluaciones]
 *     summary: Guarda los umbrales del gráfico de Suma Bruta por Hoja — Administrador
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/sb-hoja-umbrales',
  auth,
  permission(...VER_EVALUACIONES),
  evaluacionController.getSbHojaUmbrales,
);
router.put(
  '/sb-hoja-umbrales',
  auth,
  requireAdmin,
  validate(setSbHojaUmbralesSchema),
  evaluacionController.setSbHojaUmbrales,
);

/**
 * @openapi
 * /evaluaciones/objetivos/progreso:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Progreso de los objetivos aplicables a una finca y/o lote en la semana actual (o la indicada)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/objetivos/activos', auth, evaluacionController.getObjetivosActivos);
router.put('/objetivos/activos', auth, requireAdmin, evaluacionController.setObjetivosActivos);
router.get('/objetivos/destinatarios', auth, requireAdmin, evaluacionController.getObjetivosDestinatarios);
router.put('/objetivos/destinatarios', auth, requireAdmin, evaluacionController.setObjetivosDestinatarios);
router.get(
  '/objetivos/matriz',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_VER),
  validate(matrizObjetivosSchema),
  evaluacionController.matrizObjetivos,
);
router.put(
  '/objetivos/matriz',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_CREAR, PERMISSIONS.OBJETIVO_EVALUACION_EDITAR),
  validate(guardarMatrizObjetivosSchema),
  evaluacionController.guardarMatrizObjetivos,
);
router.put(
  '/objetivos/fincas/:fincaUuid/total-fijo',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_CREAR, PERMISSIONS.OBJETIVO_EVALUACION_EDITAR),
  async (req, res, next) => {
    try {
      if (!/^[0-9a-f-]{36}$/i.test(req.params.fincaUuid) || typeof req.body?.totalFijo !== 'boolean') throw ApiError.badRequest('Datos no válidos');
      ApiResponse.send(res, { message: 'Configuración guardada', data: await objetivoEvaluacionService.setTotalFijo(req.params.fincaUuid, req.body.totalFijo, req.user?.id, req.user) });
    } catch (err) {
      next(err);
    }
  },
);
router.get(
  '/objetivos/progreso',
  auth,
  validate(progresoObjetivosSchema),
  evaluacionController.progresoObjetivos,
);

/**
 * @openapi
 * /evaluaciones/objetivos:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Listar objetivos de evaluación (meta semanal por finca o lote)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Evaluaciones]
 *     summary: Crear objetivo de evaluación
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Creado }
 */
router.get(
  '/objetivos',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_VER),
  validate(listObjetivosSchema),
  evaluacionController.listObjetivos,
);
router.post(
  '/objetivos',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_CREAR),
  validate(createObjetivoSchema),
  evaluacionController.createObjetivo,
);

/**
 * @openapi
 * /evaluaciones/objetivos/{uuid}:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Obtener objetivo de evaluación por UUID
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Evaluaciones]
 *     summary: Actualizar objetivo de evaluación
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   delete:
 *     tags: [Evaluaciones]
 *     summary: Eliminar objetivo de evaluación (soft delete)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/objetivos/:uuid',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_VER),
  validate(getObjetivoSchema),
  evaluacionController.getObjetivoByUuid,
);
router.put(
  '/objetivos/:uuid',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_EDITAR),
  validate(updateObjetivoSchema),
  evaluacionController.updateObjetivo,
);
router.delete(
  '/objetivos/:uuid',
  auth,
  permission(PERMISSIONS.OBJETIVO_EVALUACION_ELIMINAR),
  validate(getObjetivoSchema),
  evaluacionController.removeObjetivo,
);

/**
 * @openapi
 * /evaluaciones/{uuid}:
 *   get:
 *     tags: [Evaluaciones]
 *     summary: Obtener evaluación por UUID (incluye infección, conteo de hojas y suma bruta si existen)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Evaluaciones]
 *     summary: Actualizar evaluación
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   delete:
 *     tags: [Evaluaciones]
 *     summary: Anular evaluación (estado = false)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid',
  auth,
  permission(...VER_EVALUACIONES),
  validate(getEvaluacionSchema),
  evaluacionController.getByUuid,
);
router.put(
  '/:uuid',
  auth,
  permission(PERMISSIONS.EVALUACION_EDITAR),
  validate(updateEvaluacionSchema),
  evaluacionController.update,
);
router.delete(
  '/:uuid',
  auth,
  permission(PERMISSIONS.EVALUACION_ELIMINAR),
  validate(getEvaluacionSchema),
  evaluacionController.remove,
);

export default router;

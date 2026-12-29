import { Router } from 'express';
import { estacionMeteorologicaController } from '../../controllers/agricola/estacionMeteorologica.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireAdmin } from '../../middlewares/requireAdmin.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { climaMapaCalorService } from '../../services/agricola/climaMapaCalor.service.js';
import { estacionIdSchema, estacionCrearSchema, estacionActualizarSchema, estacionFincasSchema, historicoSchema, sincronizarSchema, sincronizarFaltantesSchema, ucBasesSchema, openMeteoListarSchema, openMeteoActualizarSchema, openMeteoConfigSchema, comparativaSchema, mapaCalorSchema } from '../../validators/agricola/estacionMeteorologica.validator.js';

const router = Router();

// Mapa de calor de temperatura por finca (Open-Meteo) o por estación, con la serie diaria del rango.
router.get('/mapa-calor', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), validate(mapaCalorSchema), async (req, res, next) => {
  try {
    ApiResponse.send(res, { message: 'Mapa de calor', data: await climaMapaCalorService.mapaCalor(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});

// Alerta por correo cuando la estación lleva más de 24 h sin datos: estado
// de conexión (cualquiera con acceso al módulo) y destinatarios (solo
// Administrador, igual que los destinatarios de Alertas de Sanidad Vegetal).
// Administración de las estaciones (credenciales cifradas, fincas que usan cada una): ver para quien tiene acceso al módulo, el resto solo Administrador.
router.get('/estaciones', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.estacionesListar);
router.post('/estaciones', auth, requireAdmin, validate(estacionCrearSchema), estacionMeteorologicaController.estacionesCrear);
router.put('/estaciones/:id', auth, requireAdmin, validate(estacionActualizarSchema), estacionMeteorologicaController.estacionesActualizar);
router.delete('/estaciones/:id', auth, requireAdmin, validate(estacionIdSchema), estacionMeteorologicaController.estacionesEliminar);
router.put('/estaciones/:id/fincas', auth, requireAdmin, validate(estacionFincasSchema), estacionMeteorologicaController.estacionesFincas);
router.post('/estaciones/:id/probar', auth, requireAdmin, validate(estacionIdSchema), estacionMeteorologicaController.estacionesProbar);

router.get('/estado-conexion', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.estadoConexion);
router.get('/alerta-destinatarios', auth, requireAdmin, estacionMeteorologicaController.getAlertaDestinatarios);
router.put('/alerta-destinatarios', auth, requireAdmin, estacionMeteorologicaController.setAlertaDestinatarios);
// Bases de las columnas de Unidades Calóricas del histórico diario: lectura
// para quien ve el módulo, edición solo Administrador.
router.get('/uc-bases', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.getUcBases);
router.put('/uc-bases', auth, requireAdmin, validate(ucBasesSchema), estacionMeteorologicaController.setUcBases);
// Open-Meteo: clima por finca (coordenadas en Maestros > Fincas). Ver y
// actualizar: quien ve el módulo; la frecuencia de actualización la edita
// solo el Administrador.
router.get('/open-meteo/fincas', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.openMeteoFincas);
// Pestaña "Gráficas": fuentes (estación + fincas Open-Meteo) y sus datos diarios.
router.get('/comparativa/fuentes', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.comparativaFuentes);
router.get(
  '/comparativa',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(comparativaSchema),
  estacionMeteorologicaController.comparativaDatos,
);
// Clima Open-Meteo por semana del año (lluvia registrada por las fincas primero), para Gráficas correlacionadas.
router.get('/open-meteo/semanal', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.openMeteoSemanal);
router.get('/open-meteo/actuales', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.openMeteoActuales);
router.get('/open-meteo/configuracion', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.openMeteoGetConfig);
router.put('/open-meteo/configuracion', auth, requireAdmin, validate(openMeteoConfigSchema), estacionMeteorologicaController.openMeteoSetConfig);
router.post(
  '/open-meteo/actualizar',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(openMeteoActualizarSchema),
  estacionMeteorologicaController.openMeteoActualizar,
);
router.post(
  '/open-meteo/actualizar-faltantes',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  estacionMeteorologicaController.openMeteoActualizarFaltantes,
);
router.get(
  '/open-meteo',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(openMeteoListarSchema),
  estacionMeteorologicaController.openMeteoListar,
);
router.get('/actual', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.actual);
// Pronóstico (Open-Meteo) en la ubicación de la estación: próximas 24 h cada 3 h y 7 días.
router.get('/pronostico', auth, permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER), estacionMeteorologicaController.pronostico);
router.get(
  '/historico',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(historicoSchema),
  estacionMeteorologicaController.historico,
);
router.post(
  '/sincronizar',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(sincronizarSchema),
  estacionMeteorologicaController.sincronizar,
);
router.post(
  '/sincronizar-faltantes',
  auth,
  permission(PERMISSIONS.ESTACION_METEOROLOGICA_VER),
  validate(sincronizarFaltantesSchema),
  estacionMeteorologicaController.sincronizarFaltantes,
);

export default router;

import { Router } from 'express';
import { pronosticoController } from '../../controllers/agricola/pronostico.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { proyeccionService } from '../../services/agricola/proyeccion.service.js';
import { pronosticoService } from '../../services/agricola/pronostico.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { transportadoraService } from '../../services/agricola/transportadora.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { getPronosticoSchema, exportarPronosticoSchema, guardarRatioManualSchema, guardarPatronManualSchema, enviarPronosticoSchema, destinatariosEnvioSchema, guardarVersionSchema, ajusteProductoSchema, historialAjusteSchema, abreviaturaProductoSchema, asignarTransportadoraSchema, corregirProductoFincaSchema, correosTransportadoraSchema, enviarTransportadorasSchema, configEnvioTransportadorasSchema, guardarCajasAdicionalesSchema, guardarProductosSemanalSchema } from '../../validators/agricola/pronostico.validator.js';
import { proyeccionEmbolseService } from '../../services/agricola/proyeccionEmbolse.service.js';

const router = Router();

/**
 * @openapi
 * /pronostico:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Pronóstico de cajas por finca y semana (racimos → ratio → cajas 20kg)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/', auth, permission(PERMISSIONS.PRONOSTICO_VER), validate(getPronosticoSchema), pronosticoController.get);

// Proyección de embolses (semanal y mensual): hectáreas productivas × comportamiento de años pasados.
router.get('/embolses', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  const data = await proyeccionEmbolseService.calcular(req.query, req.user);
  ApiResponse.send(res, { message: 'Proyección de embolses', data });
}));

/**
 * @openapi
 * /pronostico/exportar:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Exportar el pronóstico de cajas a Excel con los filtros actuales
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Archivo Excel }
 */
router.get(
  '/exportar',
  auth,
  permission(PERMISSIONS.PRONOSTICO_VER),
  validate(exportarPronosticoSchema),
  pronosticoController.exportar,
);

// Ratio editado a mano en la proyección semanal (se guarda para todos). Quien edita escenarios de proyección.
// Reparto de cajas por producto de la proyección semanal (propio, o el del escenario anual si no hay propio).
router.get('/productos', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Reparto por producto', data: await proyeccionService.productosSemanal() });
}));
router.put('/productos', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarProductosSemanalSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Reparto por producto guardado', data: await proyeccionService.guardarProductosSemanal(req.body.productos, req.user?.id) });
}));
router.delete('/productos', auth, permission(PERMISSIONS.PROYECCION_EDITAR), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Se usa el reparto del escenario anual', data: await proyeccionService.restablecerProductosSemanal(req.user?.id) });
}));
router.put('/cajas-proyectada', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarCajasAdicionalesSchema), pronosticoController.guardarCajasProyectada);
router.put('/cajas-adicionales', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarCajasAdicionalesSchema), pronosticoController.guardarCajasAdicionales);
/**
 * @openapi
 * /pronostico/enviar:
 *   post:
 *     tags: [Pronóstico]
 *     summary: Envía por correo el Excel de la proyección semanal y guarda las Cajas Proyectadas enviadas
 *     description: |
 *       La query lleva los mismos filtros de `/pronostico/exportar`. Body `{ destinatarios: [correo], mensaje? }`. La lista de
 *       destinatarios queda guardada para el próximo envío. La proyección (`GET /pronostico`) devuelve en cada fila
 *       `cajasEnviada` (lo del último envío) y en `meta.ultimoEnvio` cuándo y quién lo envió.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Enviado }
 * /pronostico/version:
 *   post:
 *     tags: [Pronóstico]
 *     summary: Guarda la versión actual de la proyección (Cajas Proyectadas) sin enviar correo
 *     description: Mismos filtros de `/pronostico/exportar` en la query; body `{ nombre?, productos? }` (resumen de Cajas por producto). La proyección compara contra la última versión (enviada o guardada).
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Versión guardada }
 * /pronostico/productos/ajustes:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Ajustes a mano de Cajas por producto ({ semanaCodigo { productoUuid cajas } })
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Pronóstico]
 *     summary: Fija (o quita, con cajas null) las cajas de un producto en una semana; el resto del reparto se ajusta
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 * /pronostico/productos/abreviaturas:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Abreviaturas de los productos en las tablas de la Proyección semanal ({ productoUuid abreviatura })
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Pronóstico]
 *     summary: Guarda (o quita, con abreviatura vacía) la abreviatura de un producto
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 * /pronostico/productos/ajustes/historial:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Histórico de una celda de Cajas por producto (cambios a mano y cajas en cada versión)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: semanaCodigo, required: true, schema: { type: string, example: S49-2026 } }
 *       - { in: query, name: productoUuid, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: OK }
 * /pronostico/envio/destinatarios:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Correos guardados que reciben la proyección semanal
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Pronóstico]
 *     summary: Guarda los correos que reciben la proyección semanal
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 * /pronostico/envios:
 *   get:
 *     tags: [Pronóstico]
 *     summary: Últimos 20 envíos de la proyección semanal
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post('/enviar', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(enviarPronosticoSchema), asyncHandler(async (req, res) => {
  const data = await pronosticoService.enviarPronostico(req.query, req.body, req.user);
  ApiResponse.send(res, { message: data.fallas.length ? `Enviado a ${data.enviados} de ${data.destinatarios.length} correos` : 'Proyección enviada', data });
}));
router.post('/version', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarVersionSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Versión guardada', data: await pronosticoService.guardarVersion(req.query, req.body, req.user) });
}));
router.get('/productos/abreviaturas', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Abreviaturas de productos', data: await pronosticoService.getAbreviaturasProductos() });
}));
router.put('/productos/abreviaturas', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(abreviaturaProductoSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Abreviatura guardada', data: await pronosticoService.guardarAbreviaturaProducto(req.body, req.user?.id) });
}));
router.get('/productos/ajustes', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Ajustes por producto', data: await pronosticoService.getAjustesProductos() });
}));
router.put('/productos/ajustes', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(ajusteProductoSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: req.body.cajas === null ? 'Ajuste quitado' : 'Ajuste guardado', data: await pronosticoService.guardarAjusteProducto(req.body, req.user) });
}));
router.get('/productos/ajustes/historial', auth, permission(PERMISSIONS.PRONOSTICO_VER), validate(historialAjusteSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Histórico de la celda', data: await pronosticoService.historialAjusteProducto(req.query) });
}));
// Contenedores por transportadora: transportadoras, transportadora y mezcla de productos aprendida de cada finca, acierto.
router.get('/transportadoras', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Contenedores por transportadora', data: await transportadoraService.datosProyeccion() });
}));
router.put('/transportadoras/asignacion', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(asignarTransportadoraSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Transportadora asignada', data: await transportadoraService.asignar(req.body) });
}));
router.put('/transportadoras/productos', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(corregirProductoFincaSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Productos de la finca actualizados', data: await transportadoraService.corregirProducto(req.body, req.user?.id) });
}));
router.put('/transportadoras/correos', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(correosTransportadoraSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Correos guardados', data: await transportadoraService.guardarCorreos(req.body) });
}));
router.get('/transportadoras/envio', auth, permission(PERMISSIONS.PROYECCION_EDITAR), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Datos de envío', data: await transportadoraService.datosEnvio() });
}));
router.put('/transportadoras/envio', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(configEnvioTransportadorasSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Configuración del envío guardada', data: await transportadoraService.guardarConfigEnvio(req.body, req.user?.id) });
}));
router.post('/transportadoras/enviar', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(enviarTransportadorasSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Estimación enviada', data: await transportadoraService.enviar(req.body, req.user?.id) });
}));
router.get('/envio/destinatarios', auth, permission(PERMISSIONS.PROYECCION_EDITAR), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Destinatarios', data: await pronosticoService.getDestinatariosEnvio() });
}));
router.put('/envio/destinatarios', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(destinatariosEnvioSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Destinatarios guardados', data: await pronosticoService.guardarDestinatariosEnvio(req.body.destinatarios, req.user?.id) });
}));
router.get('/envios', auth, permission(PERMISSIONS.PRONOSTICO_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Envíos', data: await pronosticoService.listarEnvios() });
}));

// Patrón de corte para estimar (fila editable de la tarjeta Patrón de corte), se guarda para todos.
router.put('/patron-manual', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarPatronManualSchema), pronosticoController.guardarPatronManual);
router.put('/ratio-manual', auth, permission(PERMISSIONS.PROYECCION_EDITAR), validate(guardarRatioManualSchema), pronosticoController.guardarRatioManual);

export default router;

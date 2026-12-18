import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadArchivosIncidente } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { incidenteService as s, TIPOS_INCIDENTE, GRAVEDADES, ESTADOS_INCIDENTE } from '../../services/sistema/incidente.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

// Incidentes y accidentes (/incidentes): cualquier usuario autenticado reporta y ve los suyos; el servicio limita el resto.
const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv1'] });
const id = { uuid: uuid.required() };
const v = ({ params = {}, query = {}, body = {} } = {}) => validate(Joi.object({ params: Joi.object(params), query: Joi.object(query), body: Joi.object(body) }));
const ruta = (mensaje, fn, statusCode = 200) => asyncHandler(async (req, res) => ApiResponse.send(res, { statusCode, message: mensaje, data: await fn(req) }));
const texto = (max) => Joi.string().trim().max(max).allow('', null);
const opcion = (o) => Joi.string().valid(...Object.keys(o));
const dia = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const opcionalUuid = uuid.allow('', null);

const reporte = {
  tipo: opcion(TIPOS_INCIDENTE).required(),
  gravedad: opcion(GRAVEDADES).required(),
  fecha: dia.required(),
  hora: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).allow('', null),
  lugar: Joi.string().trim().min(2).max(200).required(),
  // Finca o lugar al que se envía el caso; sin destino lo gestiona cualquiera con el permiso.
  destino: Joi.object({ tipo: Joi.string().valid('FINCA', 'LUGAR').required(), uuid: uuid.required() }).allow(null),
  titulo: Joi.string().trim().min(3).max(200).required(),
  descripcion: Joi.string().trim().min(3).max(10000).required(),
  personas: texto(2000),
  hayLesionados: Joi.boolean().default(false),
  lesionados: texto(3000),
  danos: texto(5000),
  atencionInmediata: texto(5000),
  equipoUuid: opcionalUuid,
  equipoFueraServicio: Joi.boolean().default(false),
  // Usuarios en copia; si no viene, al editar se conservan los que tenía.
  copiasUuids: Joi.array().items(uuid).max(50).unique(),
};

router.use(auth);
router.get(
  '/',
  v({
    query: {
      vista: Joi.string().valid('mios', 'todos'),
      estado: opcion(ESTADOS_INCIDENTE).allow(''),
      tipo: opcion(TIPOS_INCIDENTE).allow(''),
      gravedad: opcion(GRAVEDADES).allow(''),
      buscar: Joi.string().trim().max(100).allow(''),
      desde: dia.allow(''),
      hasta: dia.allow(''),
    },
  }),
  ruta('Incidentes', (r) => s.listar(r.user, r.query)),
);
router.get('/opciones', ruta('Opciones', (r) => s.opciones(r.user)));
router.get('/equipo/:uuid', permission(PERMISSIONS.INVENTARIO_EQUIPOS_VER), v({ params: id }), ruta('Incidentes del equipo', (r) => s.porEquipo(r.params.uuid)));
router.get(
  '/adjuntos/:uuid/archivo',
  v({ params: id }),
  asyncHandler(async (req, res) => {
    const a = await s.descargarAdjunto(req.params.uuid, req.user);
    res.setHeader('Content-Type', a.mime || a.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.nombre || 'archivo')}"`);
    a.stream.on('error', () => res.destroy());
    a.stream.pipe(res);
  }),
);
router.delete('/adjuntos/:uuid', v({ params: id }), ruta('Archivo eliminado', (r) => s.eliminarAdjunto(r.params.uuid, r.user)));
router.post('/', v({ body: { uuid, ...reporte } }), ruta('Incidente reportado', (r) => s.crear(r.body, r.user), 201));
router.get('/:uuid', v({ params: id }), ruta('Incidente', (r) => s.detalle(r.params.uuid, r.user)));
router.put('/:uuid', v({ params: id, body: reporte }), ruta('Incidente actualizado', (r) => s.editar(r.params.uuid, r.body, r.user)));
router.delete('/:uuid', v({ params: id }), ruta('Incidente eliminado', (r) => s.eliminar(r.params.uuid, r.user)));
router.get(
  '/:uuid/pdf',
  v({ params: id }),
  asyncHandler(async (req, res) => {
    const { numero, buffer } = await s.pdf(req.params.uuid, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="incidente_${numero}.pdf"`);
    res.send(buffer);
  }),
);
router.post('/:uuid/adjuntos', uploadArchivosIncidente, v({ params: id }), ruta('Archivos guardados', (r) => s.adjuntar(r.params.uuid, r.files, r.user), 201));
router.put(
  '/:uuid/investigacion',
  v({ params: id, body: { responsableUuid: opcionalUuid, causaPreliminar: texto(10000), causaDefinitiva: texto(10000), conclusion: texto(10000) } }),
  ruta('Investigación guardada', (r) => s.investigar(r.params.uuid, r.body, r.user)),
);
router.post(
  '/:uuid/acciones',
  v({ params: id, body: { descripcion: Joi.string().trim().min(3).max(1000).required(), responsableUuid: opcionalUuid, responsableExterno: texto(150), fechaLimite: dia.allow('', null) } }),
  ruta('Acción agregada', (r) => s.crearAccion(r.params.uuid, r.body, r.user), 201),
);
const accion = { ...id, accionUuid: uuid.required() };
router.patch(
  '/:uuid/acciones/:accionUuid',
  v({ params: accion, body: { cumplida: Joi.boolean().required(), observacion: texto(1000) } }),
  ruta('Acción actualizada', (r) => s.marcarAccion(r.params.uuid, r.params.accionUuid, r.body, r.user)),
);
router.delete('/:uuid/acciones/:accionUuid', v({ params: accion }), ruta('Acción eliminada', (r) => s.eliminarAccion(r.params.uuid, r.params.accionUuid, r.user)));
router.post(
  '/:uuid/equipo',
  v({ params: id, body: { fueraServicio: Joi.boolean(), crearOrden: Joi.boolean() } }),
  ruta('Equipo actualizado', (r) => s.gestionarEquipo(r.params.uuid, r.body, r.user)),
);
router.post(
  '/:uuid/cerrar',
  v({ params: id, body: { causaDefinitiva: Joi.string().trim().min(3).max(10000).required(), conclusion: texto(10000), equipoOperativo: Joi.boolean() } }),
  ruta('Incidente cerrado', (r) => s.cerrar(r.params.uuid, r.body, r.user)),
);
router.post('/:uuid/reabrir', v({ params: id }), ruta('Incidente reabierto', (r) => s.reabrir(r.params.uuid, r.user)));

export default router;

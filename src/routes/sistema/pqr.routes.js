import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { pqrService as s, TIPOS_PQR, ESTADOS_PQR } from '../../services/sistema/pqr.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { uploadSoportesPqr } from '../../middlewares/upload.middleware.js';

// PQRS (/pqr): cualquier usuario autenticado envía y ve las suyas y las que tiene en copia; el servicio limita el resto con
// `pqr.gestionar`. Turnos, complemento y copias: ver services/sistema/pqr.service.js.
const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv1'] });
const v = ({ params = {}, query = {}, body = {} } = {}) => validate(Joi.object({ params: Joi.object(params), query: Joi.object(query), body: Joi.object(body) }));
const ok = (res, message, data, statusCode = 200) => ApiResponse.send(res, { statusCode, message, data });

router.get('/usuarios', auth, asyncHandler(async (_req, res) => ok(res, 'Usuarios', await s.usuarios())));
router.get('/novedades', auth, asyncHandler(async (req, res) => ok(res, 'Novedades', await s.novedades(req.user))));
router.get(
  '/',
  auth,
  v({ query: { vista: Joi.string().valid('mias', 'todas'), estado: Joi.string().valid(...ESTADOS_PQR).allow(''), tipo: Joi.string().valid(...TIPOS_PQR).allow(''), buscar: Joi.string().trim().max(100).allow('') } }),
  asyncHandler(async (req, res) => ok(res, 'PQR', await s.listar(req.user, req.query))),
);
router.post(
  '/',
  auth,
  uploadSoportesPqr,
  v({ body: { tipo: Joi.string().valid(...TIPOS_PQR).required(), asunto: Joi.string().trim().min(3).max(200).required(), descripcion: Joi.string().trim().min(3).max(5000).required(), copias: Joi.alternatives(Joi.array().items(uuid).max(20), Joi.string().max(2000)).optional() } }),
  asyncHandler(async (req, res) => ok(res, 'PQR enviada', await s.crear(req.body, req.user, req.files), 201)),
);
router.get('/soportes/:uuid/archivo', auth, v({ params: { uuid: uuid.required() } }), asyncHandler(async (req, res) => {
  const a = await s.descargarSoporte(req.params.uuid, req.user);
  res.setHeader('Content-Type', a.mime || a.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.nombre || 'soporte')}"`);
  a.stream.on('error', () => res.destroy());
  a.stream.pipe(res);
}));
router.get('/:uuid', auth, v({ params: { uuid: uuid.required() } }), asyncHandler(async (req, res) => ok(res, 'PQR', await s.detalle(req.params.uuid, req.user))));
router.post(
  '/:uuid/mensajes',
  auth,
  uploadSoportesPqr,
  v({ params: { uuid: uuid.required() }, body: { mensaje: Joi.string().trim().max(5000).allow(''), estado: Joi.string().valid(...ESTADOS_PQR) } }),
  asyncHandler(async (req, res) => ok(res, 'Mensaje enviado', await s.responder(req.params.uuid, req.body, req.user, req.files), 201)),
);
router.post(
  '/:uuid/complemento',
  auth,
  uploadSoportesPqr,
  v({ params: { uuid: uuid.required() }, body: { mensaje: Joi.string().trim().max(5000).allow('') } }),
  asyncHandler(async (req, res) => ok(res, 'Mensaje complementado', await s.complementar(req.params.uuid, req.body, req.user, req.files))),
);
router.put(
  '/:uuid/copias',
  auth,
  v({ params: { uuid: uuid.required() }, body: { usuarios: Joi.array().items(uuid).max(20).required() } }),
  asyncHandler(async (req, res) => ok(res, 'Usuarios en copia actualizados', await s.cambiarCopias(req.params.uuid, req.body, req.user))),
);

export default router;

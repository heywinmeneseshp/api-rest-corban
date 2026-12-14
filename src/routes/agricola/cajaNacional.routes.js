import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { cajaNacionalService } from '../../services/agricola/cajaNacional.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

// Caja nacional: maestro de cajas (/cajas-nacionales) y registro de cajas por finca y fecha (/cajas-nacionales/registros).
const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv1'] });
const fechaYmd = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const sinNada = { params: Joi.object({}), query: Joi.object({}) };
const pesos = {
  nombre: Joi.string().trim().max(120),
  pesoBruto: Joi.number().positive().precision(2),
  pesoNeto: Joi.number().positive().precision(2),
  estado: Joi.boolean(),
};

// ---------- Registros ----------
router.get(
  '/registros',
  auth,
  permission(PERMISSIONS.REGISTRO_CAJA_NACIONAL_VER),
  validate(Joi.object({
    body: Joi.object({}),
    params: Joi.object({}),
    query: Joi.object({
      page: Joi.number().integer().min(1),
      limit: Joi.number().integer().min(1).max(100),
      fincaUuid: uuid,
      cajaUuid: uuid,
      fechaDesde: fechaYmd,
      fechaHasta: fechaYmd,
    }),
  })),
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Registros de caja nacional', data: await cajaNacionalService.listarRegistros(req.query, req.user) });
  }),
);
router.post(
  '/registros',
  auth,
  permission(PERMISSIONS.REGISTRO_CAJA_NACIONAL_CREAR),
  validate(Joi.object({
    ...sinNada,
    body: Joi.object({
      fincaUuid: uuid.required(),
      fecha: fechaYmd.required(),
      semanaUuid: uuid,
      observacion: Joi.string().max(255).allow('', null),
      lineas: Joi.array()
        .items(Joi.object({ cajaUuid: uuid.required(), cantidad: Joi.number().integer().min(1).required(), observacion: Joi.string().max(255).allow('', null) }))
        .min(1)
        .required(),
    }),
  })),
  asyncHandler(async (req, res) => {
    const data = await cajaNacionalService.crearRegistros(req.body, req.user.id, req.user);
    ApiResponse.send(res, { statusCode: 201, message: 'Cajas nacionales registradas', data });
  }),
);
router.delete(
  '/registros/:uuid',
  auth,
  permission(PERMISSIONS.REGISTRO_CAJA_NACIONAL_ELIMINAR),
  asyncHandler(async (req, res) => {
    await cajaNacionalService.eliminarRegistro(req.params.uuid, req.user.id, req.user);
    ApiResponse.send(res, { message: 'Registro eliminado' });
  }),
);

// ---------- Maestro ----------
// Lectura: basta con sesión (la usa el desplegable del registro); con ?todas=true incluye las inactivas.
router.get(
  '/',
  auth,
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Cajas nacionales', data: await cajaNacionalService.listarCajas({ incluirInactivas: req.query.todas === 'true' }) });
  }),
);
router.post(
  '/',
  auth,
  permission(PERMISSIONS.CAJA_NACIONAL_CREAR),
  validate(Joi.object({ ...sinNada, body: Joi.object({ ...pesos, nombre: pesos.nombre.required(), pesoBruto: pesos.pesoBruto.required(), pesoNeto: pesos.pesoNeto.required() }) })),
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { statusCode: 201, message: 'Caja nacional creada', data: await cajaNacionalService.crearCaja(req.body, req.user.id) });
  }),
);
router.put(
  '/:uuid',
  auth,
  permission(PERMISSIONS.CAJA_NACIONAL_EDITAR),
  validate(Joi.object({ query: Joi.object({}), params: Joi.object({ uuid: uuid.required() }), body: Joi.object(pesos).min(1) })),
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Caja nacional actualizada', data: await cajaNacionalService.editarCaja(req.params.uuid, req.body, req.user.id) });
  }),
);
router.delete(
  '/:uuid',
  auth,
  permission(PERMISSIONS.CAJA_NACIONAL_ELIMINAR),
  asyncHandler(async (req, res) => {
    await cajaNacionalService.eliminarCaja(req.params.uuid, req.user.id);
    ApiResponse.send(res, { message: 'Caja nacional eliminada' });
  }),
);

export default router;

import { Router } from 'express';
import Joi from 'joi';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { usuarioPermisoService } from '../../services/seguridad/usuarioPermiso.service.js';
import { userController } from '../../controllers/seguridad/user.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { requireAdmin } from '../../middlewares/requireAdmin.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadBulkFile } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  listUsersSchema,
  getUserSchema,
  createUserSchema,
  updateUserSchema,
  assignRoleSchema,
  removeRoleSchema,
  assignFincaSchema,
  assignLugarSchema,
  removeLugarSchema,
  removeFincaSchema,
  assignAlmacenSchema,
  removeAlmacenSchema,
  bulkResetPasswordSchema,
} from '../../validators/seguridad/user.validator.js';

const router = Router();

/**
 * @openapi
 * /users:
 *   get:
 *     tags: [Usuarios]
 *     summary: Listar usuarios
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Usuarios]
 *     summary: Crear usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Creado }
 */
router.get('/', auth, permission(PERMISSIONS.MENU_MAESTROS_USUARIOS), validate(listUsersSchema), userController.list);
router.post(
  '/',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(createUserSchema),
  userController.create,
);

/**
 * @openapi
 * /users/bulk-reset-password:
 *   post:
 *     tags: [Usuarios]
 *     summary: Restablecer contraseñas de múltiples usuarios
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post(
  '/bulk-reset-password',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(bulkResetPasswordSchema),
  userController.bulkResetPassword,
);

/**
 * @openapi
 * /users/bulk-upload:
 *   post:
 *     tags: [Usuarios]
 *     summary: Cargue masivo de usuarios (crear y actualizar) desde un archivo .csv/.xlsx
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post(
  '/bulk-upload',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  uploadBulkFile,
  userController.bulkUpload,
);

/**
 * @openapi
 * /users/{uuid}:
 *   get:
 *     tags: [Usuarios]
 *     summary: Obtener usuario por UUID
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: uuid
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: OK }
 *   put:
 *     tags: [Usuarios]
 *     summary: Actualizar usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   delete:
 *     tags: [Usuarios]
 *     summary: Eliminar usuario (soft delete)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(getUserSchema),
  userController.getByUuid,
);
router.put(
  '/:uuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(updateUserSchema),
  userController.update,
);
router.delete(
  '/:uuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(getUserSchema),
  userController.remove,
);

/**
 * @openapi
 * /users/{uuid}/impersonate:
 *   post:
 *     tags: [Usuarios]
 *     summary: >
 *       Suplantación real ("Ver como"): emite un token propio del usuario
 *       elegido (mismos permisos y fincas que tendría en un login real),
 *       sin pedir su contraseña. Solo Administrador.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
// Permisos adicionales del usuario (se suman a los de sus roles). Los edita quien puede asignar permisos a los roles.
const permisosUsuarioSchema = Joi.object({ body: Joi.object({ permisoUuids: Joi.array().max(500).items(Joi.string().guid()).required() }), params: Joi.object({ uuid: Joi.string().guid().required() }), query: Joi.object({}) });
router.get('/:uuid/permisos', auth, permission(PERMISSIONS.ROLES_VER), validate(getUserSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Permisos del usuario', data: await usuarioPermisoService.listar(req.params.uuid) });
}));
router.put('/:uuid/permisos', auth, permission(PERMISSIONS.ROLES_ASIGNAR_PERMISO), validate(permisosUsuarioSchema), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Permisos adicionales guardados', data: await usuarioPermisoService.guardar(req.params.uuid, req.body.permisoUuids, req.user.id) });
}));
router.post('/:uuid/impersonate', auth, requireAdmin, validate(getUserSchema), userController.impersonate);

/**
 * @openapi
 * /users/{uuid}/roles:
 *   get:
 *     tags: [Usuarios]
 *     summary: Listar roles del usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Usuarios]
 *     summary: Asignar rol al usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid/roles',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(getUserSchema),
  userController.listRoles,
);
router.post(
  '/:uuid/roles',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(assignRoleSchema),
  userController.assignRole,
);

/**
 * @openapi
 * /users/{uuid}/roles/{roleUuid}:
 *   delete:
 *     tags: [Usuarios]
 *     summary: Remover rol del usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.delete(
  '/:uuid/roles/:roleUuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(removeRoleSchema),
  userController.removeRole,
);

/**
 * @openapi
 * /users/{uuid}/fincas:
 *   get:
 *     tags: [Usuarios]
 *     summary: Listar fincas asignadas al usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Usuarios]
 *     summary: Asignar finca al usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid/fincas',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(getUserSchema),
  userController.listFincas,
);
router.post(
  '/:uuid/fincas',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(assignFincaSchema),
  userController.assignFinca,
);

/**
 * @openapi
 * /users/{uuid}/fincas/{fincaUuid}:
 *   delete:
 *     tags: [Usuarios]
 *     summary: Remover finca del usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.delete(
  '/:uuid/fincas/:fincaUuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(removeFincaSchema),
  userController.removeFinca,
);

// Lugares de asistencia del usuario: definen de quiénes recibe el resumen de jornadas incompletas.
router.get('/:uuid/lugares', auth, permission(PERMISSIONS.MENU_MAESTROS_USUARIOS), validate(getUserSchema), userController.listLugares);
router.post('/:uuid/lugares', auth, permission(PERMISSIONS.MENU_MAESTROS_USUARIOS), validate(assignLugarSchema), userController.assignLugar);
router.delete('/:uuid/lugares/:lugarUuid', auth, permission(PERMISSIONS.MENU_MAESTROS_USUARIOS), validate(removeLugarSchema), userController.removeLugar);

/**
 * @openapi
 * /users/{uuid}/almacenes:
 *   get:
 *     tags: [Usuarios]
 *     summary: Listar almacenes asignados al usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   post:
 *     tags: [Usuarios]
 *     summary: Asignar almacén al usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:uuid/almacenes',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(getUserSchema),
  userController.listAlmacenes,
);
router.post(
  '/:uuid/almacenes',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(assignAlmacenSchema),
  userController.assignAlmacen,
);

/**
 * @openapi
 * /users/{uuid}/almacenes/{almacenUuid}:
 *   delete:
 *     tags: [Usuarios]
 *     summary: Remover almacén del usuario
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.delete(
  '/:uuid/almacenes/:almacenUuid',
  auth,
  permission(PERMISSIONS.MENU_MAESTROS_USUARIOS),
  validate(removeAlmacenSchema),
  userController.removeAlmacen,
);

export default router;

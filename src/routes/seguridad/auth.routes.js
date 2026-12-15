import { Router } from 'express';
import { authController } from '../../controllers/seguridad/auth.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { authRateLimiter } from '../../middlewares/rateLimiter.middleware.js';
import { uploadFirmaUsuario } from '../../middlewares/upload.middleware.js';
import { requireAdmin } from '../../middlewares/requireAdmin.middleware.js';
import {
  loginSchema,
  refreshSchema,
  logoutSchema,
  updateProfileSchema,
  changePasswordSchema,
  forgotPasswordSchema,
} from '../../validators/seguridad/auth.validator.js';

const router = Router();

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Iniciar sesión
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [usuario, password]
 *             properties:
 *               usuario: { type: string }
 *               password: { type: string }
 *     responses:
 *       200: { description: OK }
 *       401: { description: Credenciales inválidas }
 */
router.post('/login', authRateLimiter, validate(loginSchema), authController.login);

/**
 * @openapi
 * /auth/refresh:
 *   post:
 *     tags: [Auth]
 *     summary: Renovar access token usando el refresh token
 *     responses:
 *       200: { description: OK }
 *       401: { description: Refresh token inválido o expirado }
 */
router.post('/refresh', authRateLimiter, validate(refreshSchema), authController.refresh);

/**
 * @openapi
 * /auth/forgot-password:
 *   post:
 *     tags: [Auth]
 *     summary: Restablecer contraseña por usuario o email (envía nueva contraseña por correo)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [usuarioOrEmail]
 *             properties:
 *               usuarioOrEmail: { type: string }
 *     responses:
 *       200: { description: Mensaje genérico, siempre — no revela si el usuario existe }
 */
router.post(
  '/forgot-password',
  authRateLimiter,
  validate(forgotPasswordSchema),
  authController.forgotPassword,
);

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Cerrar sesión (revoca el refresh token)
 *     responses:
 *       200: { description: OK }
 */
router.post('/logout', validate(logoutSchema), authController.logout);

/**
 * @openapi
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Obtener el usuario autenticado
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/me', auth, authController.me);
router.put('/me', auth, validate(updateProfileSchema), authController.updateProfile);
router.put('/me/password', auth, validate(changePasswordSchema), authController.changePassword);
// Firma del usuario (PNG, guardada en Google Drive) para los documentos.
router.get('/me/firma', auth, authController.obtenerFirma);
router.put('/me/firma', auth, uploadFirmaUsuario, authController.subirFirma);
router.delete('/me/firma', auth, authController.quitarFirma);
router.get('/firmas/:uuid', auth, authController.obtenerFirma);
// El administrador sube o quita la firma de otro usuario (Maestros → Usuarios).
router.put('/firmas/:uuid', auth, requireAdmin, uploadFirmaUsuario, authController.subirFirma);
router.delete('/firmas/:uuid', auth, requireAdmin, authController.quitarFirma);

export default router;

import { Router } from 'express';
import { redaccionController } from '../../controllers/ia/redaccion.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';

const router = Router();

/**
 * @openapi
 * /ia/estado:
 *   get:
 *     tags: [IA]
 *     summary: Indica si la mejora de redaccion con IA esta disponible.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 * /ia/mejorar-redaccion:
 *   post:
 *     tags: [IA]
 *     summary: Mejora la redaccion de un texto (observaciones) con Nemotron. No consulta la base de datos.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [texto]
 *             properties:
 *               texto: { type: string, maxLength: 2000 }
 *               contexto: { type: string, enum: [observacion-lote, observacion-visita, general] }
 *     responses:
 *       200: { description: Texto mejorado }
 */
router.get('/estado', auth, redaccionController.estado);
router.post('/mejorar-redaccion', auth, redaccionController.mejorar);

export default router;

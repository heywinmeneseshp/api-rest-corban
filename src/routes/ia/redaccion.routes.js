import { Router } from 'express';
import { redaccionController } from '../../controllers/ia/redaccion.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import Joi from 'joi';

// Datos de la visita de evaluación de labores (los arma la app móvil con lo que cargó el evaluador).
const estado = Joi.string().max(30).allow('', null);
const visitaSchema = Joi.object({
  body: Joi.object({
    visita: Joi.object({
      fincaNombre: Joi.string().max(150).allow('', null),
      fecha: Joi.string().max(20).allow('', null),
      semana: Joi.string().max(20).allow('', null),
      lotes: Joi.array()
        .items(
          Joi.object({
            nombre: Joi.string().max(60).allow('', null),
            controlMaleza: estado,
            drenajes: estado,
            desmache: estado,
            programaFertilizacion: estado,
            fitosaneo: estado,
            reduccionInoculo: estado,
            observacion: Joi.string().max(2000).allow('', null),
          }),
        )
        .min(1)
        .max(80)
        .required(),
      moko: Joi.object({ presente: Joi.boolean(), lotes: Joi.array().items(Joi.string().max(60)).max(80) }),
      fusarium: Joi.object({ presente: Joi.boolean(), lotes: Joi.array().items(Joi.string().max(60)).max(80) }),
      cumpleProtocoloFocR4: Joi.boolean(),
      cumpleProtocoloMoko: Joi.boolean(),
      observacionGeneral: Joi.string().max(5000).allow('', null),
    }).required(),
  }),
  params: Joi.object({}),
  query: Joi.object({}),
});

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
// Evaluación de labores: borrador de la observación general y revisión de inconsistencias antes de enviar.
router.post('/resumen-visita', auth, validate(visitaSchema), redaccionController.resumenVisita);
router.post('/revisar-visita', auth, validate(visitaSchema), redaccionController.revisarVisita);

export default router;

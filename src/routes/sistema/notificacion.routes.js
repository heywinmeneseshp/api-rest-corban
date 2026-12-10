import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { pushService } from '../../services/sistema/push.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

// Bandeja de notificaciones del usuario (las mismas que llegan a la app móvil), para la campana de la web.
const router = Router();

router.get(
  '/',
  auth,
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Notificaciones', data: await pushService.bandeja(req.user.id) });
  }),
);
router.post(
  '/leer',
  auth,
  validate(Joi.object({ body: Joi.object({ uuids: Joi.array().items(Joi.string().guid()).max(200) }), params: Joi.object({}), query: Joi.object({}) })),
  asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Notificaciones leídas', data: await pushService.marcarLeidas(req.user.id, req.body.uuids) });
  }),
);

export default router;

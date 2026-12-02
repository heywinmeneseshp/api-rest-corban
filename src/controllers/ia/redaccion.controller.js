import { redaccionService } from '../../services/ia/redaccion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const redaccionController = {
  estado: asyncHandler(async (_req, res) => {
    ApiResponse.send(res, { message: 'Estado de la IA', data: { disponible: redaccionService.disponible() } });
  }),

  mejorar: asyncHandler(async (req, res) => {
    const data = await redaccionService.mejorar(req.body || {}, req.user?.id);
    ApiResponse.send(res, { message: 'Texto mejorado', data });
  }),
};

export default redaccionController;

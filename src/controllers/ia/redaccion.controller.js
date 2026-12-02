import { redaccionService } from '../../services/ia/redaccion.service.js';
import { visitaIaService } from '../../services/ia/visitaIa.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const redaccionController = {
  estado: asyncHandler(async (_req, res) => {
    ApiResponse.send(res, { message: 'Estado de la IA', data: { disponible: redaccionService.disponible() } });
  }),

  resumenVisita: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Resumen generado', data: await visitaIaService.resumen(req.body.visita, req.user?.id) });
  }),

  revisarVisita: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Revisión de la visita', data: await visitaIaService.revisar(req.body.visita, req.user?.id) });
  }),

  mejorar: asyncHandler(async (req, res) => {
    const data = await redaccionService.mejorar(req.body || {}, req.user?.id);
    ApiResponse.send(res, { message: 'Texto mejorado', data });
  }),
};

export default redaccionController;

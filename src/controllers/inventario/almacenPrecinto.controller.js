import { almacenPrecintoService } from '../../services/inventario/almacenPrecinto.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const almacenPrecintoController = {
  listar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await almacenPrecintoService.listar(req.user) });
  }),
  disponibles: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await almacenPrecintoService.disponibles(req.user) });
  }),
  historico: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await almacenPrecintoService.historico(req.query, req.user) });
  }),
  trazabilidad: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await almacenPrecintoService.trazabilidad(req.params.uuid, req.user) });
  }),
  cerrar: asyncHandler(async (req, res) => {
    const data = await almacenPrecintoService.cerrar(req.params.uuid, req.body, req.files, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Cierre con precinto registrado', data });
  }),
  abrir: asyncHandler(async (req, res) => {
    const data = await almacenPrecintoService.abrir(req.params.uuid, req.body, req.files, req.user?.id, req.user);
    ApiResponse.send(res, { message: data.resultado === 'NOVEDAD' ? 'Apertura registrada con novedad: se avisó a los supervisores' : 'Apertura registrada', data });
  }),
  archivo: asyncHandler(async (req, res) => {
    const { stream, mimeType, nombre } = await almacenPrecintoService.archivo(req.params.eventoUuid, { indice: Number(req.query.i) || 0, firma: req.query.firma === '1' }, req.user);
    res.setHeader('Content-Type', mimeType || 'image/jpeg');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre || 'precinto')}"`);
    stream.pipe(res);
  }),
};

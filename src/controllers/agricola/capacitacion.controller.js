import { capacitacionService } from '../../services/agricola/capacitacion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const capacitacionController = {
  listar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Capacitaciones obtenidas', data: await capacitacionService.listar(req.query, req.user) });
  }),
  mias: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Mis capacitaciones', data: await capacitacionService.mias(req.user) });
  }),
  invitacionesPendientes: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Invitaciones sin responder', data: await capacitacionService.invitacionesPendientes(req.user) });
  }),
  responder: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Respuesta registrada', data: await capacitacionService.responderInvitacion(req.params.uuid, req.body.respuesta, req.user) });
  }),
  candidatos: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Personas que se pueden invitar', data: await capacitacionService.candidatos(req.user) });
  }),
  detalle: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Capacitación obtenida', data: await capacitacionService.detalle(req.params.uuid, req.user) });
  }),
  crear: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { statusCode: 201, message: 'Capacitación programada', data: await capacitacionService.crear(req.body, req.user) });
  }),
  actualizar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Capacitación actualizada', data: await capacitacionService.actualizar(req.params.uuid, req.body, req.user) });
  }),
  eliminar: asyncHandler(async (req, res) => {
    await capacitacionService.eliminar(req.params.uuid, req.user);
    ApiResponse.send(res, { message: 'Capacitación eliminada', data: null });
  }),
  habilitar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Marcación habilitada', data: await capacitacionService.cambiarEstado(req.params.uuid, 'ABIERTA', req.user) });
  }),
  cerrar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Capacitación cerrada', data: await capacitacionService.cambiarEstado(req.params.uuid, 'CERRADA', req.user) });
  }),
  firmar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Firma guardada', data: await capacitacionService.firmar(req.params.uuid, req.body, req.user) });
  }),
  marcar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Asistencia registrada', data: await capacitacionService.marcar(req.params.uuid, req.body, req.user) });
  }),
  marcarBiometrico: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Reconocimiento procesado', data: await capacitacionService.marcarBiometrico(req.params.uuid, req.body, req.user) });
  }),
};

export default capacitacionController;

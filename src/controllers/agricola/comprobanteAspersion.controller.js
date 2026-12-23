import { comprobanteAspersionService } from '../../services/agricola/comprobanteAspersion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const comprobanteAspersionController = {
  list: asyncHandler(async (req, res) => {
    const { items, meta } = await comprobanteAspersionService.list(req.query, req.user);
    ApiResponse.send(res, { message: 'Comprobantes de aspersión obtenidos correctamente', data: { items, meta } });
  }),

  getByUuid: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.getByUuid(req.params.uuid, req.user);
    ApiResponse.send(res, { message: 'Comprobante de aspersión obtenido correctamente', data: comprobante });
  }),

  update: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.update(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Comprobante de aspersión actualizado correctamente', data: comprobante });
  }),

  emitir: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.emitir(req.params.uuid, req.user?.id, req.user, req.body?.firma);
    ApiResponse.send(res, { message: 'Comprobante de aspersión emitido correctamente', data: comprobante });
  }),

  enviarCorreo: asyncHandler(async (req, res) => {
    const pdf = req.files?.pdf?.[0];
    const kmz = req.files?.kmz?.[0];
    const comprobante = await comprobanteAspersionService.enviarCorreo(
      req.params.uuid,
      { pdfBuffer: pdf?.buffer, pdfNombre: pdf?.originalname, kmzBuffer: kmz?.buffer ?? null, kmzNombre: kmz?.originalname ?? null },
      req.user?.id,
      req.user,
    );
    ApiResponse.send(res, { message: 'Comprobante enviado por correo', data: comprobante });
  }),

  subirKml: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.subirKml(req.params.uuid, req.file, req.body?.geometria, req.user?.id, req.user, req.body?.equipoUuid || null);
    ApiResponse.send(res, { message: 'Recorrido (KML) guardado', data: comprobante });
  }),

  quitarKml: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Recorrido (KML) quitado', data: await comprobanteAspersionService.quitarKml(req.params.uuid, req.user?.id, req.user, req.params.kmlUuid || null) });
  }),

  descargarKml: asyncHandler(async (req, res) => {
    const { texto, nombre } = await comprobanteAspersionService.descargarKml(req.params.uuid, req.user, req.params.kmlUuid || null);
    res.setHeader('Content-Type', 'application/vnd.google-earth.kml+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre.replace(/"/g, '')}"`);
    res.send(texto);
  }),

  participantesDisponibles: asyncHandler(async (_req, res) => {
    ApiResponse.send(res, { message: 'Pilotos y asistentes disponibles', data: await comprobanteAspersionService.participantesDisponibles() });
  }),

  reporteHectareas: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Hectáreas asperjadas por colaborador', data: await comprobanteAspersionService.reporteHectareas(req.query, req.user) });
  }),

  restaurar: asyncHandler(async (req, res) => {
    const data = await comprobanteAspersionService.restaurar(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: `Comprobante ${data.numero} restaurado`, data });
  }),

  eliminar: asyncHandler(async (req, res) => {
    const data = await comprobanteAspersionService.eliminar(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: `Comprobante ${data.numero} eliminado`, data });
  }),

  pdf: asyncHandler(async (req, res) => {
    const { generarComprobanteAspersionPdf } = await import('../../utils/comprobanteAspersionPdf.js');
    const c = await comprobanteAspersionService.getByUuid(req.params.uuid, req.user);
    const buffer = Buffer.from(generarComprobanteAspersionPdf(c).output('arraybuffer'));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Comprobante-Aspersion-${c.numero}.pdf"`);
    res.send(buffer);
  }),

  volverABorrador: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.volverABorrador(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Comprobante devuelto a borrador', data: comprobante });
  }),

  anular: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.anular(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Comprobante de aspersión anulado correctamente', data: comprobante });
  }),

  regenerar: asyncHandler(async (req, res) => {
    const comprobante = await comprobanteAspersionService.regenerar(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Borrador de comprobante regenerado correctamente', data: comprobante });
  }),
};

export default comprobanteAspersionController;

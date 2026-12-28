import { estimacionFincaService } from '../../services/agricola/estimacionFinca.service.js';
import { configuracionService } from '../../services/sistema/configuracion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const estimacionFincaController = {
  listarCambios: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Re-estimaciones obtenidas correctamente', data: await estimacionFincaService.listarCambios(req.query, req.user) });
  }),
  historial: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Historial de estimaciones obtenido correctamente', data: await estimacionFincaService.historial(req.query, req.user) });
  }),
  aprobarCambio: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Estimación aprobada', data: await estimacionFincaService.resolverCambio(req.params.uuid, { aprobar: true }, req.user?.id, req.user) });
  }),
  rechazarCambio: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Estimación rechazada', data: await estimacionFincaService.resolverCambio(req.params.uuid, { aprobar: false, motivo: req.body?.motivo }, req.user?.id, req.user) });
  }),
  getConfig: asyncHandler(async (_req, res) => {
    ApiResponse.send(res, { message: 'Configuración obtenida correctamente', data: await configuracionService.getEstimacionConfig() });
  }),
  setConfig: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Configuración guardada correctamente', data: await configuracionService.setEstimacionConfig(req.body, req.user?.id) });
  }),

  // Próximas semanas a estimar + fincas habilitadas + tasa de conversión.
  getSemanas: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.getSemanasAEstimar(req.query, req.user);
    ApiResponse.send(res, { message: 'Semanas a estimar obtenidas correctamente', data });
  }),

  list: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.listarEstimaciones(req.query, req.user);
    ApiResponse.send(res, { message: 'Estimaciones obtenidas correctamente', data });
  }),

  save: asyncHandler(async (req, res) => {
    const resultado = await estimacionFincaService.guardarEstimaciones(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Estimaciones guardadas correctamente', data: resultado });
  }),

  remove: asyncHandler(async (req, res) => {
    await estimacionFincaService.eliminarEstimacion(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Estimación eliminada correctamente' });
  }),

  escalera: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.getEscalera(req.query, req.user);
    ApiResponse.send(res, { message: 'Vista escalera obtenida correctamente', data });
  }),

  pivote: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.getPivotePorFinca(req.query, req.user);
    ApiResponse.send(res, { message: 'Vista pivote por finca obtenida correctamente', data });
  }),

  exportarPivote: asyncHandler(async (req, res) => {
    const buffer = await estimacionFincaService.exportPivoteToExcel(req.query, req.user);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="estimaciones-por-finca-${Date.now()}.xlsx"`);
    res.send(buffer);
  }),

  // Endpoint público (sin login, protegido por apiKey en la query — ver
  // requireReportApiKey.middleware.js) para que Excel Power Query pueda
  // refrescar el reporte solo, apuntando siempre a la misma URL. Ve TODAS
  // las fincas (no hay `req.user` acá) — es intencional, es un reporte
  // gerencial, no una vista con el scoping por finca de un usuario puntual.
  exportarPivoteCsv: asyncHandler(async (req, res) => {
    const csv = await estimacionFincaService.exportPivoteToCsv(req.query, {});
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="estimaciones-por-finca-${Date.now()}.csv"`);
    res.send(csv);
  }),

  comparativo: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.getComparativo(req.query, req.user);
    ApiResponse.send(res, { message: 'Comparativo estimado vs. real obtenido correctamente', data });
  }),

  exportarComparativo: asyncHandler(async (req, res) => {
    const buffer = await estimacionFincaService.exportComparativoToExcel(req.query, req.user);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="comparativo-estimado-vs-real-${Date.now()}.xlsx"`);
    res.send(buffer);
  }),

  resumenFinca: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.getResumenFinca(req.query, req.user);
    ApiResponse.send(res, { message: 'Resumen de racimos de la finca obtenido correctamente', data });
  }),

  liquidarSemana: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.liquidarSemana(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Semana liquidada correctamente', data });
  }),

  quitarLiquidacionSemana: asyncHandler(async (req, res) => {
    await estimacionFincaService.quitarLiquidacionSemana(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Liquidación de semana eliminada correctamente' });
  }),

  liquidarSemanasMasivo: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.liquidarSemanasMasivo(req.body, req.user?.id, req.user);
    ApiResponse.send(res, {
      message: `Liquidación masiva completada: ${data.creadas + data.reabiertas} nueva(s), ${data.yaLiquidadas} ya estaban liquidadas`,
      data,
    });
  }),

  guardarPatronCortePct: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.guardarPatronCortePct(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Porcentajes guardados correctamente', data });
  }),

  guardarRatioCajasPorSemana: asyncHandler(async (req, res) => {
    const data = await estimacionFincaService.guardarRatioCajasPorSemana(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Ratios guardados correctamente', data });
  }),

  bulkUpload: asyncHandler(async (req, res) => {
    const resultado = await estimacionFincaService.bulkCreateEstimaciones(req.file, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Cargue masivo de estimaciones procesado', data: resultado });
  }),

  bulkUpdate: asyncHandler(async (req, res) => {
    const resultado = await estimacionFincaService.bulkUpdateEstimaciones(req.file, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Actualización masiva de estimaciones procesada', data: resultado });
  }),
};

export default estimacionFincaController;

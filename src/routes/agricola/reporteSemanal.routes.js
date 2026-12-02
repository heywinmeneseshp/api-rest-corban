import { Router } from 'express';
import Joi from 'joi';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireReportApiKey } from '../../middlewares/requireReportApiKey.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { reporteSemanalService } from '../../services/agricola/reporteSemanal.service.js';

const router = Router();

const semana = Joi.string().trim().pattern(/^[Ss]?\d{1,2}(-\d{4})?$/);
const schema = Joi.object({
  body: Joi.object({}),
  params: Joi.object({}),
  query: Joi.object({
    apiKey: Joi.string().required(),
    anio: Joi.number().integer().min(2000).max(2100),
    semana: Joi.string().trim().pattern(/^[Ss]?\d{1,2}(-\d{4})?(,[Ss]?\d{1,2}(-\d{4})?)*$/),
    desde: semana,
    hasta: semana,
    finca: Joi.string().trim().max(500),
    formato: Joi.string().valid('csv', 'json').default('csv'),
  }),
});

/**
 * @openapi
 * /reportes/semanal:
 *   get:
 *     tags: [Reportes]
 *     summary: Reporte semanal por finca para Excel (SB_H3, SB_H5, YLI, YLS, precipitación, insumos asperjados)
 *     description: Sin login; protegido con `apiKey` en la query (REPORTES_API_KEY). Filtros anio, semana, desde, hasta, finca, formato.
 */
// Sin `auth` a propósito: lo consume Excel Power Query, que no maneja login. Ve todas las fincas (reporte gerencial).
router.get(
  '/semanal',
  requireReportApiKey,
  validate(schema),
  asyncHandler(async (req, res) => {
    if (req.query.formato === 'json') {
      res.json(await reporteSemanalService.filas(req.query));
      return;
    }
    const csv = await reporteSemanalService.csv(req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="reporte-semanal.csv"');
    res.send(csv);
  }),
);

export default router;

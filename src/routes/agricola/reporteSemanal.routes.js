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
 *     summary: Reporte semanal por finca para Excel Power Query — sin login, protegido por `apiKey` en la query
 *     description: |
 *       Una fila por finca y semana con:
 *       - **SB_H3 / SB_H5**: indicador de Suma Bruta de la hoja 3 y 5 (misma fórmula del gráfico de Sigatoka).
 *       - **YLI / YLS**: promedio de las evaluaciones de Infección de la semana.
 *       - **Precipitacion**: suma de los mm de la semana. El dato de cada día sale, en este orden, de: 1) la estación
 *         meteorológica conectada a la finca (WeatherLink; Open-Meteo no cuenta), 2) el analista (Clima, ingreso manual en
 *         la app móvil), 3) la finca (Precipitación diaria).
 *       - **InsumoPrincipal / InsumoSecundario**: insumos de la mezcla (receta activa) de las aspersiones EJECUTADAS
 *         en la semana; si hubo varios se separan con « / ».
 *
 *       Sin datos en una semana, la celda sale vacía. Sin filtros de semana trae el año actual. Solo semanas ya iniciadas.
 *       Pensado para Excel: Datos → Obtener datos → Desde la Web, y «Actualizar todo» para refrescar.
 *
 *       Ejemplos:
 *       - Todo el año 2026, todas las fincas: `/reportes/semanal?apiKey=XXXX&anio=2026`
 *       - Una finca y una semana: `/reportes/semanal?apiKey=XXXX&finca=OASIS&semana=S21-2026`
 *       - Varias fincas en un rango: `/reportes/semanal?apiKey=XXXX&finca=OASIS,PALMA&desde=S18&hasta=S25&anio=2026`
 *       - En JSON: `/reportes/semanal?apiKey=XXXX&anio=2026&formato=json`
 *     parameters:
 *       - in: query
 *         name: apiKey
 *         required: true
 *         schema: { type: string }
 *         description: Clave de reporte (REPORTES_API_KEY del servidor) — trátala como una contraseña.
 *       - in: query
 *         name: anio
 *         schema: { type: integer, example: 2026 }
 *         description: Año de las semanas. También es el año por defecto de `semana`, `desde` y `hasta` cuando no traen año.
 *       - in: query
 *         name: semana
 *         schema: { type: string, example: "S21-2026" }
 *         description: Una o varias semanas separadas por coma (`21`, `S21`, `S21-2026`, `20,21`). Si viene, se ignoran `desde`/`hasta`.
 *       - in: query
 *         name: desde
 *         schema: { type: string, example: "S18" }
 *         description: Primera semana del rango (`S18` o `S18-2026`).
 *       - in: query
 *         name: hasta
 *         schema: { type: string, example: "S25" }
 *         description: Última semana del rango (`S25` o `S25-2026`).
 *       - in: query
 *         name: finca
 *         schema: { type: string, example: "OASIS,PALMA" }
 *         description: Nombre(s) o uuid(s) de finca separados por coma, sin importar mayúsculas. Sin este filtro trae todas.
 *       - in: query
 *         name: formato
 *         schema: { type: string, enum: [csv, json], default: csv }
 *     responses:
 *       200:
 *         description: CSV (UTF-8 con BOM) o JSON con las columnas Finca, Semana, SB_H3, SB_H5, YLI, YLS, Precipitacion, InsumoPrincipal, InsumoSecundario.
 *         content:
 *           text/csv:
 *             schema: { type: string, example: "Finca,Semana,SB_H3,SB_H5,YLI,YLS,Precipitacion,InsumoPrincipal,InsumoSecundario\nPALMA,S44-2026,149.33,309.33,7.83,11.93,13,SUBTIKIND EC,REFLECT 125 EC" }
 *       401: { description: apiKey inválida o no configurada }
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

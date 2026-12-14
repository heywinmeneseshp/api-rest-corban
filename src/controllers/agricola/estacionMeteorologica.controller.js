import { pronosticoEstacionService } from '../../services/agricola/pronosticoEstacion.service.js';
import { estacionMeteorologicaService } from '../../services/agricola/estacionMeteorologica.service.js';
import { estacionRegistroService } from '../../services/agricola/estacionRegistro.service.js';
import { climaComparativaService } from '../../services/agricola/climaComparativa.service.js';
import { openMeteoService } from '../../services/agricola/openMeteo.service.js';
import { configuracionService } from '../../services/sistema/configuracion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const estacionMeteorologicaController = {
  // ─── Administración de estaciones ───
  estacionesListar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Estaciones obtenidas correctamente', data: await estacionRegistroService.listar() });
  }),
  estacionesCrear: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { statusCode: 201, message: 'Estación creada correctamente', data: await estacionRegistroService.crear(req.body, req.user?.id) });
  }),
  estacionesActualizar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Estación actualizada correctamente', data: await estacionRegistroService.actualizar(Number(req.params.id), req.body, req.user?.id) });
  }),
  estacionesEliminar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Estación eliminada correctamente', data: await estacionRegistroService.eliminar(Number(req.params.id), req.user?.id) });
  }),
  estacionesFincas: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Fincas de la estación guardadas correctamente', data: await estacionRegistroService.asignarFincas(Number(req.params.id), req.body.fincaUuids) });
  }),
  estacionesProbar: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { message: 'Prueba de conexión realizada', data: await estacionRegistroService.probar(Number(req.params.id)) });
  }),

  pronostico: asyncHandler(async (req, res) => {
    // Por finca (`fincaUuid`) o por estación (`estacion`).
    const data = req.query.fincaUuid ? await pronosticoEstacionService.obtenerPorFinca(String(req.query.fincaUuid)) : await pronosticoEstacionService.obtener(req.query.estacion);
    ApiResponse.send(res, { message: 'Pronóstico obtenido correctamente', data });
  }),
  actual: asyncHandler(async (req, res) => {
    const data = await estacionMeteorologicaService.obtenerActual(req.query.estacion);
    ApiResponse.send(res, { message: 'Condiciones actuales obtenidas correctamente', data });
  }),

  // Estado de conexión (¿más de 24 h sin datos?) — lo muestra el modal de
  // configuración de alertas.
  estadoConexion: asyncHandler(async (req, res) => {
    const data = await estacionMeteorologicaService.verificarSinDatos();
    ApiResponse.send(res, { message: 'Estado de la estación obtenido correctamente', data });
  }),

  // ─── Open-Meteo (clima por finca) ───
  openMeteoFincas: asyncHandler(async (req, res) => {
    const data = await openMeteoService.fincasConCoordenadas(req.user);
    ApiResponse.send(res, { message: 'Fincas obtenidas correctamente', data });
  }),

  comparativaFuentes: asyncHandler(async (req, res) => {
    const data = await climaComparativaService.fuentes(req.user);
    ApiResponse.send(res, { message: 'Fuentes de clima obtenidas correctamente', data });
  }),

  comparativaDatos: asyncHandler(async (req, res) => {
    const { fuentes, fechaDesde, fechaHasta } = req.query;
    const items = await climaComparativaService.datos(
      { fuentes: fuentes ? String(fuentes).split(',').filter(Boolean) : [], fechaDesde, fechaHasta },
      req.user,
    );
    ApiResponse.send(res, { message: 'Datos de clima obtenidos correctamente', data: { items } });
  }),

  openMeteoActuales: asyncHandler(async (req, res) => {
    const data = await openMeteoService.actuales(req.user);
    ApiResponse.send(res, { message: 'Condiciones actuales (Open-Meteo) obtenidas correctamente', data });
  }),

  openMeteoSemanal: asyncHandler(async (req, res) => {
    const anio = Number(req.query.anio) || new Date().getFullYear();
    const base = req.query.base != null && req.query.base !== '' ? Number(req.query.base) : 14;
    const fincaUuids = req.query.fincaUuids ? String(req.query.fincaUuids).split(',').filter(Boolean) : [];
    ApiResponse.send(res, { message: 'Clima semanal obtenido', data: await openMeteoService.semanal({ anio, fincaUuids, base: Number.isFinite(base) ? base : 14 }, req.user) });
  }),
  openMeteoListar: asyncHandler(async (req, res) => {
    const { fincaUuids, fechaDesde, fechaHasta } = req.query;
    const items = await openMeteoService.listar(
      { fincaUuids: fincaUuids ? String(fincaUuids).split(',').filter(Boolean) : [], fechaDesde, fechaHasta },
      req.user,
    );
    ApiResponse.send(res, { message: 'Clima de Open-Meteo obtenido correctamente', data: { items } });
  }),

  openMeteoActualizar: asyncHandler(async (req, res) => {
    const data = await openMeteoService.actualizar(req.body || {}, req.user?.id);
    ApiResponse.send(res, {
      message: `Open-Meteo actualizado: ${data.fincas.length} finca(s)${data.errores.length ? `, ${data.errores.length} con error` : ''}`,
      data,
    });
  }),

  openMeteoActualizarFaltantes: asyncHandler(async (req, res) => {
    const data = await openMeteoService.actualizarFaltantes(req.user);
    ApiResponse.send(res, { message: `Open-Meteo: ${data.fincas.length} finca(s) rellenadas`, data });
  }),

  openMeteoGetConfig: asyncHandler(async (req, res) => {
    const data = await configuracionService.getOpenMeteoConfig();
    ApiResponse.send(res, { message: 'Configuración de Open-Meteo obtenida correctamente', data });
  }),

  openMeteoSetConfig: asyncHandler(async (req, res) => {
    const data = await configuracionService.setOpenMeteoConfig({ frecuencia: req.body.frecuencia }, req.user?.id);
    ApiResponse.send(res, { message: 'Configuración de Open-Meteo guardada correctamente', data });
  }),

  getUcBases: asyncHandler(async (req, res) => {
    const data = await configuracionService.getEstacionUcBases();
    ApiResponse.send(res, { message: 'Bases de unidades calóricas obtenidas correctamente', data });
  }),

  setUcBases: asyncHandler(async (req, res) => {
    const data = await configuracionService.setEstacionUcBases(req.body.bases, req.user?.id);
    ApiResponse.send(res, { message: 'Bases de unidades calóricas guardadas correctamente', data });
  }),

  getAlertaDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.getEstacionAlertaDestinatarios();
    ApiResponse.send(res, { message: 'Destinatarios obtenidos correctamente', data });
  }),

  setAlertaDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.setEstacionAlertaDestinatarios(req.body, req.user?.id);
    ApiResponse.send(res, { message: 'Destinatarios guardados correctamente', data });
  }),

  historico: asyncHandler(async (req, res) => {
    const items = await estacionMeteorologicaService.listarHistorico(req.query);
    ApiResponse.send(res, { message: 'Histórico obtenido correctamente', data: { items } });
  }),

  // Sincronización manual — un día puntual (`fecha`), un rango
  // (`fechaDesde`/`fechaHasta`), o por defecto (sin nada en el body) el día
  // de ayer. El cron diario (ver cron.controller.js) usa el default.
  sincronizar: asyncHandler(async (req, res) => {
    const { fecha, fechaDesde, fechaHasta } = req.body || {};
    const estacion = req.body?.estacion ?? req.query.estacion;

    if (fechaDesde && fechaHasta) {
      const resultado = await estacionMeteorologicaService.sincronizarRango(fechaDesde, fechaHasta, estacion);
      ApiResponse.send(res, {
        message: `Sincronizados ${resultado.sincronizados.length} día(s)${resultado.errores.length ? `, ${resultado.errores.length} con error` : ''}`,
        data: resultado,
      });
      return;
    }

    const fechaFinal = fecha || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const fila = await estacionMeteorologicaService.sincronizarFecha(fechaFinal, estacion);
    ApiResponse.send(res, { message: `Estación sincronizada para ${fechaFinal}`, data: fila });
  }),

  // Llamado al abrir el módulo (ver estacion-meteorologica/page.js) — rellena
  // en silencio los días del último mes que todavía no tienen dato.
  sincronizarFaltantes: asyncHandler(async (req, res) => {
    const resultado = await estacionMeteorologicaService.sincronizarFaltantes(req.body?.estacion ?? req.query.estacion);
    ApiResponse.send(res, {
      message: resultado.sincronizados.length
        ? `Se rellenaron ${resultado.sincronizados.length} día(s) faltante(s)`
        : 'No había días faltantes en el último mes',
      data: resultado,
    });
  }),
};

export default estacionMeteorologicaController;

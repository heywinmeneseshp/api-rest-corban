import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { env } from './config/env.config.js';
import { corsConfig } from './config/cors.config.js';
import { logger } from './utils/logger.js';
import { globalRateLimiter } from './middlewares/rateLimiter.middleware.js';
import { notFound } from './middlewares/notFound.middleware.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { swaggerSpec } from './docs/swagger.js';

import authRoutes from './routes/seguridad/auth.routes.js';
import userRoutes from './routes/seguridad/user.routes.js';
import roleRoutes from './routes/seguridad/role.routes.js';
import permisoRoutes from './routes/seguridad/permiso.routes.js';
import menuRoutes from './routes/seguridad/menuItem.routes.js';

import fincaRoutes from './routes/agricola/finca.routes.js';
import fincaCapaMapaRoutes from './routes/agricola/fincaCapaMapa.routes.js';
import ucEmbolseRoutes from './routes/agricola/ucEmbolse.routes.js';
import productoRoutes from './routes/agricola/producto.routes.js';
import transportadoraRoutes from './routes/agricola/transportadora.routes.js';
import cajaNacionalRoutes from './routes/agricola/cajaNacional.routes.js';
import cajaMenorRoutes from './routes/agricola/cajaMenor.routes.js';
import certificacionRoutes from './routes/agricola/certificacion.routes.js';
import pqrRoutes from './routes/sistema/pqr.routes.js';
import incidenteRoutes from './routes/sistema/incidente.routes.js';
import grupoFincaRoutes from './routes/agricola/grupoFinca.routes.js';
import zonaRoutes from './routes/agricola/zona.routes.js';
import loteRoutes from './routes/agricola/lote.routes.js';
import plantaRoutes from './routes/agricola/planta.routes.js';
import categoriaPlantaRoutes from './routes/agricola/categoriaPlanta.routes.js';
import tipoEvaluacionRoutes from './routes/agricola/tipoEvaluacion.routes.js';
import semanaRoutes from './routes/agricola/semana.routes.js';
import evaluacionRoutes from './routes/agricola/evaluacion.routes.js';
import evaluacionRecorridoRoutes from './routes/agricola/evaluacionRecorrido.routes.js';
import infeccionRoutes from './routes/agricola/infeccion.routes.js';
import conteoHojasRoutes from './routes/agricola/conteoHojas.routes.js';
import emisionFoliarRoutes from './routes/agricola/emisionFoliar.routes.js';
import sumaBrutaRoutes from './routes/agricola/sumaBruta.routes.js';
import motivoRepiqueRoutes from './routes/agricola/motivoRepique.routes.js';
import motivoRecuseRoutes from './routes/agricola/motivoRecuse.routes.js';
import racimoMovimientoRoutes from './routes/agricola/racimoMovimiento.routes.js';
import precalibracionRoutes from './routes/agricola/precalibracion.routes.js';
import asistenciaRoutes from './routes/agricola/asistencia.routes.js';
import produccionSemanalRoutes from './routes/agricola/produccionSemanal.routes.js';
import pronosticoRoutes from './routes/agricola/pronostico.routes.js';
import proyeccionRoutes from './routes/agricola/proyeccion.routes.js';
import estimacionFincaRoutes from './routes/agricola/estimacionFinca.routes.js';
import reporteSemanalRoutes from './routes/agricola/reporteSemanal.routes.js';
import dashboardRoutes from './routes/agricola/dashboard.routes.js';
import laborCulturalRoutes from './routes/agricola/laborCultural.routes.js';
import climaRoutes from './routes/agricola/clima.routes.js';
import precipitacionDiariaRoutes from './routes/agricola/precipitacionDiaria.routes.js';
import estacionMeteorologicaRoutes from './routes/agricola/estacionMeteorologica.routes.js';
import loteAreaConfigRoutes from './routes/agricola/loteAreaConfig.routes.js';
import categoriaLaborRoutes from './routes/agricola/categoriaLabor.routes.js';
import laborRoutes from './routes/agricola/labor.routes.js';
import laborSerieRoutes from './routes/agricola/laborSerie.routes.js';
import laborOcurrenciaRoutes from './routes/agricola/laborOcurrencia.routes.js';
import estadioSigatokaRoutes from './routes/agricola/estadioSigatoka.routes.js';
import colaboradorRoutes from './routes/agricola/colaborador.routes.js';
import capacitacionRoutes from './routes/agricola/capacitacion.routes.js';
import programacionCorteRoutes from './routes/agricola/programacionCorte.routes.js';
import rechazoCorteRoutes from './routes/agricola/rechazoCorte.routes.js';
import aspersionProgramacionRoutes from './routes/agricola/aspersionProgramacion.routes.js';
import pistaRoutes from './routes/agricola/pista.routes.js';
import cargoRoutes from './routes/seguridad/cargo.routes.js';
import comprobanteAspersionRoutes from './routes/agricola/comprobanteAspersion.routes.js';
import informeIcaRoutes from './routes/agricola/informeIca.routes.js';
import manipuladorPlaguicidaRoutes from './routes/agricola/manipuladorPlaguicida.routes.js';
import ingredienteActivoRoutes from './routes/agricola/ingredienteActivo.routes.js';
import fracLimiteRoutes from './routes/agricola/fracLimite.routes.js';
import ingredienteActivoInsumoRoutes from './routes/agricola/ingredienteActivoInsumo.routes.js';

import configuracionRoutes from './routes/sistema/configuracion.routes.js';
import resetDatosRoutes from './routes/sistema/resetDatos.routes.js';
import setupRoutes from './routes/sistema/setup.routes.js';
import backupRoutes from './routes/sistema/backup.routes.js';
import cronRoutes from './routes/sistema/cron.routes.js';
import pushRoutes from './routes/sistema/push.routes.js';
import notificacionRoutes from './routes/sistema/notificacion.routes.js';
import comunicadoRoutes from './routes/sistema/comunicado.routes.js';
import iaRedaccionRoutes from './routes/ia/redaccion.routes.js';
import inventarioRoutes from './routes/inventario/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const app = express();

// Detrás de proxy inverso (Hostinger/Docker) Express recibe X-Forwarded-For.
// Sin esto express-rate-limit lanza ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set('trust proxy', 1);

app.disable('x-powered-by');
app.use(cookieParser());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com'],
        'style-src': ["'self'", "'unsafe-inline'"],
      },
    },
  }),
);
app.use(cors(corsConfig));
app.use(compression());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));
app.use(
  morgan('combined', {
    stream: { write: (message) => logger.info(message.trim()) },
  }),
);
app.use(globalRateLimiter);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (_req, res) => res.json(swaggerSpec));

app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

app.get('/dashboard', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/dashboard.html'));
});

const router = express.Router();
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.use('/permisos', permisoRoutes);
router.use('/menu', menuRoutes);

router.use('/fincas', fincaRoutes);
router.use('/fincas', fincaCapaMapaRoutes);
router.use('/productos', productoRoutes);
router.use('/transportadoras', transportadoraRoutes);
router.use('/cajas-nacionales', cajaNacionalRoutes);
router.use('/cajas-menores', cajaMenorRoutes);
router.use('/certificaciones', certificacionRoutes);
router.use('/pqr', pqrRoutes);
router.use('/incidentes', incidenteRoutes);
router.use('/grupos-finca', grupoFincaRoutes);
router.use('/zonas', zonaRoutes);
router.use('/lotes', loteRoutes);
router.use('/plantas', plantaRoutes);
router.use('/categorias-planta', categoriaPlantaRoutes);
router.use('/tipos-evaluacion', tipoEvaluacionRoutes);
router.use('/semanas', semanaRoutes);
// Los tres routers siguientes comparten el prefijo '/evaluaciones':
// evaluacionRoutes maneja '/', '/:uuid'; los otros anidan '/:uuid/infeccion',
// '/:uuid/conteo-hojas' y '/:uuid/suma-bruta' respectivamente.
// Recorridos del evaluador: antes que evaluacionRoutes para que '/recorridos' no caiga en '/:uuid'.
router.use('/evaluaciones/recorridos', evaluacionRecorridoRoutes);
router.use('/evaluaciones', evaluacionRoutes);
router.use('/evaluaciones', infeccionRoutes);
router.use('/evaluaciones', conteoHojasRoutes);
router.use('/evaluaciones', emisionFoliarRoutes);
router.use('/evaluaciones', sumaBrutaRoutes);

router.use('/motivos-repique', motivoRepiqueRoutes);
router.use('/motivos-recuse', motivoRecuseRoutes);
router.use('/racimo-movimientos', racimoMovimientoRoutes);
router.use('/precalibracion', precalibracionRoutes);
router.use('/asistencia', asistenciaRoutes);
router.use('/produccion-semanal', produccionSemanalRoutes);
router.use('/pronostico', pronosticoRoutes);
router.use('/proyeccion', proyeccionRoutes);
router.use('/estimaciones', estimacionFincaRoutes);
router.use('/reportes', reporteSemanalRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/labores-culturales', laborCulturalRoutes);
router.use('/clima', climaRoutes);
// Alias por compatibilidad con builds de la app móvil ya instalados que
// todavía le pegan a /precipitaciones (nombre anterior del módulo).
router.use('/precipitaciones', climaRoutes);
router.use('/precipitacion-diaria', precipitacionDiariaRoutes);
router.use('/estacion-meteorologica', estacionMeteorologicaRoutes);
router.use('/reportes/uc-embolse', ucEmbolseRoutes);
router.use('/lote-area-config', loteAreaConfigRoutes);
router.use('/categorias-labor', categoriaLaborRoutes);
router.use('/labores', laborRoutes);
router.use('/labor-series', laborSerieRoutes);
router.use('/labor-ocurrencias', laborOcurrenciaRoutes);
router.use('/estadios-sigatoka', estadioSigatokaRoutes);
router.use('/colaboradores', colaboradorRoutes);
router.use('/capacitaciones', capacitacionRoutes);
router.use('/programacion-corte', programacionCorteRoutes);
router.use('/rechazos-corte', rechazoCorteRoutes);
router.use('/aspersiones', aspersionProgramacionRoutes);
router.use('/pistas', pistaRoutes);
router.use('/cargos', cargoRoutes);
router.use('/comprobantes-aspersion', comprobanteAspersionRoutes);
router.use('/sanidad-vegetal/informe-ica', informeIcaRoutes);
router.use('/sanidad-vegetal/manipuladores', manipuladorPlaguicidaRoutes);
// El router de /insumos debe montarse ANTES que el genérico de
// /ingredientes-activos — si no, `GET /:uuid` de ese último matchea
// "insumos" como si fuera un uuid y nunca llega acá.
router.use('/ingredientes-activos/insumos', ingredienteActivoInsumoRoutes);
router.use('/ingredientes-activos', ingredienteActivoRoutes);
router.use('/frac-limites', fracLimiteRoutes);

router.use('/configuraciones', configuracionRoutes);
router.use('/push', pushRoutes);
router.use('/notificaciones', notificacionRoutes);
router.use('/comunicados', comunicadoRoutes);
router.use('/ia', iaRedaccionRoutes);
router.use('/sistema', resetDatosRoutes);
router.use('/sistema', setupRoutes);
router.use('/sistema', backupRoutes);
  router.use('/cron', cronRoutes);
  router.use('/inventarios', inventarioRoutes);

  app.use(env.apiPrefix, router);

app.get('/health', (_req, res) => res.json({ success: true, message: 'OK', data: null }));

app.use(notFound);
app.use(errorHandler);

export default app;

import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadSoportesCajaMenor } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { cajaMenorService } from '../../services/agricola/cajaMenor.service.js';
import { cajaMenorCatalogoService as catalogo } from '../../services/agricola/cajaMenorCatalogo.service.js';
import { anexarSoportesLegalizacion } from '../../utils/cajaMenorSoportesPdf.js';
import { generarLegalizacionCajaMenorPdf, generarReporteCajaMenorPdf } from '../../utils/cajaMenorPdf.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { ApiError } from '../../utils/ApiError.js';

// Caja menor. El acceso de operación se valida en el servicio (responsable de la caja o `caja_menor.administrar`);
// el maestro (crear/editar/eliminar cajas) y el reembolso exigen `caja_menor.administrar`.
const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv1'] });
const fechaYmd = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const conUuid = (body = Joi.object({}), query = Joi.object({})) => validate(Joi.object({ params: Joi.object({ uuid: uuid.required() }), query, body }));
const sinNada = (body = Joi.object({})) => validate(Joi.object({ params: Joi.object({}), query: Joi.object({}), body }));
const admin = permission(PERMISSIONS.CAJA_MENOR_ADMINISTRAR);
const enviarPdf = (res, doc, nombre) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${nombre}"`);
  res.send(Buffer.from(doc.output('arraybuffer')));
};

const caja = {
  nombre: Joi.string().trim().max(120),
  responsableUuid: uuid,
  usuarioUuids: Joi.array().max(50).items(uuid),
  consecutivoInicial: Joi.number().integer().min(1).max(999999),
  correosDestino: Joi.array().max(30).items(Joi.string().trim().email({ tlds: { allow: false } })),
  fincaUuid: uuid.allow(null, ''),
  montoFondo: Joi.number().positive().precision(2),
  estado: Joi.boolean(),
};
const gasto = {
  fecha: fechaYmd,
  concepto: Joi.string().trim().max(255),
  proveedor: Joi.string().trim().max(150).allow('', null),
  nit: Joi.string().trim().max(30).allow('', null),
  numeroFactura: Joi.string().trim().max(50).allow('', null),
  observacion: Joi.string().trim().max(500).allow('', null),
  tipoDocumento: Joi.string().valid('FACTURA', 'CUENTA_COBRO', 'RECIBO_CAJA'),
  retenciones: Joi.alternatives().try(
    Joi.string().max(5000),
    Joi.array().max(10).items(Joi.object({
      tipo: Joi.string().valid('RETEFUENTE', 'RETEICA', 'RETEIVA', 'OTRA').required(),
      descripcion: Joi.string().trim().max(100).allow('', null),
      porcentaje: Joi.number().greater(0).less(100).allow(null),
      valor: Joi.number().positive().precision(2).allow(null),
    })),
  ),
  valor: Joi.number().positive().precision(2),
  medioPago: Joi.string().valid('EFECTIVO', 'BANCO'),
  conceptos: Joi.alternatives().try(Joi.string().max(20000), Joi.array().max(50).items(Joi.object({ concepto: Joi.string().trim().max(255).required(), cantidad: Joi.number().positive(), valorUnitario: Joi.number().positive().precision(2), valor: Joi.number().positive().precision(2) }).or('valorUnitario', 'valor'))),
};
const filtros = Joi.object({ desde: fechaYmd, hasta: fechaYmd, estado: Joi.string().valid('SIN_LEGALIZAR', 'LEGALIZADO') });

// ---------- Maestro ----------
router.get('/maestro', auth, admin, asyncHandler(async (_req, res) => {
  ApiResponse.send(res, { message: 'Cajas menores', data: await cajaMenorService.listarMaestro() });
}));
router.post('/', auth, admin, sinNada(Joi.object({ ...caja, nombre: caja.nombre.required(), responsableUuid: caja.responsableUuid.required(), montoFondo: caja.montoFondo.required() })), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { statusCode: 201, message: 'Caja menor creada', data: await cajaMenorService.crear(req.body, req.user.id) });
}));
router.put('/:uuid', auth, admin, conUuid(Joi.object(caja).min(1)), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Caja menor actualizada', data: await cajaMenorService.editar(req.params.uuid, req.body, req.user.id) });
}));
router.delete('/:uuid', auth, admin, conUuid(), asyncHandler(async (req, res) => {
  await cajaMenorService.eliminar(req.params.uuid, req.user.id);
  ApiResponse.send(res, { message: 'Caja menor eliminada' });
}));

// ---------- Catálogo de conceptos (los proveedores usan el catálogo general de proveedores) ----------
const conceptoBody = { nombre: Joi.string().trim().max(255), estado: Joi.boolean() };
const unirBody = Joi.object({ destinoUuid: uuid.required() });
router.get('/catalogo/conceptos', auth, admin, asyncHandler(async (_req, res) => {
  ApiResponse.send(res, { message: 'Conceptos', data: await catalogo.listarConceptos() });
}));
router.post('/catalogo/conceptos', auth, admin, sinNada(Joi.object({ ...conceptoBody, nombre: conceptoBody.nombre.required() })), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { statusCode: 201, message: 'Concepto creado', data: await catalogo.crearConcepto(req.body) });
}));
router.put('/catalogo/conceptos/:uuid', auth, admin, conUuid(Joi.object(conceptoBody).min(1)), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Concepto actualizado', data: await catalogo.editarConcepto(req.params.uuid, req.body) });
}));
router.post('/catalogo/conceptos/:uuid/unir', auth, admin, conUuid(unirBody), asyncHandler(async (req, res) => {
  await catalogo.unirConcepto(req.params.uuid, req.body.destinoUuid);
  ApiResponse.send(res, { message: 'Conceptos unidos' });
}));
router.delete('/catalogo/conceptos/:uuid', auth, admin, conUuid(), asyncHandler(async (req, res) => {
  await catalogo.eliminarConcepto(req.params.uuid);
  ApiResponse.send(res, { message: 'Concepto eliminado' });
}));
// ---------- Gastos y soportes ----------
router.get('/sugerencias', auth, asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Conceptos y proveedores usados', data: await cajaMenorService.sugerencias(req.user) });
}));
router.put('/gastos/:uuid', auth, conUuid(Joi.object(gasto).min(1)), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Gasto actualizado', data: await cajaMenorService.editarGasto(req.params.uuid, req.body, req.user) });
}));
router.delete('/gastos/:uuid', auth, conUuid(), asyncHandler(async (req, res) => {
  await cajaMenorService.eliminarGasto(req.params.uuid, req.user);
  ApiResponse.send(res, { message: 'Gasto eliminado' });
}));
router.post('/gastos/:uuid/soportes', auth, uploadSoportesCajaMenor, asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Soportes agregados', data: await cajaMenorService.agregarSoportes(req.params.uuid, req.files, req.user) });
}));
router.delete('/soportes/:uuid', auth, conUuid(), asyncHandler(async (req, res) => {
  await cajaMenorService.eliminarSoporte(req.params.uuid, req.user);
  ApiResponse.send(res, { message: 'Soporte eliminado' });
}));
router.get('/soportes/:uuid/archivo', auth, conUuid(), asyncHandler(async (req, res) => {
  const a = await cajaMenorService.descargarSoporte(req.params.uuid, req.user);
  res.setHeader('Content-Type', a.mime || a.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.nombre || 'soporte')}"`);
  a.stream.pipe(res);
}));

// ---------- Legalizaciones ----------
router.delete('/legalizaciones/:uuid', auth, conUuid(), asyncHandler(async (req, res) => {
  await cajaMenorService.anularLegalizacion(req.params.uuid, req.user);
  ApiResponse.send(res, { message: 'Legalización quitada; sus gastos quedan sin legalizar' });
}));
router.post('/legalizaciones/:uuid/reembolsar', auth, admin, conUuid(Joi.object({ destino: Joi.string().valid('BANCO', 'EFECTIVO') })), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Legalización reembolsada', data: await cajaMenorService.reembolsar(req.params.uuid, req.user, req.body.destino) });
}));

// ---------- Efectivo y cuenta bancaria ----------
router.delete('/movimientos/:uuid', auth, conUuid(), asyncHandler(async (req, res) => {
  await cajaMenorService.eliminarMovimiento(req.params.uuid, req.user);
  ApiResponse.send(res, { message: 'Movimiento quitado' });
}));
router.get('/movimientos/:uuid/soporte', auth, conUuid(), asyncHandler(async (req, res) => {
  const { stream, nombre: nom, mime } = await cajaMenorService.descargarSoporteMovimiento(req.params.uuid, req.user);
  res.setHeader('Content-Type', mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nom || 'comprobante')}"`);
  stream.pipe(res);
}));
// PDF de la legalización con los soportes de cada factura anexos (una página por soporte).
async function pdfLegalizacion(uuid, user) {
  const d = await cajaMenorService.datosPdfLegalizacion(uuid, user);
  return { d, pdf: await anexarSoportesLegalizacion(generarLegalizacionCajaMenorPdf(d).output('arraybuffer'), d.soportes) };
}

// Envía el PDF por correo a los destinatarios de la caja, con copia al responsable y a los usuarios autorizados.
router.post('/legalizaciones/:uuid/correo', auth, conUuid(), asyncHandler(async (req, res) => {
  const { pdf } = await pdfLegalizacion(req.params.uuid, req.user);
  const r = await cajaMenorService.enviarLegalizacionCorreo(req.params.uuid, req.user, pdf);
  ApiResponse.send(res, { message: `Correo enviado a ${r.para.join(', ')}${r.cc.length ? ` (copia: ${r.cc.join(', ')})` : ''}`, data: r });
}));

router.get('/legalizaciones/:uuid/pdf', auth, conUuid(), asyncHandler(async (req, res) => {
  const { d, pdf } = await pdfLegalizacion(req.params.uuid, req.user);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="Legalizacion-${d.legalizacion.numero}.pdf"`);
  res.send(pdf);
}));

// ---------- Cajas (operación) ----------
router.get('/', auth, asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Mis cajas menores', data: await cajaMenorService.misCajas(req.user) });
}));
router.get('/:uuid', auth, conUuid(), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Caja menor', data: await cajaMenorService.detalle(req.params.uuid, req.user) });
}));
router.get('/:uuid/gastos', auth, conUuid(Joi.object({}), filtros), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Gastos de caja menor', data: await cajaMenorService.listarGastos(req.params.uuid, req.query, req.user) });
}));
router.post('/:uuid/gastos', auth, uploadSoportesCajaMenor, asyncHandler(async (req, res) => {
  const { error, value } = Joi.object({ ...gasto, fecha: gasto.fecha.required() }).or('conceptos', 'concepto').validate(req.body, { stripUnknown: true });
  if (error) throw ApiError.badRequest(error.details[0].message);
  ApiResponse.send(res, { statusCode: 201, message: 'Gasto registrado', data: await cajaMenorService.crearGasto(req.params.uuid, value, req.files, req.user) });
}));
router.get('/:uuid/movimientos', auth, conUuid(), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Movimientos de la caja', data: await cajaMenorService.historial(req.params.uuid, req.user) });
}));
router.post('/:uuid/movimientos', auth, uploadSoportesCajaMenor, asyncHandler(async (req, res) => {
  const { error, value } = Joi.object({ tipo: Joi.string().valid('RETIRO', 'CONSIGNACION').required(), valor: Joi.number().positive().precision(2).required(), fecha: fechaYmd.required(), observacion: Joi.string().trim().max(255).allow('', null) }).validate(req.body, { stripUnknown: true });
  if (error) throw ApiError.badRequest(error.details[0].message);
  ApiResponse.send(res, { statusCode: 201, message: value.tipo === 'RETIRO' ? 'Retiro registrado' : 'Consignación registrada', data: await cajaMenorService.crearMovimiento(req.params.uuid, value, req.files, req.user) });
}));
router.get('/:uuid/legalizaciones', auth, conUuid(), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Legalizaciones', data: await cajaMenorService.listarLegalizaciones(req.params.uuid, req.user) });
}));
router.post('/:uuid/legalizaciones', auth, conUuid(Joi.object({ gastoUuids: Joi.array().items(uuid), observacion: Joi.string().max(255).allow('', null), fecha: fechaYmd })), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { statusCode: 201, message: 'Legalización creada', data: await cajaMenorService.crearLegalizacion(req.params.uuid, req.body, req.user) });
}));
router.get('/:uuid/reporte/pdf', auth, conUuid(Joi.object({}), filtros), asyncHandler(async (req, res) => {
  const d = await cajaMenorService.datosReporte(req.params.uuid, req.query, req.user);
  enviarPdf(res, generarReporteCajaMenorPdf(d), `Caja-menor-${d.caja.nombre.replace(/[^\w-]+/g, '_')}.pdf`);
}));

export default router;

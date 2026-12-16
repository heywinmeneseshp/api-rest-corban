import { Router } from 'express';
import Joi from 'joi';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { uploadArchivosCertificacion } from '../../middlewares/upload.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { certificacionService as s, TIPOS_AUDITORIA, ESTADOS_AUDITORIA, NIVELES, RESPUESTAS } from '../../services/agricola/certificacion.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

// Certificaciones y auditorías (/certificaciones).
const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv1'] });
const fecha = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const texto = (max) => Joi.string().trim().max(max).allow('', null);
const ver = permission(PERMISSIONS.CERTIFICACION_VER);
const crear = permission(PERMISSIONS.CERTIFICACION_CREAR);
const editar = permission(PERMISSIONS.CERTIFICACION_EDITAR);
const eliminar = permission(PERMISSIONS.CERTIFICACION_ELIMINAR);
const v = ({ params = {}, query = {}, body = {} } = {}) => validate(Joi.object({ params: Joi.object(params), query: Joi.object(query), body: Joi.object(body) }));
const conUuid = (extra = {}) => v({ params: { uuid: uuid.required() }, ...extra });
const ok = (res, message, data, statusCode = 200) => ApiResponse.send(res, { statusCode, message, data });

const norma = { nombre: Joi.string().trim().max(120), entidad: texto(150), descripcion: texto(500), diasAlerta: Joi.number().integer().min(0).max(730), estado: Joi.boolean() };
const item = { codigo: texto(30), requisito: Joi.string().trim().max(500), nivel: Joi.string().valid(...NIVELES), orden: Joi.number().integer(), estado: Joi.boolean() };
const certificado = { normaUuid: uuid, fincaUuid: uuid, numero: texto(80), enteCertificador: texto(150), fechaEmision: fecha.allow('', null), fechaVencimiento: fecha, alcance: texto(500), observacion: texto(500) };
const auditoria = { normaUuid: uuid, fincaUuid: uuid, tipo: Joi.string().valid(...TIPOS_AUDITORIA), fechaProgramada: fecha, fechaRealizada: fecha.allow('', null), auditor: texto(150), estado: Joi.string().valid(...ESTADOS_AUDITORIA), resultado: texto(500) };
const hallazgo = { itemUuid: uuid.allow(null, ''), tipo: Joi.string().valid(...NIVELES), descripcion: Joi.string().trim().max(1000), accion: texto(1000), responsableUuid: uuid.allow(null, ''), fechaLimite: fecha.allow('', null) };
const filtros = { normaUuid: uuid, fincaUuid: uuid };

router.get('/resumen', auth, ver, asyncHandler(async (req, res) => ok(res, 'Resumen', await s.resumen(req.user))));

// Normas y checklist
router.get('/normas', auth, ver, v({ query: { todas: Joi.boolean() } }), asyncHandler(async (req, res) => ok(res, 'Normas', await s.listarNormas({ todas: req.query.todas === true || req.query.todas === 'true' }))));
router.post('/normas', auth, crear, v({ body: { ...norma, nombre: norma.nombre.required() } }), asyncHandler(async (req, res) => ok(res, 'Norma creada', await s.crearNorma(req.body, req.user.id), 201)));
router.put('/normas/:uuid', auth, editar, conUuid({ body: norma }), asyncHandler(async (req, res) => ok(res, 'Norma actualizada', await s.editarNorma(req.params.uuid, req.body, req.user.id))));
router.delete('/normas/:uuid', auth, eliminar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Norma eliminada', await s.eliminarNorma(req.params.uuid, req.user.id))));
router.get('/normas/:uuid/items', auth, ver, conUuid({ query: { todas: Joi.boolean() } }), asyncHandler(async (req, res) => ok(res, 'Requisitos', await s.listarItems(req.params.uuid, { todas: req.query.todas === true || req.query.todas === 'true' }))));
router.post('/normas/:uuid/items', auth, editar, conUuid({ body: { items: Joi.array().items(Joi.object({ ...item, requisito: item.requisito.required() })).min(1).max(500).required() } }), asyncHandler(async (req, res) => ok(res, 'Requisitos agregados', await s.crearItems(req.params.uuid, req.body.items, req.user.id), 201)));
router.put('/items/:uuid', auth, editar, conUuid({ body: item }), asyncHandler(async (req, res) => ok(res, 'Requisito actualizado', await s.editarItem(req.params.uuid, req.body, req.user.id))));
router.delete('/items/:uuid', auth, editar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Requisito eliminado', await s.eliminarItem(req.params.uuid, req.user.id))));

// Certificados
router.get('/certificados', auth, ver, v({ query: { ...filtros, estado: Joi.string().valid('VIGENTE', 'POR_VENCER', 'VENCIDO') } }), asyncHandler(async (req, res) => ok(res, 'Certificados', await s.listarCertificados(req.query, req.user))));
router.post('/certificados', auth, crear, v({ body: { ...certificado, normaUuid: uuid.required(), fincaUuid: uuid.required(), fechaVencimiento: fecha.required() } }), asyncHandler(async (req, res) => ok(res, 'Certificado creado', await s.crearCertificado(req.body, req.user), 201)));
router.put('/certificados/:uuid', auth, editar, conUuid({ body: certificado }), asyncHandler(async (req, res) => ok(res, 'Certificado actualizado', await s.editarCertificado(req.params.uuid, req.body, req.user))));
router.delete('/certificados/:uuid', auth, eliminar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Certificado eliminado', await s.eliminarCertificado(req.params.uuid, req.user))));

// Auditorías
router.get('/auditorias', auth, ver, v({ query: { ...filtros, estado: Joi.string().valid(...ESTADOS_AUDITORIA), tipo: Joi.string().valid(...TIPOS_AUDITORIA), desde: fecha, hasta: fecha } }), asyncHandler(async (req, res) => ok(res, 'Auditorías', await s.listarAuditorias(req.query, req.user))));
router.get('/auditorias/:uuid', auth, ver, conUuid(), asyncHandler(async (req, res) => ok(res, 'Auditoría', await s.detalleAuditoria(req.params.uuid, req.user))));
router.post('/auditorias', auth, crear, v({ body: { ...auditoria, normaUuid: uuid.required(), fincaUuid: uuid.required(), fechaProgramada: fecha.required() } }), asyncHandler(async (req, res) => ok(res, 'Auditoría programada', await s.crearAuditoria(req.body, req.user), 201)));
router.put('/auditorias/:uuid', auth, editar, conUuid({ body: auditoria }), asyncHandler(async (req, res) => ok(res, 'Auditoría actualizada', await s.editarAuditoria(req.params.uuid, req.body, req.user))));
router.delete('/auditorias/:uuid', auth, eliminar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Auditoría eliminada', await s.eliminarAuditoria(req.params.uuid, req.user))));
router.put('/auditorias/:uuid/respuestas', auth, editar, conUuid({ body: { respuestas: Joi.array().items(Joi.object({ itemUuid: uuid.required(), respuesta: Joi.string().valid(...RESPUESTAS).allow(null, ''), observacion: texto(500) })).required() } }), asyncHandler(async (req, res) => ok(res, 'Checklist guardado', await s.guardarRespuestas(req.params.uuid, req.body.respuestas, req.user))));
router.post('/auditorias/:uuid/hallazgos', auth, crear, conUuid({ body: { ...hallazgo, descripcion: hallazgo.descripcion.required() } }), asyncHandler(async (req, res) => ok(res, 'Hallazgo registrado', await s.crearHallazgo(req.params.uuid, req.body, req.user), 201)));

// Hallazgos
router.get('/hallazgos', auth, ver, v({ query: { ...filtros, estado: Joi.string().valid('ABIERTO', 'CERRADO'), tipo: Joi.string().valid(...NIVELES), vencidos: Joi.string().valid('true', 'false') } }), asyncHandler(async (req, res) => ok(res, 'Hallazgos', await s.listarHallazgos(req.query, req.user))));
router.put('/hallazgos/:uuid', auth, editar, conUuid({ body: hallazgo }), asyncHandler(async (req, res) => ok(res, 'Hallazgo actualizado', await s.editarHallazgo(req.params.uuid, req.body, req.user))));
router.post('/hallazgos/:uuid/cerrar', auth, editar, conUuid({ body: { cierreObservacion: texto(1000) } }), asyncHandler(async (req, res) => ok(res, 'Hallazgo cerrado', await s.cerrarHallazgo(req.params.uuid, req.body, req.user))));
router.post('/hallazgos/:uuid/reabrir', auth, editar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Hallazgo reabierto', await s.reabrirHallazgo(req.params.uuid, req.user))));
router.delete('/hallazgos/:uuid', auth, eliminar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Hallazgo eliminado', await s.eliminarHallazgo(req.params.uuid, req.user))));

// Archivos (certificado, auditoria, hallazgo)
router.post('/:entidad(certificado|auditoria|hallazgo)/:uuid/archivos', auth, editar, uploadArchivosCertificacion, asyncHandler(async (req, res) => ok(res, 'Archivos agregados', await s.subirArchivos(req.params.entidad, req.params.uuid, req.files, req.user))));
router.get('/archivos/:uuid', auth, ver, conUuid(), asyncHandler(async (req, res) => {
  const a = await s.descargarArchivo(req.params.uuid, req.user);
  res.setHeader('Content-Type', a.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.nombre || 'archivo')}"`);
  a.stream.pipe(res);
}));
router.delete('/archivos/:uuid', auth, editar, conUuid(), asyncHandler(async (req, res) => ok(res, 'Archivo eliminado', await s.eliminarArchivo(req.params.uuid, req.user))));

export default router;

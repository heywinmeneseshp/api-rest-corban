import { aspersionProgramacionService } from '../../services/agricola/aspersionProgramacion.service.js';
import { configuracionService } from '../../services/sistema/configuracion.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { HTTP_STATUS } from '../../constants/httpStatus.constants.js';

export const aspersionProgramacionController = {
  list: asyncHandler(async (req, res) => {
    const { items, meta } = await aspersionProgramacionService.list(req.query, req.user);
    ApiResponse.send(res, { message: 'Programaciones de aspersión obtenidas correctamente', data: { items, meta } });
  }),

  getByUuid: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.getDetalle(req.params.uuid, req.user);
    ApiResponse.send(res, { message: 'Programación de aspersión obtenida correctamente', data: aspersion });
  }),

  listUsuariosFinca: asyncHandler(async (req, res) => {
    const usuarios = await aspersionProgramacionService.listUsuariosFinca(req.params.fincaUuid);
    ApiResponse.send(res, { message: 'Usuarios de la finca obtenidos correctamente', data: usuarios });
  }),

  listMezclasReferencia: asyncHandler(async (req, res) => {
    const mezclas = await aspersionProgramacionService.listMezclasReferencia();
    ApiResponse.send(res, { message: 'Mezclas obtenidas correctamente', data: mezclas });
  }),

  create: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.create(req.body, req.user?.id, req.user);
    ApiResponse.send(res, { statusCode: HTTP_STATUS.CREATED, message: 'Aspersión programada correctamente', data: aspersion });
  }),

  bulkCrear: asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Debes adjuntar un archivo (.csv o .xlsx)');
    const dryRun = req.body?.dryRun === 'true';
    const resultado = await aspersionProgramacionService.bulkCrear(req.file, req.user?.id, req.user, { dryRun });
    ApiResponse.send(res, { message: 'Cargue masivo de aspersiones procesado', data: resultado });
  }),

  update: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.update(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Programación de aspersión actualizada correctamente', data: aspersion });
  }),

  actualizarComponente: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.actualizarComponente(
      req.params.uuid,
      req.params.componenteUuid,
      req.body.cantidad,
      req.user?.id,
      req.user,
    );
    ApiResponse.send(res, { message: 'Cantidad del insumo actualizada correctamente', data: aspersion });
  }),

  remove: asyncHandler(async (req, res) => {
    await aspersionProgramacionService.delete(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Programación de aspersión eliminada correctamente' });
  }),

  revertirEjecucion: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.revertirEjecucion(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Ejecución revertida: los insumos volvieron al inventario', data });
  }),

  reprogramar: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.reprogramar(
      req.params.uuid,
      { ...req.body, pdf: req.files?.pdf?.[0] ?? null, pdfPista: req.files?.pdfPista?.[0] ?? null },
      req.user?.id,
      req.user,
    );
    ApiResponse.send(res, { message: 'Aspersión reprogramada correctamente', data });
  }),

  revisar: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.revisar(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Aspersión marcada como revisada', data: aspersion });
  }),

  marcarEnviada: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.marcarEnviada(req.params.uuid, req.user);
    ApiResponse.send(res, { message: 'Aspersión marcada como enviada sin correo', data: aspersion });
  }),

  marcarEjecutada: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.marcarEjecutada(req.params.uuid, req.body || {}, req.user);
    ApiResponse.send(res, { message: 'Aspersión marcada como ejecutada', data: aspersion });
  }),

  quitarRevision: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.revisar(req.params.uuid, req.user?.id, req.user, { quitar: true });
    ApiResponse.send(res, { message: 'Revisión quitada', data: aspersion });
  }),

  cancelar: asyncHandler(async (req, res) => {
    const aspersion = await aspersionProgramacionService.cancelar(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Aspersión cancelada correctamente', data: aspersion });
  }),

  ejecutar: asyncHandler(async (req, res) => {
    const resultado = await aspersionProgramacionService.ejecutar(req.params.uuid, req.user?.id, {
      forzarSaldoNegativo: req.body?.forzarSaldoNegativo === true,
      comprobante: req.body?.comprobante,
      insumosAdicionales: req.body?.insumosAdicionales,
    }, req.user);
    if (resultado.requiereConfirmacion) {
      return ApiResponse.send(res, {
        message: 'Stock insuficiente en uno o más insumos — confirma para continuar',
        data: { requiereConfirmacion: true, advertencias: resultado.advertencias },
      });
    }
    ApiResponse.send(res, {
      message: 'Aspersión ejecutada correctamente (salida de inventario generada)',
      data: { requiereConfirmacion: false, advertencias: [], aspersion: resultado.aspersion, comprobante: resultado.comprobante, parteRestante: resultado.parteRestante || null },
    });
  }),

  // Dron: preparar y sellar la mezcla (sale de inventario), verificar el sello, resolver novedades.
  preparar: asyncHandler(async (req, res) => {
    const r = await aspersionProgramacionService.preparar(req.params.uuid, req.body, req.files, req.user?.id, req.user);
    if (r.requiereConfirmacion) {
      return ApiResponse.send(res, { message: 'Stock insuficiente en uno o más insumos — confirma para continuar', data: r });
    }
    ApiResponse.send(res, { message: 'Mezcla preparada y sellada (salida de inventario generada)', data: r });
  }),

  resellar: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.resellar(req.params.uuid, req.body, req.files, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Mezcla sellada de nuevo: verifica el sello nuevo antes de ejecutar', data });
  }),

  revertirPreparacion: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.revertirPreparacion(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Preparación revertida: la mezcla volvió al inventario', data });
  }),

  verificarSello: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.verificarSello(req.params.uuid, req.body, req.files, req.user?.id, req.user);
    ApiResponse.send(res, { message: req.body.resultado === 'NOVEDAD' ? 'Novedad registrada: la aspersión quedó bloqueada' : 'Sello verificado', data });
  }),

  resolverNovedad: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.resolverNovedad(req.params.uuid, req.body, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Novedad resuelta', data });
  }),

  trazabilidadSellos: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await aspersionProgramacionService.trazabilidadSellos(req.query, req.user) });
  }),

  fotoSello: asyncHandler(async (req, res) => {
    const { stream, mimeType, nombre } = await aspersionProgramacionService.fotoSello(req.params.fotoUuid, Number(req.query.i) || 0);
    res.setHeader('Content-Type', mimeType || 'image/jpeg');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre || 'sello')}"`);
    stream.pipe(res);
  }),

  // Ciclo = una aplicación hecha en varias partes (días). Ver aspersionProgramacion.service.js.
  historial: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await aspersionProgramacionService.historial(req.params.uuid, req.user) });
  }),

  getCiclo: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await aspersionProgramacionService.getCiclo(req.params.uuid, req.user) });
  }),

  candidatasCiclo: asyncHandler(async (req, res) => {
    ApiResponse.send(res, { data: await aspersionProgramacionService.candidatasCiclo(req.params.uuid, req.user) });
  }),

  unirCiclo: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.unirCiclo(req.params.uuid, req.body.aspersionUuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Aspersiones unidas en el mismo ciclo', data });
  }),

  separarCiclo: asyncHandler(async (req, res) => {
    const data = await aspersionProgramacionService.separarCiclo(req.params.uuid, req.user?.id, req.user);
    ApiResponse.send(res, { message: 'Aspersión separada de su ciclo', data });
  }),

  enviarCorreo: asyncHandler(async (req, res) => {
    const pdf = req.files?.pdf?.[0];
    const pdfPista = req.files?.pdfPista?.[0];
    if (!pdf) throw ApiError.badRequest('Falta el archivo PDF del aviso');
    const destinatarios = String(req.body.destinatarios || '')
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
    const aspersion = await aspersionProgramacionService.enviarCorreo(
      req.params.uuid,
      {
        destinatarios,
        pdfBuffer: pdf.buffer,
        pdfNombre: pdf.originalname,
        pdfPistaBuffer: pdfPista?.buffer ?? null,
        pdfPistaNombre: pdfPista?.originalname ?? null,
      },
      req.user,
    );
    ApiResponse.send(res, { message: 'Aviso enviado por correo correctamente', data: aspersion });
  }),

  // Sugerencia de destinatarios para PRELLENAR el modal de "Enviar aviso por
  // correo" — resuelve la config de Configuración → Destinatarios (roles
  // filtrados por la finca de esta programación + usuarios puntuales +
  // correos sueltos) a una lista real de emails, para que el operador no
  // tenga que escribirlos a mano cada vez (puede seguir editándolos antes
  // de enviar). No requiere ser Administrador — cualquiera con permiso para
  // enviar el correo puede ver a quién le llegaría.
  getDestinatariosSugeridos: asyncHandler(async (req, res) => {
    // Con `user`: mismo alcance por almacén que el resto del módulo (no
    // exponer los destinatarios de una finca de otro almacén).
    const aspersion = await aspersionProgramacionService.getByUuid(req.params.uuid, req.user);
    const destinatarios = await aspersionProgramacionService.resolverDestinatariosConfigurados(aspersion.fincaId);
    ApiResponse.send(res, { message: 'Destinatarios sugeridos obtenidos correctamente', data: { destinatarios } });
  }),

  getDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.getAspersionDestinatarios();
    ApiResponse.send(res, { message: 'Configuración de destinatarios obtenida correctamente', data });
  }),

  updateDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.setAspersionDestinatarios(req.body, req.user?.id);
    ApiResponse.send(res, { message: 'Configuración de destinatarios actualizada correctamente', data });
  }),

  getResumenSemanalDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.getAspersionResumenSemanalDestinatarios();
    ApiResponse.send(res, { message: 'Configuración del resumen semanal obtenida correctamente', data });
  }),

  updateResumenSemanalDestinatarios: asyncHandler(async (req, res) => {
    const data = await configuracionService.setAspersionResumenSemanalDestinatarios(req.body, req.user?.id);
    ApiResponse.send(res, { message: 'Configuración del resumen semanal actualizada correctamente', data });
  }),

  // "Enviar semana" del Calendario: manda el resumen (Excel armado en el
  // navegador) a los destinatarios configurados del resumen semanal.
  enviarResumenSemanal: asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Falta el archivo Excel del resumen');
    if (!req.body.semanaUuid) throw ApiError.badRequest('Indica la semana');
    const resultado = await aspersionProgramacionService.enviarResumenSemanal(req.body.semanaUuid, {
      excelBuffer: req.file.buffer,
      excelNombre: req.file.originalname,
    });
    ApiResponse.send(res, { message: 'Resumen semanal enviado por correo correctamente', data: resultado });
  }),
};

export default aspersionProgramacionController;

import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { CajaMenor, CajaMenorUsuario, CajaMenorGastoRetencion, CajaMenorGasto, CajaMenorGastoConcepto, CajaMenorLegalizacion, CajaMenorSoporte, CajaMenorMovimiento, Finca, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { cajaMenorCatalogoService } from './cajaMenorCatalogo.service.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { mailService } from '../sistema/mail.service.js';
import { cargarSoportesCajaMenor, descargarArchivoDeDrive, eliminarFotoDeDrive } from '../googleDrive/cargueFotosLabor.js';

// Archivos de los soportes de cada gasto (descargados de Drive) para anexarlos al PDF de la legalización.
async function leerStream(stream) {
  const partes = [];
  for await (const p of stream) partes.push(p);
  return Buffer.concat(partes);
}
async function soportesParaPdf(gastos) {
  const salida = [];
  for (const g of gastos) {
    const archivos = [];
    for (const s of g.soportes || []) {
      try {
        const { stream, mimeType } = await descargarArchivoDeDrive(s.idDrive);
        archivos.push({ nombre: s.nombreOriginal, mime: s.mime || mimeType, urlDrive: s.urlDrive, buffer: await leerStream(stream) });
      } catch (err) {
        archivos.push({ nombre: s.nombreOriginal, mime: s.mime, urlDrive: s.urlDrive, error: err.message });
      }
    }
    salida.push({ ...gastoDto(g), archivos });
  }
  return salida;
}

// Firma guardada del usuario (Drive) como data URL para el PDF; sin firma o si falla Drive, null (queda la línea vacía).
async function firmaDataUrl(userId) {
  if (!userId) return null;
  try {
    const u = await User.findByPk(userId, { attributes: ['id', 'firmaDriveId'] });
    if (!u?.firmaDriveId) return null;
    const { stream, mimeType } = await descargarArchivoDeDrive(u.firmaDriveId);
    const partes = [];
    for await (const p of stream) partes.push(p);
    return `data:${mimeType || 'image/png'};base64,${Buffer.concat(partes).toString('base64')}`;
  } catch {
    return null;
  }
}

// Caja menor: fondo fijo en efectivo asignado a un usuario responsable.
// - Quien tiene `caja_menor.administrar` crea las cajas (Maestros), ve todas y marca las legalizaciones como reembolsadas.
// - El responsable solo ve sus cajas: registra gastos con soportes y los agrupa en legalizaciones para pedir el reembolso.
// Saldo = fondo − gastos aún no reembolsados (sueltos o en una legalización PENDIENTE). Al reembolsar, el fondo se repone.

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const nombre = (u) => (u ? [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario || u.email : null);
const esGestor = (user) => (user?.permissions || []).includes(PERMISSIONS.CAJA_MENOR_ADMINISTRAR);
const USUARIO_ATTRS = ['id', 'uuid', 'nombre', 'apellido', 'usuario', 'email'];

// Puede manejar la caja: quien la administra, su responsable o un usuario autorizado de la caja.
async function puedeOperar(caja, user) {
  if (!caja) return false;
  if (esGestor(user) || caja.responsableId === user.id) return true;
  return (await CajaMenorUsuario.count({ where: { cajaId: caja.id, userId: user.id } })) > 0;
}

/** Ids de las cajas que el usuario maneja como autorizado (no como responsable). */
async function cajasAutorizadas(userId) {
  return (await CajaMenorUsuario.findAll({ where: { userId }, attributes: ['cajaId'] })).map((x) => x.cajaId);
}

async function guardarUsuarios(caja, usuarioUuids) {
  if (usuarioUuids === undefined) return;
  const users = usuarioUuids.length ? await User.findAll({ where: { uuid: { [Op.in]: usuarioUuids } }, attributes: ['id'] }) : [];
  if (users.length !== new Set(usuarioUuids).size) throw ApiError.badRequest('Alguno de los usuarios no existe');
  const ids = users.map((u) => u.id).filter((id) => id !== caja.responsableId);
  await sequelize.transaction(async (transaction) => {
    await CajaMenorUsuario.destroy({ where: { cajaId: caja.id }, transaction });
    if (ids.length) await CajaMenorUsuario.bulkCreate(ids.map((userId) => ({ cajaId: caja.id, userId })), { transaction });
  });
}

async function cajaAccesible(uuid, user, { soloActiva = false } = {}) {
  const caja = await CajaMenor.findOne({
    where: { uuid },
    include: [
      { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
      { model: User, as: 'usuarios', attributes: USUARIO_ATTRS, through: { attributes: [] } },
      { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre', 'codigo'] },
    ],
  });
  if (!(await puedeOperar(caja, user))) throw ApiError.notFound('Caja menor no encontrada');
  if (soloActiva && !caja.estado) throw ApiError.badRequest('La caja menor está inactiva');
  return caja;
}

// Gastos que todavía descuentan del fondo (sin legalización o con una pendiente).
const condicionNoReembolsado = {
  [Op.or]: [{ legalizacionId: null }, { '$legalizacion.estado$': 'PENDIENTE' }],
};

async function resumenes(cajaIds) {
  if (!cajaIds.length) return new Map();
  const filas = await CajaMenorGasto.findAll({
    where: { cajaId: { [Op.in]: cajaIds }, ...condicionNoReembolsado },
    include: [{ model: CajaMenorLegalizacion, as: 'legalizacion', attributes: [], required: false }],
    attributes: [
      'cajaId',
      [sequelize.fn('SUM', sequelize.col('CajaMenorGasto.valor')), 'gastado'],
      [sequelize.fn('SUM', sequelize.literal('CASE WHEN `CajaMenorGasto`.`legalizacion_id` IS NULL THEN `CajaMenorGasto`.`valor` ELSE 0 END')), 'sinLegalizar'],
    ],
    group: ['CajaMenorGasto.caja_id'],
    raw: true,
  });
  return new Map(filas.map((f) => [f.cajaId, { gastado: r2(f.gastado), sinLegalizar: r2(f.sinLegalizar) }]));
}

// Dos bolsillos: efectivo y cuenta bancaria. Desde `bolsillosDesde` (con su saldo inicial de cada uno):
//   efectivo = inicial − gastos en efectivo + reembolsos recibidos en efectivo + retiros − consignaciones
//   banco    = inicial − gastos desde la cuenta + reembolsos consignados − retiros + consignaciones
// La suma de los dos es el saldo de la caja (fondo − gastos sin reembolsar).
async function bolsillos(cajas) {
  const out = new Map();
  if (!cajas.length) return out;
  const ids = cajas.map((c) => c.id);
  const desde = new Map(cajas.map((c) => [c.id, c.bolsillosDesde || new Date(0)]));
  const [gastos, legs, movs] = await Promise.all([
    CajaMenorGasto.findAll({ where: { cajaId: { [Op.in]: ids } }, attributes: ['cajaId', 'valor', 'medioPago', 'createdAt'], raw: true }),
    CajaMenorLegalizacion.findAll({ where: { cajaId: { [Op.in]: ids }, estado: 'REEMBOLSADA' }, attributes: ['cajaId', 'total', 'reembolsoDestino', 'reembolsadoEn'], raw: true }),
    CajaMenorMovimiento.findAll({ where: { cajaId: { [Op.in]: ids } }, attributes: ['cajaId', 'tipo', 'valor', 'createdAt'], raw: true }),
  ]);
  for (const c of cajas) out.set(c.id, { efectivo: Number(c.saldoInicialEfectivo || 0), banco: Number(c.saldoInicialBanco || 0) });
  const despues = (cajaId, fecha) => fecha && new Date(fecha) > new Date(desde.get(cajaId));
  for (const g of gastos) if (despues(g.cajaId, g.createdAt)) out.get(g.cajaId)[g.medioPago === 'BANCO' ? 'banco' : 'efectivo'] -= Number(g.valor);
  for (const l of legs) if (despues(l.cajaId, l.reembolsadoEn)) out.get(l.cajaId)[l.reembolsoDestino === 'BANCO' ? 'banco' : 'efectivo'] += Number(l.total);
  for (const m of movs) {
    const b = out.get(m.cajaId);
    const v = Number(m.valor) * (m.tipo === 'RETIRO' ? 1 : -1);
    b.efectivo += v;
    b.banco -= v;
  }
  for (const b of out.values()) {
    b.efectivo = r2(b.efectivo);
    b.banco = r2(b.banco);
  }
  return out;
}
const MEDIOS = { EFECTIVO: 'efectivo', BANCO: 'cuenta bancaria' };
const fmtPesos = (n) => `$${Number(n || 0).toLocaleString('es-CO')}`;

// Correos guardados como texto separado por comas / punto y coma / saltos de línea.
const listaCorreos = (t) => [...new Set(String(t || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];

const cajaDto = (c, res, bol) => {
  const { gastado = 0, sinLegalizar = 0 } = res || {};
  return {
    uuid: c.uuid,
    nombre: c.nombre,
    montoFondo: r2(c.montoFondo),
    estado: c.estado,
    responsable: c.responsable ? { uuid: c.responsable.uuid, nombre: nombre(c.responsable) } : null,
    usuarios: (c.usuarios || []).map((u) => ({ uuid: u.uuid, nombre: nombre(u) })),
    finca: c.finca ? { uuid: c.finca.uuid, nombre: c.finca.nombre } : null,
    correosDestino: listaCorreos(c.correosDestino),
    consecutivoInicial: c.consecutivoInicial ?? 1,
    gastado,
    sinLegalizar,
    porReembolsar: r2(gastado - sinLegalizar),
    saldo: r2(Number(c.montoFondo) - gastado),
    efectivo: bol ? bol.efectivo : null,
    banco: bol ? bol.banco : null,
  };
};

const soporteDto = (s) => ({ uuid: s.uuid, nombre: s.nombreOriginal, mime: s.mime, urlDrive: s.urlDrive });
const gastoDto = (g) => ({
  uuid: g.uuid,
  fecha: g.fecha,
  concepto: g.concepto,
  proveedor: g.proveedor,
  nit: g.nit,
  numeroFactura: g.numeroFactura,
  tipoDocumento: g.tipoDocumento || 'FACTURA',
  valorBruto: r2(g.valorBruto ?? g.valor),
  totalRetenciones: r2(g.totalRetenciones),
  valor: r2(g.valor),
  medioPago: g.medioPago || 'EFECTIVO',
  retenciones: [...(g.retenciones || [])]
    .sort((a, b) => a.orden - b.orden)
    .map((x) => ({ tipo: x.tipo, descripcion: x.descripcion, porcentaje: x.porcentaje === null ? null : Number(x.porcentaje), valor: r2(x.valor) })),
  observacion: g.observacion,
  conceptos: [...(g.conceptos || [])].sort((a, b) => a.orden - b.orden).map((c) => ({ concepto: c.concepto, cantidad: Number(c.cantidad), valorUnitario: r2(c.valorUnitario ?? c.valor), valor: r2(c.valor) })),
  legalizacion: g.legalizacion ? { uuid: g.legalizacion.uuid, numero: g.legalizacion.numero, estado: g.legalizacion.estado } : null,
  soportes: (g.soportes || []).map(soporteDto),
  registradoPor: nombre(g.creador),
  createdAt: g.createdAt,
});
const legalizacionDto = (l) => ({
  uuid: l.uuid,
  numero: l.numero,
  fecha: l.fecha,
  total: r2(l.total),
  estado: l.estado,
  observacion: l.observacion,
  cantidadGastos: l.gastos?.length ?? undefined,
  creadoPor: nombre(l.creador),
  reembolsadoPor: nombre(l.reembolsadoPor),
  responsable: nombre(l.responsable),
  reembolsadoEn: l.reembolsadoEn,
  reembolsoDestino: l.reembolsoDestino || null,
  correoEnviadoEn: l.correoEnviadoEn || null,
  createdAt: l.createdAt,
});

const INCLUDE_GASTO = [
  { model: CajaMenorLegalizacion, as: 'legalizacion', attributes: ['id', 'uuid', 'numero', 'estado'], required: false },
  { model: CajaMenorSoporte, as: 'soportes', required: false },
  { model: CajaMenorGastoConcepto, as: 'conceptos', required: false },
  { model: CajaMenorGastoRetencion, as: 'retenciones', required: false },
  { model: User, as: 'creador', attributes: USUARIO_ATTRS, required: false },
];

async function gastoAccesible(uuid, user, { editable = false } = {}) {
  const gasto = await CajaMenorGasto.findOne({ where: { uuid }, include: INCLUDE_GASTO });
  if (!gasto) throw ApiError.notFound('Gasto no encontrado');
  const caja = await CajaMenor.findByPk(gasto.cajaId);
  if (!(await puedeOperar(caja, user))) throw ApiError.notFound('Gasto no encontrado');
  if (editable && gasto.legalizacionId) throw ApiError.badRequest(`El gasto ya está en la legalización N.° ${gasto.legalizacion?.numero}: quítala primero para cambiarlo`);
  return { gasto, caja };
}

function validarGasto(d) {
  if (!(Number(d.valor) > 0)) throw ApiError.badRequest('El valor del gasto debe ser mayor que 0');
  if (!d.concepto?.trim()) throw ApiError.badRequest('Escribe el concepto del gasto');
}

// Conceptos de la factura: `conceptos` [{ concepto, cantidad, valorUnitario }] (valor = cantidad × valor unitario; sin
// cantidad/valorUnitario se acepta `valor` como cantidad 1) (en multipart llega como texto JSON). Sin ellos, el gasto es
// un solo concepto con `concepto` y `valor`. Devuelve los renglones, el valor total y el resumen para `gasto.concepto`.
export const TIPOS_RETENCION = ['RETEFUENTE', 'RETEICA', 'RETEIVA', 'OTRA'];

// Retenciones [{ tipo, descripcion, porcentaje, valor }] sobre el valor bruto: si llega el porcentaje y no el valor, el valor
// es bruto × porcentaje. El total retenido no puede ser igual o mayor que el bruto.
function normalizarRetenciones(lista, bruto) {
  if (typeof lista === 'string') {
    try {
      lista = JSON.parse(lista);
    } catch {
      throw ApiError.badRequest('Las retenciones no son válidas');
    }
  }
  if (!Array.isArray(lista)) return [];
  if (lista.length > 10) throw ApiError.badRequest('Máximo 10 retenciones por gasto');
  const out = lista.map((x, i) => {
    const tipo = String(x?.tipo || '').toUpperCase();
    if (!TIPOS_RETENCION.includes(tipo)) throw ApiError.badRequest(`Tipo de retención no válido en el renglón ${i + 1}`);
    const porcentaje = x?.porcentaje === undefined || x?.porcentaje === null || x?.porcentaje === '' ? null : Number(x.porcentaje);
    if (porcentaje !== null && !(porcentaje > 0 && porcentaje < 100)) throw ApiError.badRequest('El porcentaje de retención debe estar entre 0 y 100');
    const valor = x?.valor !== undefined && x?.valor !== null && x?.valor !== '' ? r2(x.valor) : porcentaje !== null ? r2((bruto * porcentaje) / 100) : 0;
    if (!(valor > 0)) throw ApiError.badRequest('Escribe el porcentaje o el valor de cada retención');
    return { orden: i, tipo, descripcion: String(x?.descripcion || '').trim().slice(0, 100) || null, porcentaje, valor };
  });
  const total = r2(out.reduce((s, x) => s + x.valor, 0));
  if (total >= bruto) throw ApiError.badRequest('Las retenciones no pueden ser iguales o mayores que el valor del gasto');
  return out;
}

function normalizarConceptos(payload) {
  let lista = payload.conceptos;
  if (typeof lista === 'string') {
    try {
      lista = JSON.parse(lista);
    } catch {
      throw ApiError.badRequest('Los conceptos del gasto no son válidos');
    }
  }
  if (lista === undefined || lista === null) {
    if (payload.concepto === undefined && payload.valor === undefined) return null;
    lista = [{ concepto: payload.concepto, valor: payload.valor }];
  }
  if (!Array.isArray(lista) || lista.length === 0) throw ApiError.badRequest('Agrega al menos un concepto');
  if (lista.length > 50) throw ApiError.badRequest('Máximo 50 conceptos por gasto');
  const renglones = lista.map((c, i) => {
    const concepto = String(c?.concepto ?? '').trim().slice(0, 255);
    const cantidad = c?.cantidad === undefined || c?.cantidad === null || c?.cantidad === '' ? 1 : Math.round(Number(c.cantidad) * 1000) / 1000;
    const valorUnitario = r2(c?.valorUnitario ?? c?.valor);
    if (!concepto) throw ApiError.badRequest(`Escribe el concepto del renglón ${i + 1}`);
    if (!(cantidad > 0)) throw ApiError.badRequest(`La cantidad de «${concepto}» debe ser mayor que 0`);
    if (!(valorUnitario > 0)) throw ApiError.badRequest(`El valor unitario de «${concepto}» debe ser mayor que 0`);
    // Si llega el subtotal (`valor`) junto con la cantidad, manda el subtotal (el unitario se calculó dividiendo y puede
    // estar redondeado); si no, subtotal = cantidad × valor unitario.
    const valor = c?.valor !== undefined && c?.valor !== null && c?.valor !== '' && c?.valorUnitario !== undefined ? r2(c.valor) : r2(cantidad * valorUnitario);
    if (!(valor > 0)) throw ApiError.badRequest(`El subtotal de «${concepto}» debe ser mayor que 0`);
    return { orden: i, concepto, cantidad, valorUnitario, valor };
  });
  const valor = r2(renglones.reduce((s, c) => s + c.valor, 0));
  const resumen = renglones.map((c) => c.concepto).join('; ');
  return { renglones, valor, concepto: resumen.length > 255 ? `${resumen.slice(0, 252)}...` : resumen };
}

async function subirSoportes(caja, gasto, archivos, actorId) {
  if (!archivos?.length) return;
  let subidos;
  try {
    subidos = await cargarSoportesCajaMenor({ cajaNombre: caja.nombre, fecha: gasto.fecha }, archivos);
  } catch (err) {
    throw ApiError.badRequest(`No se pudieron subir los soportes a Google Drive: ${err.message}`);
  }
  await CajaMenorSoporte.bulkCreate(
    subidos.archivos.map((a) => ({ gastoId: gasto.id, idDrive: a.idDrive, urlDrive: a.urlDrive, nombreOriginal: a.nombreOriginal, mime: a.mime, createdBy: actorId })),
  );
}

export const cajaMenorService = {
  // ---------- Maestro ----------
  async listarMaestro() {
    const cajas = await CajaMenor.findAll({
      include: [
        { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
        { model: User, as: 'usuarios', attributes: USUARIO_ATTRS, through: { attributes: [] } },
        { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'] },
      ],
      order: [['nombre', 'ASC']],
    });
    const [res, bol] = await Promise.all([resumenes(cajas.map((c) => c.id)), bolsillos(cajas)]);
    return cajas.map((c) => cajaDto(c, res.get(c.id), bol.get(c.id)));
  },

  async crear(payload, actorId) {
    const responsable = await User.findOne({ where: { uuid: payload.responsableUuid } });
    if (!responsable) throw ApiError.badRequest('El usuario responsable no existe');
    const finca = payload.fincaUuid ? await Finca.findOne({ where: { uuid: payload.fincaUuid } }) : null;
    if (payload.fincaUuid && !finca) throw ApiError.badRequest('La finca no existe');
    const existe = await CajaMenor.findOne({ where: { nombre: payload.nombre.trim() } });
    if (existe) throw ApiError.conflict(`Ya existe una caja menor llamada "${payload.nombre.trim()}"`);
    const c = await CajaMenor.create({
      nombre: payload.nombre.trim(),
      responsableId: responsable.id,
      fincaId: finca?.id ?? null,
      montoFondo: payload.montoFondo,
      // El fondo se entrega en efectivo; si llega a la cuenta, se registra una consignación.
      bolsillosDesde: new Date(),
      saldoInicialEfectivo: payload.montoFondo,
      saldoInicialBanco: 0,
      estado: payload.estado ?? true,
      consecutivoInicial: payload.consecutivoInicial || 1,
      correosDestino: payload.correosDestino !== undefined ? listaCorreos(payload.correosDestino.join(',')).join(', ') || null : null,
      createdBy: actorId,
    });
    await guardarUsuarios(c, payload.usuarioUuids);
    return { uuid: c.uuid };
  },

  async editar(uuid, payload, actorId) {
    const caja = await CajaMenor.findOne({ where: { uuid } });
    if (!caja) throw ApiError.notFound('Caja menor no encontrada');
    const data = { updatedBy: actorId };
    if (payload.nombre !== undefined) {
      const existe = await CajaMenor.findOne({ where: { nombre: payload.nombre.trim(), id: { [Op.ne]: caja.id } } });
      if (existe) throw ApiError.conflict(`Ya existe una caja menor llamada "${payload.nombre.trim()}"`);
      data.nombre = payload.nombre.trim();
    }
    if (payload.responsableUuid !== undefined) {
      const responsable = await User.findOne({ where: { uuid: payload.responsableUuid } });
      if (!responsable) throw ApiError.badRequest('El usuario responsable no existe');
      data.responsableId = responsable.id;
    }
    if (payload.fincaUuid !== undefined) {
      const finca = payload.fincaUuid ? await Finca.findOne({ where: { uuid: payload.fincaUuid } }) : null;
      if (payload.fincaUuid && !finca) throw ApiError.badRequest('La finca no existe');
      data.fincaId = finca?.id ?? null;
    }
    if (payload.montoFondo !== undefined) {
      data.montoFondo = payload.montoFondo;
      // Aumento o disminución del fondo: se refleja en el efectivo.
      data.saldoInicialEfectivo = r2(Number(caja.saldoInicialEfectivo || 0) + Number(payload.montoFondo) - Number(caja.montoFondo));
    }
    if (payload.estado !== undefined) data.estado = payload.estado;
    if (payload.consecutivoInicial !== undefined) data.consecutivoInicial = payload.consecutivoInicial;
    if (payload.correosDestino !== undefined) data.correosDestino = listaCorreos(payload.correosDestino.join(',')).join(', ') || null;
    await caja.update(data);
    // Si cambia el responsable y estaba como autorizado, se quita de los autorizados (ya es el responsable).
    if (payload.usuarioUuids !== undefined) await guardarUsuarios(caja, payload.usuarioUuids);
    else if (data.responsableId) await CajaMenorUsuario.destroy({ where: { cajaId: caja.id, userId: data.responsableId } });
    return { uuid: caja.uuid };
  },

  async eliminar(uuid, actorId) {
    const caja = await CajaMenor.findOne({ where: { uuid } });
    if (!caja) throw ApiError.notFound('Caja menor no encontrada');
    const res = (await resumenes([caja.id])).get(caja.id);
    if (res?.gastado > 0) throw ApiError.badRequest('La caja tiene gastos sin reembolsar: reembólsalos o desactívala en vez de eliminarla');
    await caja.update({ deletedBy: actorId });
    await caja.destroy();
  },

  // ---------- Operación ----------
  async misCajas(user) {
    const autorizadas = esGestor(user) ? [] : await cajasAutorizadas(user.id);
    const where = esGestor(user) ? {} : { estado: true, [Op.or]: [{ responsableId: user.id }, ...(autorizadas.length ? [{ id: { [Op.in]: autorizadas } }] : [])] };
    const cajas = await CajaMenor.findAll({
      where,
      include: [
        { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
        { model: User, as: 'usuarios', attributes: USUARIO_ATTRS, through: { attributes: [] } },
        { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'] },
      ],
      order: [['estado', 'DESC'], ['nombre', 'ASC']],
    });
    const [res, bol] = await Promise.all([resumenes(cajas.map((c) => c.id)), bolsillos(cajas)]);
    return { esGestor: esGestor(user), cajas: cajas.map((c) => cajaDto(c, res.get(c.id), bol.get(c.id))) };
  },

  async detalle(uuid, user) {
    const caja = await cajaAccesible(uuid, user);
    return cajaDto(caja, (await resumenes([caja.id])).get(caja.id), (await bolsillos([caja])).get(caja.id));
  },

  async listarGastos(uuid, query, user) {
    const caja = await cajaAccesible(uuid, user);
    const where = { cajaId: caja.id };
    if (query.desde || query.hasta) where.fecha = { ...(query.desde ? { [Op.gte]: query.desde } : {}), ...(query.hasta ? { [Op.lte]: query.hasta } : {}) };
    if (query.estado === 'SIN_LEGALIZAR') where.legalizacionId = null;
    if (query.estado === 'LEGALIZADO') where.legalizacionId = { [Op.ne]: null };
    const gastos = await CajaMenorGasto.findAll({ where, include: INCLUDE_GASTO, order: [['fecha', 'DESC'], ['id', 'DESC']] });
    return gastos.map(gastoDto);
  },

  // Conceptos y proveedores del catálogo (activos), para escogerlos al registrar un gasto.
  async sugerencias() {
    return cajaMenorCatalogoService.sugerencias();
  },

  async crearGasto(uuid, payload, archivos, user) {
    const caja = await cajaAccesible(uuid, user, { soloActiva: true });
    const conc = normalizarConceptos(payload);
    if (!conc) throw ApiError.badRequest('Agrega al menos un concepto');
    const rets = normalizarRetenciones(payload.retenciones, conc.valor);
    const totalRet = r2(rets.reduce((s, x) => s + x.valor, 0));
    payload = { ...payload, concepto: conc.concepto, valor: r2(conc.valor - totalRet) };
    validarGasto(payload);
    const medioPago = payload.medioPago === 'BANCO' ? 'BANCO' : 'EFECTIVO';
    const { saldo } = cajaDto(caja, (await resumenes([caja.id])).get(caja.id));
    if (Number(payload.valor) > saldo + 0.001) throw ApiError.badRequest(`El gasto supera el saldo disponible de la caja ($${saldo.toLocaleString('es-CO')})`);
    const disponible = (await bolsillos([caja])).get(caja.id)[medioPago === 'BANCO' ? 'banco' : 'efectivo'];
    if (Number(payload.valor) > disponible + 0.001) throw ApiError.badRequest(`El gasto supera lo que hay en ${MEDIOS[medioPago]} (${fmtPesos(disponible)})`);
    // Lo nuevo (conceptos, proveedor) entra al catálogo; un NIT ya registrado usa el proveedor del catálogo.
    const prov = await cajaMenorCatalogoService.registrarDeGasto({ conceptos: conc.renglones.map((c) => c.concepto), proveedor: payload.proveedor, nit: payload.nit });
    const gasto = await CajaMenorGasto.create({
      cajaId: caja.id,
      fecha: payload.fecha,
      concepto: payload.concepto.trim(),
      proveedor: prov.proveedor,
      nit: prov.nit,
      tipoDocumento: (['CUENTA_COBRO', 'RECIBO_CAJA'].includes(payload.tipoDocumento) ? payload.tipoDocumento : 'FACTURA'),
      numeroFactura: payload.numeroFactura?.trim() || null,
      observacion: payload.observacion?.trim() || null,
      valorBruto: conc.valor,
      totalRetenciones: totalRet,
      valor: r2(payload.valor),
      medioPago,
      createdBy: user.id,
    });
    await CajaMenorGastoConcepto.bulkCreate(conc.renglones.map((c) => ({ ...c, gastoId: gasto.id })));
    if (rets.length) await CajaMenorGastoRetencion.bulkCreate(rets.map((x) => ({ ...x, gastoId: gasto.id })));
    await subirSoportes(caja, gasto, archivos, user.id);
    const creado = await CajaMenorGasto.findByPk(gasto.id, { include: INCLUDE_GASTO });
    return gastoDto(creado);
  },

  async editarGasto(gastoUuid, payload, user) {
    const { gasto, caja } = await gastoAccesible(gastoUuid, user, { editable: true });
    const conc = normalizarConceptos(payload);
    // Con conceptos o retenciones nuevos se recalcula: bruto (conceptos) − retenciones = valor. Si cambian los conceptos y no
    // llegan retenciones, las que tenía con porcentaje se recalculan sobre el nuevo bruto.
    let rets = null;
    if (conc || payload.retenciones !== undefined) {
      const bruto = conc ? conc.valor : r2(gasto.valorBruto ?? gasto.valor);
      const lista =
        payload.retenciones !== undefined
          ? payload.retenciones
          : (gasto.retenciones || []).map((x) => ({ tipo: x.tipo, descripcion: x.descripcion, porcentaje: x.porcentaje, valor: x.porcentaje === null ? x.valor : undefined }));
      rets = normalizarRetenciones(lista, bruto);
      const totalRet = r2(rets.reduce((s, x) => s + x.valor, 0));
      payload = { ...payload, ...(conc ? { concepto: conc.concepto } : {}), valorBruto: bruto, totalRetenciones: totalRet, valor: r2(bruto - totalRet) };
    }
    const nuevo = { ...gasto.toJSON(), ...payload };
    validarGasto(nuevo);
    if (payload.valor !== undefined) {
      const { saldo } = cajaDto(caja, (await resumenes([caja.id])).get(caja.id));
      if (Number(payload.valor) - Number(gasto.valor) > saldo + 0.001) throw ApiError.badRequest(`El nuevo valor supera el saldo disponible de la caja ($${saldo.toLocaleString('es-CO')})`);
    }
    const medioNuevo = payload.medioPago ? (payload.medioPago === 'BANCO' ? 'BANCO' : 'EFECTIVO') : gasto.medioPago || 'EFECTIVO';
    if (payload.valor !== undefined || medioNuevo !== gasto.medioPago) {
      const b = (await bolsillos([caja])).get(caja.id);
      // Lo que ya descontaba este gasto vuelve a su bolsillo (si se registró después de empezar a llevar los bolsillos).
      const contado = !caja.bolsillosDesde || new Date(gasto.createdAt) > new Date(caja.bolsillosDesde);
      const disponible = b[medioNuevo === 'BANCO' ? 'banco' : 'efectivo'] + (contado && (gasto.medioPago || 'EFECTIVO') === medioNuevo ? Number(gasto.valor) : 0);
      const valorNuevo = payload.valor !== undefined ? Number(payload.valor) : Number(gasto.valor);
      if (valorNuevo > disponible + 0.001) throw ApiError.badRequest(`El gasto supera lo que hay en ${MEDIOS[medioNuevo]} (${fmtPesos(disponible)})`);
    }
    const data = { updatedBy: user.id };
    if (conc || payload.proveedor !== undefined || payload.nit !== undefined) {
      const prov = await cajaMenorCatalogoService.registrarDeGasto({
        conceptos: conc ? conc.renglones.map((c) => c.concepto) : [],
        proveedor: payload.proveedor !== undefined ? payload.proveedor : gasto.proveedor,
        nit: payload.nit !== undefined ? payload.nit : gasto.nit,
      });
      payload = { ...payload, proveedor: prov.proveedor, nit: prov.nit };
    }
    if (payload.tipoDocumento !== undefined) data.tipoDocumento = (['CUENTA_COBRO', 'RECIBO_CAJA'].includes(payload.tipoDocumento) ? payload.tipoDocumento : 'FACTURA');
    if (rets) Object.assign(data, { valorBruto: payload.valorBruto, totalRetenciones: payload.totalRetenciones });
    for (const k of ['fecha', 'concepto', 'proveedor', 'nit', 'numeroFactura', 'observacion']) if (payload[k] !== undefined) data[k] = typeof payload[k] === 'string' ? payload[k].trim() || null : payload[k];
    if (payload.valor !== undefined) data.valor = r2(payload.valor);
    if (payload.medioPago) data.medioPago = medioNuevo;
    await sequelize.transaction(async (transaction) => {
      await gasto.update(data, { transaction });
      if (conc) {
        await CajaMenorGastoConcepto.destroy({ where: { gastoId: gasto.id }, transaction });
        await CajaMenorGastoConcepto.bulkCreate(conc.renglones.map((c) => ({ ...c, gastoId: gasto.id })), { transaction });
      }
      if (rets) {
        await CajaMenorGastoRetencion.destroy({ where: { gastoId: gasto.id }, transaction });
        if (rets.length) await CajaMenorGastoRetencion.bulkCreate(rets.map((x) => ({ ...x, gastoId: gasto.id })), { transaction });
      }
    });
    return gastoDto(await CajaMenorGasto.findByPk(gasto.id, { include: INCLUDE_GASTO }));
  },

  async eliminarGasto(gastoUuid, user) {
    const { gasto } = await gastoAccesible(gastoUuid, user, { editable: true });
    await gasto.update({ deletedBy: user.id });
    await gasto.destroy();
  },

  async agregarSoportes(gastoUuid, archivos, user) {
    const { gasto, caja } = await gastoAccesible(gastoUuid, user);
    if (!archivos?.length) throw ApiError.badRequest('Adjunta al menos un archivo');
    await subirSoportes(caja, gasto, archivos, user.id);
    return gastoDto(await CajaMenorGasto.findByPk(gasto.id, { include: INCLUDE_GASTO }));
  },

  async eliminarSoporte(soporteUuid, user) {
    const s = await CajaMenorSoporte.findOne({ where: { uuid: soporteUuid } });
    if (!s) throw ApiError.notFound('Soporte no encontrado');
    const g = await CajaMenorGasto.findByPk(s.gastoId);
    await gastoAccesible(g?.uuid, user, { editable: true });
    await eliminarFotoDeDrive(s.idDrive).catch(() => {});
    await s.destroy();
  },

  async descargarSoporte(soporteUuid, user) {
    const s = await CajaMenorSoporte.findOne({ where: { uuid: soporteUuid } });
    if (!s) throw ApiError.notFound('Soporte no encontrado');
    const g = await CajaMenorGasto.findByPk(s.gastoId);
    await gastoAccesible(g?.uuid, user);
    const archivo = await descargarArchivoDeDrive(s.idDrive);
    return { ...archivo, nombre: s.nombreOriginal, mime: s.mime };
  },

  // ---------- Efectivo y cuenta bancaria ----------
  // Retiro (cuenta → efectivo) o consignación (efectivo → cuenta). No cambia el saldo total; no puede dejar negativo el origen.
  async crearMovimiento(uuid, payload, archivos, user) {
    const caja = await cajaAccesible(uuid, user, { soloActiva: true });
    const tipo = payload.tipo === 'CONSIGNACION' ? 'CONSIGNACION' : 'RETIRO';
    const valor = r2(payload.valor);
    if (!(valor > 0)) throw ApiError.badRequest('El valor debe ser mayor que cero');
    const b = (await bolsillos([caja])).get(caja.id);
    const origen = tipo === 'RETIRO' ? b.banco : b.efectivo;
    if (valor > origen + 0.001) throw ApiError.badRequest(`No alcanza: en ${tipo === 'RETIRO' ? 'la cuenta bancaria' : 'efectivo'} hay ${fmtPesos(origen)}`);
    let soporte = {};
    if (archivos?.length) {
      try {
        const subidos = await cargarSoportesCajaMenor({ cajaNombre: caja.nombre, fecha: payload.fecha }, archivos.slice(0, 1));
        const a = subidos.archivos[0];
        if (a) soporte = { soporteIdDrive: a.idDrive, soporteUrl: a.urlDrive, soporteNombre: a.nombreOriginal, soporteMime: a.mime };
      } catch (err) {
        throw ApiError.badRequest(`No se pudo subir el comprobante a Google Drive: ${err.message}`);
      }
    }
    const m = await CajaMenorMovimiento.create({ cajaId: caja.id, tipo, valor, fecha: payload.fecha, observacion: payload.observacion?.trim() || null, ...soporte, createdBy: user.id });
    return { uuid: m.uuid };
  },

  async eliminarMovimiento(movUuid, user) {
    const m = await CajaMenorMovimiento.findOne({ where: { uuid: movUuid } });
    if (!m) throw ApiError.notFound('Movimiento no encontrado');
    const caja = await CajaMenor.findByPk(m.cajaId);
    if (!(await puedeOperar(caja, user))) throw ApiError.notFound('Movimiento no encontrado');
    if (!esGestor(user) && m.createdBy !== user.id) throw ApiError.forbidden('Solo quien lo registró o quien administra las cajas puede quitarlo');
    // Al quitarlo, el dinero vuelve al bolsillo de origen: el destino no puede quedar negativo.
    const b = (await bolsillos([caja])).get(caja.id);
    const destino = m.tipo === 'RETIRO' ? b.efectivo : b.banco;
    if (Number(m.valor) > destino + 0.001) throw ApiError.badRequest('No se puede quitar: ese dinero ya se gastó o se movió');
    if (m.soporteIdDrive) await eliminarFotoDeDrive(m.soporteIdDrive).catch(() => {});
    await m.update({ deletedBy: user.id });
    await m.destroy();
  },

  async descargarSoporteMovimiento(movUuid, user) {
    const m = await CajaMenorMovimiento.findOne({ where: { uuid: movUuid } });
    if (!m?.soporteIdDrive) throw ApiError.notFound('Comprobante no encontrado');
    await cajaAccesible((await CajaMenor.findByPk(m.cajaId))?.uuid, user);
    const archivo = await descargarArchivoDeDrive(m.soporteIdDrive);
    return { ...archivo, nombre: m.soporteNombre, mime: m.soporteMime };
  },

  // Trazabilidad: todo lo que entró y salió de cada bolsillo, en orden, con los saldos acumulados (lo más reciente primero).
  async historial(uuid, user) {
    const caja = await cajaAccesible(uuid, user);
    const desde = caja.bolsillosDesde || new Date(0);
    const despues = (f) => f && new Date(f) > new Date(desde);
    const [gastos, legs, movs] = await Promise.all([
      CajaMenorGasto.findAll({ where: { cajaId: caja.id }, include: [{ model: User, as: 'creador', attributes: USUARIO_ATTRS }], order: [['id', 'ASC']] }),
      CajaMenorLegalizacion.findAll({ where: { cajaId: caja.id, estado: 'REEMBOLSADA' }, include: [{ model: User, as: 'reembolsadoPor', attributes: USUARIO_ATTRS }] }),
      CajaMenorMovimiento.findAll({ where: { cajaId: caja.id }, include: [{ model: User, as: 'creador', attributes: USUARIO_ATTRS }] }),
    ]);
    const ymd = (d) => new Date(new Date(d).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    const filas = [];
    for (const g of gastos) {
      if (!despues(g.createdAt)) continue;
      const v = -Number(g.valor);
      filas.push({ tipo: 'GASTO', uuid: g.uuid, fecha: g.fecha, orden: g.createdAt, descripcion: `${g.concepto}${g.proveedor ? ` · ${g.proveedor}` : ''}`, efectivo: g.medioPago === 'BANCO' ? 0 : v, banco: g.medioPago === 'BANCO' ? v : 0, por: nombre(g.creador) });
    }
    for (const l of legs) {
      if (!despues(l.reembolsadoEn)) continue;
      const v = Number(l.total);
      const enBanco = l.reembolsoDestino === 'BANCO';
      filas.push({ tipo: 'REEMBOLSO', uuid: l.uuid, fecha: ymd(l.reembolsadoEn), orden: l.reembolsadoEn, descripcion: `Reembolso de la legalización N.° ${l.numero}${enBanco ? ' (consignado a la cuenta)' : ' (en efectivo)'}`, efectivo: enBanco ? 0 : v, banco: enBanco ? v : 0, por: nombre(l.reembolsadoPor) });
    }
    for (const m of movs) {
      const v = Number(m.valor);
      const retiro = m.tipo === 'RETIRO';
      filas.push({
        tipo: m.tipo,
        uuid: m.uuid,
        fecha: m.fecha,
        orden: m.createdAt,
        descripcion: `${retiro ? 'Retiro de la cuenta a efectivo' : 'Consignación del efectivo a la cuenta'}${m.observacion ? ` · ${m.observacion}` : ''}`,
        efectivo: retiro ? v : -v,
        banco: retiro ? -v : v,
        por: nombre(m.creador),
        soporte: m.soporteIdDrive ? { nombre: m.soporteNombre, url: m.soporteUrl } : null,
        puedeQuitar: esGestor(user) || m.createdBy === user.id,
      });
    }
    filas.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || new Date(a.orden) - new Date(b.orden));
    let ef = Number(caja.saldoInicialEfectivo || 0);
    let bc = Number(caja.saldoInicialBanco || 0);
    const inicial = { tipo: 'INICIAL', fecha: ymd(desde), descripcion: 'Saldo inicial', efectivo: r2(ef), banco: r2(bc), saldoEfectivo: r2(ef), saldoBanco: r2(bc), saldoTotal: r2(ef + bc) };
    const salida = filas.map((f) => {
      ef += f.efectivo;
      bc += f.banco;
      const { orden: _orden, ...resto } = f;
      return { ...resto, efectivo: r2(f.efectivo), banco: r2(f.banco), saldoEfectivo: r2(ef), saldoBanco: r2(bc), saldoTotal: r2(ef + bc) };
    });
    return { efectivo: r2(ef), banco: r2(bc), movimientos: [inicial, ...salida].reverse() };
  },

  // ---------- Legalizaciones ----------
  async listarLegalizaciones(uuid, user) {
    const caja = await cajaAccesible(uuid, user);
    const filas = await CajaMenorLegalizacion.findAll({
      where: { cajaId: caja.id },
      include: [
        { model: CajaMenorGasto, as: 'gastos', attributes: ['id'] },
        { model: User, as: 'creador', attributes: USUARIO_ATTRS },
        { model: User, as: 'reembolsadoPor', attributes: USUARIO_ATTRS },
        { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
      ],
      order: [['numero', 'DESC']],
    });
    return filas.map(legalizacionDto);
  },

  // Agrupa en una legalización los gastos indicados (o todos los que están sin legalizar).
  async crearLegalizacion(uuid, { gastoUuids, observacion, fecha }, user) {
    const caja = await cajaAccesible(uuid, user);
    return sequelize.transaction(async (transaction) => {
      const where = { cajaId: caja.id, legalizacionId: null, ...(gastoUuids?.length ? { uuid: { [Op.in]: gastoUuids } } : {}) };
      const gastos = await CajaMenorGasto.findAll({ where, transaction, lock: transaction.LOCK.UPDATE });
      if (!gastos.length) throw ApiError.badRequest('No hay gastos sin legalizar para incluir');
      if (gastoUuids?.length && gastos.length !== gastoUuids.length) throw ApiError.badRequest('Algunos gastos ya están legalizados o no son de esta caja');
      // Sigue el último número de las legalizaciones vigentes: las eliminadas no gastan número (así no quedan huecos).
      const ultimo = await CajaMenorLegalizacion.max('numero', { where: { cajaId: caja.id }, transaction });
      const numero = Math.max((ultimo || 0) + 1, caja.consecutivoInicial || 1);
      // Una eliminada que ocupe ese número o uno mayor se borra del todo para liberar el consecutivo (índice único caja+número).
      await CajaMenorLegalizacion.destroy({
        where: { cajaId: caja.id, numero: { [Op.gte]: numero }, deletedAt: { [Op.ne]: null } },
        force: true,
        paranoid: false,
        transaction,
      });
      const leg = await CajaMenorLegalizacion.create(
        {
          cajaId: caja.id,
          // Nunca por debajo del consecutivo inicial configurado.
          numero,
          fecha: fecha || new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10),
          total: r2(gastos.reduce((s, g) => s + Number(g.valor), 0)),
          observacion: observacion?.trim() || null,
          responsableId: caja.responsableId,
          createdBy: user.id,
        },
        { transaction },
      );
      await CajaMenorGasto.update({ legalizacionId: leg.id }, { where: { id: { [Op.in]: gastos.map((g) => g.id) } }, transaction });
      return { uuid: leg.uuid, numero: leg.numero };
    });
  },

  async legalizacionAccesible(uuid, user) {
    const leg = await CajaMenorLegalizacion.findOne({
      where: { uuid },
      include: [
        { model: CajaMenorGasto, as: 'gastos', include: [{ model: CajaMenorSoporte, as: 'soportes' }] },
        { model: User, as: 'creador', attributes: USUARIO_ATTRS },
        { model: User, as: 'reembolsadoPor', attributes: USUARIO_ATTRS },
        { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
      ],
      // Mismo orden en la tabla del formato y en los soportes anexos: por fecha y, el mismo día, por orden de registro.
      order: [
        [{ model: CajaMenorGasto, as: 'gastos' }, 'fecha', 'ASC'],
        [{ model: CajaMenorGasto, as: 'gastos' }, 'id', 'ASC'],
        [{ model: CajaMenorGasto, as: 'gastos' }, { model: CajaMenorSoporte, as: 'soportes' }, 'id', 'ASC'],
      ],
    });
    if (!leg) throw ApiError.notFound('Legalización no encontrada');
    const caja = await cajaAccesible((await CajaMenor.findByPk(leg.cajaId))?.uuid, user);
    return { leg, caja };
  },

  // Envía el PDF de la legalización a los correos de la caja; en copia, el responsable de la caja y sus usuarios autorizados.
  async enviarLegalizacionCorreo(uuid, user, pdf) {
    const { leg } = await this.legalizacionAccesible(uuid, user);
    const caja = await CajaMenor.findByPk(leg.cajaId, {
      include: [
        { model: User, as: 'responsable', attributes: USUARIO_ATTRS },
        { model: User, as: 'usuarios', attributes: USUARIO_ATTRS, through: { attributes: [] } },
      ],
    });
    const para = listaCorreos(caja.correosDestino);
    if (!para.length) throw ApiError.badRequest('La caja no tiene correos de destino. Agrégalos en Maestros → Cajas menores.');
    const cc = [...new Set([caja.responsable?.email, ...(caja.usuarios || []).map((u) => u.email)].filter(Boolean).map((e) => e.trim().toLowerCase()))].filter((e) => !para.includes(e));
    await mailService.sendLegalizacionCajaMenor({
      destinatarios: para,
      cc,
      cajaNombre: caja.nombre,
      numero: leg.numero,
      fecha: leg.fecha,
      total: r2(leg.total),
      cantidadGastos: leg.gastos?.length || 0,
      responsable: nombre(caja.responsable),
      enviadoPor: nombre(await User.findByPk(user.id, { attributes: USUARIO_ATTRS })),
      pdfBuffer: pdf,
      pdfNombre: `Legalizacion-${caja.nombre}-${leg.numero}.pdf`.replace(/[^\w.-]+/g, '_'),
    });
    await leg.update({ correoEnviadoEn: new Date(), correoEnviadoPorId: user.id });
    return { para, cc, enviadoEn: leg.correoEnviadoEn };
  },

  // Quita una legalización pendiente: sus gastos vuelven a quedar sin legalizar.
  async anularLegalizacion(uuid, user) {
    const { leg } = await this.legalizacionAccesible(uuid, user);
    if (leg.estado !== 'PENDIENTE') throw ApiError.badRequest('Una legalización reembolsada no se puede quitar');
    await sequelize.transaction(async (transaction) => {
      await CajaMenorGasto.update({ legalizacionId: null }, { where: { legalizacionId: leg.id }, transaction });
      await leg.update({ deletedBy: user.id }, { transaction });
      await leg.destroy({ transaction });
    });
  },

  async reembolsar(uuid, user, destino = 'BANCO') {
    const { leg } = await this.legalizacionAccesible(uuid, user);
    if (leg.estado !== 'PENDIENTE') throw ApiError.badRequest('La legalización ya fue reembolsada');
    await leg.update({ estado: 'REEMBOLSADA', reembolsoDestino: destino === 'EFECTIVO' ? 'EFECTIVO' : 'BANCO', reembolsadoPorId: user.id, reembolsadoEn: new Date(), updatedBy: user.id });
    return legalizacionDto(leg);
  },

  // Datos para el PDF de una legalización.
  async datosPdfLegalizacion(uuid, user) {
    const { leg, caja } = await this.legalizacionAccesible(uuid, user);
    const [firmaResponsable, firmaReembolso] = await Promise.all([firmaDataUrl(leg.responsableId ?? caja.responsableId), firmaDataUrl(leg.reembolsadoPorId)]);
    return {
      caja: cajaDto(caja, (await resumenes([caja.id])).get(caja.id)),
      legalizacion: legalizacionDto(leg),
      gastos: (leg.gastos || []).map(gastoDto),
      firmas: { responsable: firmaResponsable, reembolso: firmaReembolso },
      // Soportes de cada gasto, para anexarlos al PDF (una página por soporte).
      soportes: await soportesParaPdf(leg.gastos || []),
    };
  },

  // Datos para el reporte de movimientos de un período.
  async datosReporte(uuid, query, user) {
    const caja = await this.detalle(uuid, user);
    const gastos = await this.listarGastos(uuid, query, user);
    const legalizaciones = (await this.listarLegalizaciones(uuid, user)).filter(
      (l) => (!query.desde || l.fecha >= query.desde) && (!query.hasta || l.fecha <= query.hasta),
    );
    return { caja, gastos: gastos.reverse(), legalizaciones, desde: query.desde || null, hasta: query.hasta || null };
  },
};

export default cajaMenorService;

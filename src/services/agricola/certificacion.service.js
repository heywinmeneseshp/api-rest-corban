import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import {
  CertNorma,
  CertChecklistItem,
  CertCertificado,
  CertAuditoria,
  CertAuditoriaRespuesta,
  CertHallazgo,
  CertArchivo,
  Finca,
  User,
} from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { aplicarScopeFinca, assertFincaPermitida } from '../../utils/fincaScope.js';
import { cargarArchivosCertificacion, descargarArchivoDeDrive, eliminarFotoDeDrive } from '../googleDrive/cargueFotosLabor.js';

// Certificaciones y auditorías:
// - Normas (GlobalG.A.P., Rainforest, etc.) configurables, cada una con su lista de chequeo (requisitos con nivel MAYOR/MENOR/RECOMENDACION).
// - Certificados por finca y norma con su vencimiento: VIGENTE, POR_VENCER (dentro de los `diasAlerta` de la norma) o VENCIDO.
// - Auditorías (INTERNA, EXTERNA o AUTOEVALUACION) por finca y norma: se responde el checklist (CUMPLE / NO_CUMPLE / NO_APLICA)
//   y el puntaje es el % de cumplimiento sobre los requisitos que aplican.
// - Hallazgos (no conformidades) de una auditoría con acción, responsable, fecha límite y cierre con evidencias.
// Todo respeta las fincas asignadas al usuario.

export const TIPOS_AUDITORIA = ['INTERNA', 'EXTERNA', 'AUTOEVALUACION'];
export const ESTADOS_AUDITORIA = ['PROGRAMADA', 'REALIZADA', 'CANCELADA'];
export const NIVELES = ['MAYOR', 'MENOR', 'RECOMENDACION'];
export const RESPUESTAS = ['CUMPLE', 'NO_CUMPLE', 'NO_APLICA'];
const ENTIDADES = { certificado: CertCertificado, auditoria: CertAuditoria, hallazgo: CertHallazgo };

const hoyBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const sumarDias = (ymd, dias) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
const diasEntre = (desde, hasta) => Math.round((new Date(`${hasta}T12:00:00Z`) - new Date(`${desde}T12:00:00Z`)) / 86400000);
const nombre = (u) => (u ? [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario || u.email : null);
const USUARIO = ['id', 'uuid', 'nombre', 'apellido', 'usuario', 'email'];
const FINCA = ['id', 'uuid', 'nombre', 'codigo'];
const NORMA = ['id', 'uuid', 'nombre', 'diasAlerta'];
const fincaDto = (f) => (f ? { uuid: f.uuid, nombre: f.nombre } : null);
const normaDto = (n) => (n ? { uuid: n.uuid, nombre: n.nombre } : null);

async function porUuid(Modelo, uuid, mensaje) {
  const fila = await Modelo.findOne({ where: { uuid } });
  if (!fila) throw ApiError.notFound(mensaje);
  return fila;
}
const fincaId = async (uuid, user) => {
  const f = await porUuid(Finca, uuid, 'Finca no encontrada');
  assertFincaPermitida(user, f.id);
  return f.id;
};
const normaId = async (uuid) => (await porUuid(CertNorma, uuid, 'Norma no encontrada')).id;

async function archivosDe(entidad, ids) {
  if (!ids.length) return new Map();
  const filas = await CertArchivo.findAll({ where: { entidad, entidadId: { [Op.in]: ids } }, order: [['id', 'ASC']] });
  const m = new Map();
  for (const a of filas) m.set(a.entidadId, [...(m.get(a.entidadId) || []), { uuid: a.uuid, nombre: a.nombreOriginal, mime: a.mime }]);
  return m;
}

function estadoCertificado(c, hoy = hoyBogota()) {
  const dias = diasEntre(hoy, c.fechaVencimiento);
  if (dias < 0) return { estado: 'VENCIDO', dias };
  return { estado: dias <= (c.norma?.diasAlerta ?? 60) ? 'POR_VENCER' : 'VIGENTE', dias };
}

const certificadoDto = (c, archivos = []) => ({
  uuid: c.uuid,
  norma: normaDto(c.norma),
  finca: fincaDto(c.finca),
  numero: c.numero,
  enteCertificador: c.enteCertificador,
  fechaEmision: c.fechaEmision,
  fechaVencimiento: c.fechaVencimiento,
  alcance: c.alcance,
  observacion: c.observacion,
  ...(() => {
    const e = estadoCertificado(c);
    return { estado: e.estado, diasParaVencer: e.dias };
  })(),
  archivos,
});

const hallazgoDto = (h, archivos = []) => {
  const vencido = h.estado === 'ABIERTO' && h.fechaLimite && h.fechaLimite < hoyBogota();
  return {
    uuid: h.uuid,
    tipo: h.tipo,
    descripcion: h.descripcion,
    accion: h.accion,
    responsable: h.responsable ? { uuid: h.responsable.uuid, nombre: nombre(h.responsable) } : null,
    fechaLimite: h.fechaLimite,
    estado: h.estado,
    vencido: Boolean(vencido),
    cierreObservacion: h.cierreObservacion,
    cerradoPor: nombre(h.cerradoPor),
    cerradoEn: h.cerradoEn,
    requisito: h.item ? { uuid: h.item.uuid, codigo: h.item.codigo, requisito: h.item.requisito } : null,
    auditoria: h.auditoria
      ? { uuid: h.auditoria.uuid, tipo: h.auditoria.tipo, fechaProgramada: h.auditoria.fechaProgramada, finca: fincaDto(h.auditoria.finca), norma: normaDto(h.auditoria.norma) }
      : undefined,
    archivos,
  };
};

const auditoriaDto = (a) => ({
  uuid: a.uuid,
  norma: normaDto(a.norma),
  finca: fincaDto(a.finca),
  tipo: a.tipo,
  fechaProgramada: a.fechaProgramada,
  fechaRealizada: a.fechaRealizada,
  auditor: a.auditor,
  estado: a.estado,
  resultado: a.resultado,
  puntaje: a.puntaje === null || a.puntaje === undefined ? null : Number(a.puntaje),
  atrasada: a.estado === 'PROGRAMADA' && a.fechaProgramada < hoyBogota(),
});

function validarFechas({ fechaEmision, fechaVencimiento }) {
  if (fechaEmision && fechaVencimiento && fechaVencimiento < fechaEmision) throw ApiError.badRequest('La fecha de vencimiento no puede ser anterior a la de emisión');
}

// Puntaje = cumple / (respondidas − no aplica) × 100. Null si no hay requisitos que apliquen.
async function recalcularPuntaje(auditoria, transaction) {
  const resp = await CertAuditoriaRespuesta.findAll({ where: { auditoriaId: auditoria.id }, transaction });
  const aplican = resp.filter((r) => r.respuesta !== 'NO_APLICA');
  const puntaje = aplican.length ? Math.round((aplican.filter((r) => r.respuesta === 'CUMPLE').length / aplican.length) * 10000) / 100 : null;
  await auditoria.update({ puntaje }, { transaction });
}

async function auditoriaAccesible(uuid, user) {
  const a = await CertAuditoria.findOne({
    where: { uuid },
    include: [
      { model: CertNorma, as: 'norma', attributes: NORMA },
      { model: Finca, as: 'finca', attributes: FINCA },
    ],
  });
  if (!a) throw ApiError.notFound('Auditoría no encontrada');
  assertFincaPermitida(user, a.fincaId);
  return a;
}

const INCLUDE_HALLAZGO = [
  { model: User, as: 'responsable', attributes: USUARIO, required: false },
  { model: User, as: 'cerradoPor', attributes: USUARIO, required: false },
  { model: CertChecklistItem, as: 'item', attributes: ['id', 'uuid', 'codigo', 'requisito'], required: false, paranoid: false },
];

async function hallazgoAccesible(uuid, user) {
  const h = await CertHallazgo.findOne({ where: { uuid }, include: INCLUDE_HALLAZGO });
  if (!h) throw ApiError.notFound('Hallazgo no encontrado');
  const a = await CertAuditoria.findByPk(h.auditoriaId);
  if (!a) throw ApiError.notFound('Hallazgo no encontrado');
  assertFincaPermitida(user, a.fincaId);
  return h;
}

async function responsableId(uuid) {
  if (uuid === undefined) return undefined;
  if (!uuid) return null;
  return (await porUuid(User, uuid, 'Usuario responsable no encontrado')).id;
}

export const certificacionService = {
  // ---------- Resumen ----------
  async resumen(user) {
    const hoy = hoyBogota();
    const certificados = await CertCertificado.findAll({
      where: aplicarScopeFinca(user, {}),
      include: [
        { model: CertNorma, as: 'norma', attributes: NORMA },
        { model: Finca, as: 'finca', attributes: FINCA },
      ],
      order: [['fechaVencimiento', 'ASC']],
    });
    const conEstado = certificados.map((c) => certificadoDto(c));
    const auditorias = await CertAuditoria.findAll({
      where: aplicarScopeFinca(user, { estado: 'PROGRAMADA', fechaProgramada: { [Op.lte]: sumarDias(hoy, 30) } }),
      include: [
        { model: CertNorma, as: 'norma', attributes: NORMA },
        { model: Finca, as: 'finca', attributes: FINCA },
      ],
      order: [['fechaProgramada', 'ASC']],
    });
    const hallazgos = await this.listarHallazgos({ estado: 'ABIERTO' }, user);
    return {
      certificados: {
        vigentes: conEstado.filter((c) => c.estado === 'VIGENTE').length,
        porVencer: conEstado.filter((c) => c.estado === 'POR_VENCER').length,
        vencidos: conEstado.filter((c) => c.estado === 'VENCIDO').length,
        alertas: conEstado.filter((c) => c.estado !== 'VIGENTE'),
      },
      auditoriasProximas: auditorias.map(auditoriaDto),
      hallazgos: { abiertos: hallazgos.length, vencidos: hallazgos.filter((h) => h.vencido).length, lista: hallazgos.filter((h) => h.vencido).slice(0, 10) },
    };
  },

  // ---------- Normas y checklist ----------
  async listarNormas({ todas = false } = {}) {
    const normas = await CertNorma.findAll({ where: todas ? {} : { estado: true }, order: [['nombre', 'ASC']] });
    const cuentas = await CertChecklistItem.findAll({
      attributes: ['normaId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      where: { estado: true },
      group: ['normaId'],
      raw: true,
    });
    const m = new Map(cuentas.map((c) => [c.normaId, Number(c.n)]));
    return normas.map((n) => ({ uuid: n.uuid, nombre: n.nombre, entidad: n.entidad, descripcion: n.descripcion, diasAlerta: n.diasAlerta, estado: n.estado, requisitos: m.get(n.id) || 0 }));
  },
  async crearNorma(d, actorId) {
    if (await CertNorma.findOne({ where: { nombre: d.nombre.trim() } })) throw ApiError.conflict(`Ya existe la norma "${d.nombre.trim()}"`);
    const n = await CertNorma.create({ nombre: d.nombre.trim(), entidad: d.entidad?.trim() || null, descripcion: d.descripcion?.trim() || null, diasAlerta: d.diasAlerta ?? 60, estado: d.estado ?? true, createdBy: actorId });
    return { uuid: n.uuid };
  },
  async editarNorma(uuid, d, actorId) {
    const n = await porUuid(CertNorma, uuid, 'Norma no encontrada');
    if (d.nombre !== undefined && (await CertNorma.findOne({ where: { nombre: d.nombre.trim(), id: { [Op.ne]: n.id } } }))) throw ApiError.conflict(`Ya existe la norma "${d.nombre.trim()}"`);
    const data = { updatedBy: actorId };
    for (const k of ['nombre', 'entidad', 'descripcion']) if (d[k] !== undefined) data[k] = d[k]?.trim() || null;
    for (const k of ['diasAlerta', 'estado']) if (d[k] !== undefined) data[k] = d[k];
    await n.update(data);
    return { uuid: n.uuid };
  },
  async eliminarNorma(uuid, actorId) {
    const n = await porUuid(CertNorma, uuid, 'Norma no encontrada');
    if ((await CertCertificado.count({ where: { normaId: n.id } })) || (await CertAuditoria.count({ where: { normaId: n.id } }))) {
      throw ApiError.badRequest('La norma tiene certificados o auditorías: desactívala en vez de eliminarla');
    }
    await n.update({ deletedBy: actorId });
    await n.destroy();
  },
  async listarItems(normaUuid, { todas = false } = {}) {
    const id = await normaId(normaUuid);
    const items = await CertChecklistItem.findAll({ where: { normaId: id, ...(todas ? {} : { estado: true }) }, order: [['orden', 'ASC'], ['id', 'ASC']] });
    return items.map((i) => ({ uuid: i.uuid, codigo: i.codigo, requisito: i.requisito, nivel: i.nivel, orden: i.orden, estado: i.estado }));
  },
  // `items`: uno o varios requisitos (el texto pegado línea por línea se convierte en varios).
  async crearItems(normaUuid, items, actorId) {
    const id = await normaId(normaUuid);
    const max = (await CertChecklistItem.max('orden', { where: { normaId: id } })) || 0;
    await CertChecklistItem.bulkCreate(
      items.map((it, i) => ({ normaId: id, codigo: it.codigo?.trim() || null, requisito: it.requisito.trim(), nivel: it.nivel || 'MENOR', orden: max + i + 1, createdBy: actorId })),
    );
    return this.listarItems(normaUuid, { todas: true });
  },
  async editarItem(uuid, d, actorId) {
    const it = await porUuid(CertChecklistItem, uuid, 'Requisito no encontrado');
    const data = { updatedBy: actorId };
    for (const k of ['codigo', 'requisito']) if (d[k] !== undefined) data[k] = d[k]?.trim() || null;
    for (const k of ['nivel', 'orden', 'estado']) if (d[k] !== undefined) data[k] = d[k];
    await it.update(data);
    return { uuid: it.uuid };
  },
  async eliminarItem(uuid, actorId) {
    const it = await porUuid(CertChecklistItem, uuid, 'Requisito no encontrado');
    await it.update({ deletedBy: actorId });
    await it.destroy();
  },

  // ---------- Certificados ----------
  async listarCertificados(q, user) {
    const where = {};
    if (q.normaUuid) where.normaId = await normaId(q.normaUuid);
    if (q.fincaUuid) where.fincaId = (await porUuid(Finca, q.fincaUuid, 'Finca no encontrada')).id;
    const filas = await CertCertificado.findAll({
      where: aplicarScopeFinca(user, where),
      include: [
        { model: CertNorma, as: 'norma', attributes: NORMA },
        { model: Finca, as: 'finca', attributes: FINCA },
      ],
      order: [['fechaVencimiento', 'ASC']],
    });
    const arch = await archivosDe('certificado', filas.map((c) => c.id));
    const lista = filas.map((c) => certificadoDto(c, arch.get(c.id) || []));
    return q.estado ? lista.filter((c) => c.estado === q.estado) : lista;
  },
  async crearCertificado(d, user) {
    validarFechas(d);
    const c = await CertCertificado.create({
      normaId: await normaId(d.normaUuid),
      fincaId: await fincaId(d.fincaUuid, user),
      numero: d.numero?.trim() || null,
      enteCertificador: d.enteCertificador?.trim() || null,
      fechaEmision: d.fechaEmision || null,
      fechaVencimiento: d.fechaVencimiento,
      alcance: d.alcance?.trim() || null,
      observacion: d.observacion?.trim() || null,
      createdBy: user.id,
    });
    return { uuid: c.uuid };
  },
  async editarCertificado(uuid, d, user) {
    const c = await porUuid(CertCertificado, uuid, 'Certificado no encontrado');
    assertFincaPermitida(user, c.fincaId);
    validarFechas({ fechaEmision: d.fechaEmision ?? c.fechaEmision, fechaVencimiento: d.fechaVencimiento ?? c.fechaVencimiento });
    const data = { updatedBy: user.id };
    if (d.normaUuid) data.normaId = await normaId(d.normaUuid);
    if (d.fincaUuid) data.fincaId = await fincaId(d.fincaUuid, user);
    for (const k of ['numero', 'enteCertificador', 'alcance', 'observacion']) if (d[k] !== undefined) data[k] = d[k]?.trim() || null;
    for (const k of ['fechaEmision', 'fechaVencimiento']) if (d[k] !== undefined) data[k] = d[k] || null;
    await c.update(data);
    return { uuid: c.uuid };
  },
  async eliminarCertificado(uuid, user) {
    const c = await porUuid(CertCertificado, uuid, 'Certificado no encontrado');
    assertFincaPermitida(user, c.fincaId);
    await c.update({ deletedBy: user.id });
    await c.destroy();
  },

  // ---------- Auditorías ----------
  async listarAuditorias(q, user) {
    const where = {};
    if (q.normaUuid) where.normaId = await normaId(q.normaUuid);
    if (q.fincaUuid) where.fincaId = (await porUuid(Finca, q.fincaUuid, 'Finca no encontrada')).id;
    if (q.estado) where.estado = q.estado;
    if (q.tipo) where.tipo = q.tipo;
    if (q.desde || q.hasta) where.fechaProgramada = { ...(q.desde ? { [Op.gte]: q.desde } : {}), ...(q.hasta ? { [Op.lte]: q.hasta } : {}) };
    const filas = await CertAuditoria.findAll({
      where: aplicarScopeFinca(user, where),
      include: [
        { model: CertNorma, as: 'norma', attributes: NORMA },
        { model: Finca, as: 'finca', attributes: FINCA },
        { model: CertHallazgo, as: 'hallazgos', attributes: ['id', 'estado'], required: false },
      ],
      order: [['fechaProgramada', 'DESC']],
    });
    return filas.map((a) => ({
      ...auditoriaDto(a),
      hallazgosAbiertos: (a.hallazgos || []).filter((h) => h.estado === 'ABIERTO').length,
      hallazgosTotal: (a.hallazgos || []).length,
    }));
  },
  async detalleAuditoria(uuid, user) {
    const a = await auditoriaAccesible(uuid, user);
    const [items, respuestas, hallazgos, archivos] = await Promise.all([
      CertChecklistItem.findAll({ where: { normaId: a.normaId }, order: [['orden', 'ASC'], ['id', 'ASC']], paranoid: false }),
      CertAuditoriaRespuesta.findAll({ where: { auditoriaId: a.id } }),
      CertHallazgo.findAll({ where: { auditoriaId: a.id }, include: INCLUDE_HALLAZGO, order: [['id', 'ASC']] }),
      archivosDe('auditoria', [a.id]),
    ]);
    const resp = new Map(respuestas.map((r) => [r.itemId, r]));
    const archH = await archivosDe('hallazgo', hallazgos.map((h) => h.id));
    return {
      ...auditoriaDto(a),
      // Requisitos vigentes y, de los eliminados o inactivos, solo los que ya tienen respuesta.
      checklist: items
        .filter((i) => (i.estado && !i.deletedAt) || resp.has(i.id))
        .map((i) => ({ uuid: i.uuid, codigo: i.codigo, requisito: i.requisito, nivel: i.nivel, respuesta: resp.get(i.id)?.respuesta || null, observacion: resp.get(i.id)?.observacion || null })),
      hallazgos: hallazgos.map((h) => hallazgoDto(h, archH.get(h.id) || [])),
      archivos: archivos.get(a.id) || [],
    };
  },
  async crearAuditoria(d, user) {
    const a = await CertAuditoria.create({
      normaId: await normaId(d.normaUuid),
      fincaId: await fincaId(d.fincaUuid, user),
      tipo: d.tipo || 'INTERNA',
      fechaProgramada: d.fechaProgramada,
      auditor: d.auditor?.trim() || null,
      createdBy: user.id,
    });
    return { uuid: a.uuid };
  },
  async editarAuditoria(uuid, d, user) {
    const a = await auditoriaAccesible(uuid, user);
    const data = { updatedBy: user.id };
    if (d.normaUuid) {
      const nuevo = await normaId(d.normaUuid);
      if (nuevo !== a.normaId && (await CertAuditoriaRespuesta.count({ where: { auditoriaId: a.id } }))) throw ApiError.badRequest('La auditoría ya tiene respuestas del checklist: no se puede cambiar la norma');
      data.normaId = nuevo;
    }
    if (d.fincaUuid) data.fincaId = await fincaId(d.fincaUuid, user);
    for (const k of ['auditor', 'resultado']) if (d[k] !== undefined) data[k] = d[k]?.trim() || null;
    for (const k of ['tipo', 'fechaProgramada', 'fechaRealizada', 'estado']) if (d[k] !== undefined) data[k] = d[k] || null;
    if (data.estado === 'REALIZADA' && !(data.fechaRealizada ?? a.fechaRealizada)) data.fechaRealizada = hoyBogota();
    if (data.estado === 'PROGRAMADA') data.fechaRealizada = null;
    await a.update(data);
    return { uuid: a.uuid };
  },
  async eliminarAuditoria(uuid, user) {
    const a = await auditoriaAccesible(uuid, user);
    await sequelize.transaction(async (transaction) => {
      await CertHallazgo.update({ deletedBy: user.id }, { where: { auditoriaId: a.id }, transaction });
      await CertHallazgo.destroy({ where: { auditoriaId: a.id }, transaction });
      await a.update({ deletedBy: user.id }, { transaction });
      await a.destroy({ transaction });
    });
  },
  // Guarda las respuestas del checklist (las vacías se borran) y recalcula el puntaje.
  async guardarRespuestas(uuid, respuestas, user) {
    const a = await auditoriaAccesible(uuid, user);
    if (a.estado === 'CANCELADA') throw ApiError.badRequest('La auditoría está cancelada');
    const items = await CertChecklistItem.findAll({ where: { normaId: a.normaId, uuid: { [Op.in]: respuestas.map((r) => r.itemUuid) } }, paranoid: false });
    const porUuid = new Map(items.map((i) => [i.uuid, i.id]));
    await sequelize.transaction(async (transaction) => {
      for (const r of respuestas) {
        const itemId = porUuid.get(r.itemUuid);
        if (!itemId) throw ApiError.badRequest('Un requisito no pertenece a la norma de la auditoría');
        const existente = await CertAuditoriaRespuesta.findOne({ where: { auditoriaId: a.id, itemId }, transaction });
        if (!r.respuesta) {
          if (existente) await existente.destroy({ transaction });
        } else if (existente) {
          await existente.update({ respuesta: r.respuesta, observacion: r.observacion?.trim() || null, updatedBy: user.id }, { transaction });
        } else {
          await CertAuditoriaRespuesta.create({ auditoriaId: a.id, itemId, respuesta: r.respuesta, observacion: r.observacion?.trim() || null, createdBy: user.id }, { transaction });
        }
      }
      await recalcularPuntaje(a, transaction);
    });
    return this.detalleAuditoria(uuid, user);
  },

  // ---------- Hallazgos ----------
  async listarHallazgos(q, user) {
    const whereA = {};
    if (q.normaUuid) whereA.normaId = await normaId(q.normaUuid);
    if (q.fincaUuid) whereA.fincaId = (await porUuid(Finca, q.fincaUuid, 'Finca no encontrada')).id;
    const where = {};
    if (q.estado) where.estado = q.estado;
    if (q.tipo) where.tipo = q.tipo;
    const filas = await CertHallazgo.findAll({
      where,
      include: [
        ...INCLUDE_HALLAZGO,
        {
          model: CertAuditoria,
          as: 'auditoria',
          required: true,
          where: aplicarScopeFinca(user, whereA),
          include: [
            { model: CertNorma, as: 'norma', attributes: NORMA },
            { model: Finca, as: 'finca', attributes: FINCA },
          ],
        },
      ],
      order: [['estado', 'ASC'], ['fechaLimite', 'ASC'], ['id', 'DESC']],
    });
    const arch = await archivosDe('hallazgo', filas.map((h) => h.id));
    const lista = filas.map((h) => hallazgoDto(h, arch.get(h.id) || []));
    return q.vencidos === 'true' ? lista.filter((h) => h.vencido) : lista;
  },
  async crearHallazgo(auditoriaUuid, d, user) {
    const a = await auditoriaAccesible(auditoriaUuid, user);
    let itemId = null;
    if (d.itemUuid) {
      const it = await CertChecklistItem.findOne({ where: { uuid: d.itemUuid, normaId: a.normaId }, paranoid: false });
      if (!it) throw ApiError.badRequest('El requisito no pertenece a la norma de la auditoría');
      itemId = it.id;
    }
    const h = await CertHallazgo.create({
      auditoriaId: a.id,
      itemId,
      tipo: d.tipo || 'MENOR',
      descripcion: d.descripcion.trim(),
      accion: d.accion?.trim() || null,
      responsableId: (await responsableId(d.responsableUuid)) ?? null,
      fechaLimite: d.fechaLimite || null,
      createdBy: user.id,
    });
    return { uuid: h.uuid };
  },
  async editarHallazgo(uuid, d, user) {
    const h = await hallazgoAccesible(uuid, user);
    const data = { updatedBy: user.id };
    for (const k of ['descripcion', 'accion']) if (d[k] !== undefined) data[k] = d[k]?.trim() || null;
    for (const k of ['tipo', 'fechaLimite']) if (d[k] !== undefined) data[k] = d[k] || null;
    const r = await responsableId(d.responsableUuid);
    if (r !== undefined) data.responsableId = r;
    if (data.descripcion === null) throw ApiError.badRequest('Describe el hallazgo');
    await h.update(data);
    return { uuid: h.uuid };
  },
  async cerrarHallazgo(uuid, { cierreObservacion }, user) {
    const h = await hallazgoAccesible(uuid, user);
    if (h.estado === 'CERRADO') throw ApiError.badRequest('El hallazgo ya está cerrado');
    await h.update({ estado: 'CERRADO', cierreObservacion: cierreObservacion?.trim() || null, cerradoPorId: user.id, cerradoEn: new Date(), updatedBy: user.id });
    return { uuid: h.uuid };
  },
  async reabrirHallazgo(uuid, user) {
    const h = await hallazgoAccesible(uuid, user);
    await h.update({ estado: 'ABIERTO', cerradoPorId: null, cerradoEn: null, updatedBy: user.id });
    return { uuid: h.uuid };
  },
  async eliminarHallazgo(uuid, user) {
    const h = await hallazgoAccesible(uuid, user);
    await h.update({ deletedBy: user.id });
    await h.destroy();
  },

  // ---------- Archivos ----------
  async entidadAccesible(entidad, uuid, user) {
    if (entidad === 'auditoria') return auditoriaAccesible(uuid, user);
    if (entidad === 'hallazgo') return hallazgoAccesible(uuid, user);
    const c = await porUuid(ENTIDADES.certificado, uuid, 'Certificado no encontrado');
    assertFincaPermitida(user, c.fincaId);
    return c;
  },
  async subirArchivos(entidad, uuid, archivos, user) {
    if (!ENTIDADES[entidad]) throw ApiError.badRequest('Tipo de archivo no válido');
    if (!archivos?.length) throw ApiError.badRequest('Adjunta al menos un archivo');
    const fila = await this.entidadAccesible(entidad, uuid, user);
    let subidos;
    try {
      subidos = await cargarArchivosCertificacion({ subcarpeta: entidad }, archivos);
    } catch (err) {
      throw ApiError.badRequest(`No se pudieron subir los archivos a Google Drive: ${err.message}`);
    }
    await CertArchivo.bulkCreate(
      subidos.archivos.map((a) => ({ entidad, entidadId: fila.id, idDrive: a.idDrive, urlDrive: a.urlDrive, nombreOriginal: a.nombreOriginal, mime: a.mime, createdBy: user.id })),
    );
    return (await archivosDe(entidad, [fila.id])).get(fila.id) || [];
  },
  async archivoAccesible(uuid, user) {
    const a = await porUuid(CertArchivo, uuid, 'Archivo no encontrado');
    const Modelo = ENTIDADES[a.entidad];
    const fila = await Modelo.findByPk(a.entidadId);
    if (!fila) throw ApiError.notFound('Archivo no encontrado');
    await this.entidadAccesible(a.entidad, fila.uuid, user);
    return a;
  },
  async descargarArchivo(uuid, user) {
    const a = await this.archivoAccesible(uuid, user);
    const r = await descargarArchivoDeDrive(a.idDrive);
    return { ...r, nombre: a.nombreOriginal, mime: a.mime || r.mimeType };
  },
  async eliminarArchivo(uuid, user) {
    const a = await this.archivoAccesible(uuid, user);
    await eliminarFotoDeDrive(a.idDrive).catch(() => {});
    await a.destroy();
  },
};

export default certificacionService;

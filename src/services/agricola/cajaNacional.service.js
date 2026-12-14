import { Op } from 'sequelize';
import { CajaNacional, RegistroCajaNacional, Finca, Semana, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { getFincaIdsPermitidas, assertFincaPermitida } from '../../utils/fincaScope.js';

const redondear2 = (n) => Math.round(Number(n) * 100) / 100;

function validarPesos({ pesoBruto, pesoNeto }) {
  if (!(Number(pesoBruto) > 0) || !(Number(pesoNeto) > 0)) throw ApiError.badRequest('El peso bruto y el peso neto deben ser mayores que 0');
  if (Number(pesoNeto) > Number(pesoBruto)) throw ApiError.badRequest('El peso neto no puede ser mayor que el peso bruto');
}

async function nombreLibre(nombre, excluirId = null) {
  const existe = await CajaNacional.findOne({ where: { nombre: nombre.trim(), ...(excluirId ? { id: { [Op.ne]: excluirId } } : {}) } });
  if (existe) throw ApiError.conflict(`Ya existe una caja nacional llamada "${nombre.trim()}"`);
}

const cajaPorUuid = async (uuid) => {
  const caja = await CajaNacional.findOne({ where: { uuid } });
  if (!caja) throw ApiError.notFound('Caja nacional no encontrada');
  return caja;
};

// Fila de un registro para la API (sin ids internos) con kilos totales calculados.
const registroDto = (r) => ({
  uuid: r.uuid,
  fecha: r.fecha,
  cantidad: r.cantidad,
  pesoBruto: Number(r.pesoBruto),
  pesoNeto: Number(r.pesoNeto),
  kgBrutos: redondear2(r.cantidad * Number(r.pesoBruto)),
  kgNetos: redondear2(r.cantidad * Number(r.pesoNeto)),
  observacion: r.observacion,
  finca: r.finca ? { uuid: r.finca.uuid, nombre: r.finca.nombre, codigo: r.finca.codigo } : null,
  semana: r.semana ? { uuid: r.semana.uuid, codigo: r.semana.codigo } : null,
  caja: r.caja ? { uuid: r.caja.uuid, nombre: r.caja.nombre } : null,
  registradoPor: r.creador ? [r.creador.nombre, r.creador.apellido].filter(Boolean).join(' ') || r.creador.email : null,
  createdAt: r.createdAt,
});

export const cajaNacionalService = {
  // ---------- Maestro ----------
  async listarCajas({ incluirInactivas = false } = {}) {
    const cajas = await CajaNacional.findAll({ where: incluirInactivas ? {} : { estado: true }, order: [['nombre', 'ASC']] });
    return cajas.map((c) => ({ uuid: c.uuid, nombre: c.nombre, pesoBruto: Number(c.pesoBruto), pesoNeto: Number(c.pesoNeto), estado: c.estado }));
  },

  async crearCaja(payload, actorId) {
    validarPesos(payload);
    await nombreLibre(payload.nombre);
    const c = await CajaNacional.create({
      nombre: payload.nombre.trim(),
      pesoBruto: payload.pesoBruto,
      pesoNeto: payload.pesoNeto,
      estado: payload.estado ?? true,
      createdBy: actorId,
    });
    return { uuid: c.uuid };
  },

  async editarCaja(uuid, payload, actorId) {
    const caja = await cajaPorUuid(uuid);
    const datos = {
      nombre: payload.nombre?.trim() ?? caja.nombre,
      pesoBruto: payload.pesoBruto ?? caja.pesoBruto,
      pesoNeto: payload.pesoNeto ?? caja.pesoNeto,
      estado: payload.estado ?? caja.estado,
    };
    validarPesos(datos);
    if (datos.nombre !== caja.nombre) await nombreLibre(datos.nombre, caja.id);
    await caja.update({ ...datos, updatedBy: actorId });
    return { uuid: caja.uuid };
  },

  async eliminarCaja(uuid, actorId) {
    const caja = await cajaPorUuid(uuid);
    const usada = await RegistroCajaNacional.count({ where: { cajaNacionalId: caja.id } });
    if (usada > 0) throw ApiError.badRequest(`La caja "${caja.nombre}" tiene ${usada} registro(s): desactívala en lugar de eliminarla`);
    await caja.update({ deletedBy: actorId });
    await caja.destroy();
  },

  // ---------- Registros ----------
  async listarRegistros(query, user) {
    const { page, limit, offset } = getPagination(query);
    const where = {};
    const permitidas = getFincaIdsPermitidas(user);
    if (permitidas !== null) where.fincaId = { [Op.in]: permitidas };
    if (query.fincaUuid) {
      const finca = await Finca.findOne({ where: { uuid: query.fincaUuid } });
      where.fincaId = finca && (permitidas === null || permitidas.includes(finca.id)) ? finca.id : -1;
    }
    if (query.fechaDesde || query.fechaHasta) {
      where.fecha = {};
      if (query.fechaDesde) where.fecha[Op.gte] = query.fechaDesde;
      if (query.fechaHasta) where.fecha[Op.lte] = query.fechaHasta;
    }
    if (query.cajaUuid) {
      const caja = await CajaNacional.findOne({ where: { uuid: query.cajaUuid }, paranoid: false });
      where.cajaNacionalId = caja ? caja.id : -1;
    }
    const include = [
      { model: Finca, as: 'finca', attributes: ['uuid', 'nombre', 'codigo'], paranoid: false },
      { model: Semana, as: 'semana', attributes: ['uuid', 'codigo'], required: false },
      { model: CajaNacional, as: 'caja', attributes: ['uuid', 'nombre'], paranoid: false },
      { model: User, as: 'creador', attributes: ['nombre', 'apellido', 'email'], required: false },
    ];
    const [{ rows, count }, totales] = await Promise.all([
      RegistroCajaNacional.findAndCountAll({ where, include, order: [['fecha', 'DESC'], ['id', 'DESC']], limit, offset, distinct: true }),
      RegistroCajaNacional.findAll({ where, attributes: ['cantidad', 'pesoBruto', 'pesoNeto'], raw: true }),
    ]);
    const resumen = totales.reduce(
      (a, r) => ({ cajas: a.cajas + r.cantidad, kgBrutos: a.kgBrutos + r.cantidad * Number(r.pesoBruto), kgNetos: a.kgNetos + r.cantidad * Number(r.pesoNeto) }),
      { cajas: 0, kgBrutos: 0, kgNetos: 0 },
    );
    return {
      items: rows.map(registroDto),
      meta: buildPaginationMeta({ page, limit, total: count }),
      totales: { cajas: resumen.cajas, kgBrutos: redondear2(resumen.kgBrutos), kgNetos: redondear2(resumen.kgNetos) },
    };
  },

  // Varias líneas (caja + cantidad) de una finca en una fecha.
  async crearRegistros(payload, actorId, user) {
    const finca = await Finca.findOne({ where: { uuid: payload.fincaUuid } });
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    assertFincaPermitida(user, finca.id);
    // Semana elegida en el formulario; si no viene, la que contiene la fecha.
    const semana = payload.semanaUuid
      ? await Semana.findOne({ where: { uuid: payload.semanaUuid } })
      : await Semana.findOne({ where: { fechaInicio: { [Op.lte]: payload.fecha }, fechaFin: { [Op.gte]: payload.fecha } } });
    if (payload.semanaUuid && !semana) throw ApiError.notFound('Semana no encontrada');
    const filas = [];
    for (const [i, l] of payload.lineas.entries()) {
      const caja = await cajaPorUuid(l.cajaUuid);
      if (!caja.estado) throw ApiError.badRequest(`Línea ${i + 1}: la caja "${caja.nombre}" está inactiva`);
      filas.push({
        fincaId: finca.id,
        semanaId: semana?.id ?? null,
        fecha: payload.fecha,
        cajaNacionalId: caja.id,
        cantidad: l.cantidad,
        pesoBruto: caja.pesoBruto,
        pesoNeto: caja.pesoNeto,
        observacion: l.observacion || payload.observacion || null,
        createdBy: actorId,
      });
    }
    const creados = await RegistroCajaNacional.bulkCreate(filas);
    return { creados: creados.length, semana: semana?.codigo ?? null };
  },

  async eliminarRegistro(uuid, actorId, user) {
    const r = await RegistroCajaNacional.findOne({ where: { uuid } });
    if (!r) throw ApiError.notFound('Registro no encontrado');
    assertFincaPermitida(user, r.fincaId);
    await r.update({ deletedBy: actorId });
    await r.destroy();
  },
};

export default cajaNacionalService;

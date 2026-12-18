import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Finca, Lote, RacimoMovimiento, Semana } from '../../database/associations.js';
import { LoteManejo } from '../../database/models/loteManejo.model.js';
import { ApiError } from '../../utils/ApiError.js';
import { assertFincaPermitida } from '../../utils/fincaScope.js';

// Lotes orgánicos. La clase de un racimo (orgánico o convencional) es la que tenía su lote en la semana de embolse de su cinta: sus
// repiques, recuses y cortes la heredan. Por eso cambiar el manejo del lote solo afecta a las cintas nuevas.
const ATTRS_SEMANA = ['id', 'uuid', 'codigo', 'fechaInicio'];
const dia = (f) => (f instanceof Date ? f.toISOString() : String(f)).slice(0, 10);
const hoyBogota = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });

async function registrosPorLote(loteIds, { transaction } = {}) {
  const filas = await LoteManejo.findAll({ where: loteIds ? { loteId: { [Op.in]: loteIds } } : {}, raw: true, transaction });
  const semanas = filas.length
    ? await Semana.findAll({ where: { id: { [Op.in]: [...new Set(filas.map((f) => f.semanaId))] } }, attributes: ATTRS_SEMANA, raw: true, transaction })
    : [];
  const porId = new Map(semanas.map((s) => [s.id, s]));
  const mapa = new Map(); // loteId -> [{ id, organico, semana }] de la más antigua a la más reciente
  for (const f of filas) {
    const semana = porId.get(f.semanaId);
    if (!semana) continue;
    if (!mapa.has(f.loteId)) mapa.set(f.loteId, []);
    mapa.get(f.loteId).push({ id: f.id, organico: Boolean(f.organico), semana });
  }
  for (const lista of mapa.values()) lista.sort((a, b) => dia(a.semana.fechaInicio).localeCompare(dia(b.semana.fechaInicio)));
  return mapa;
}

// Para los reportes: { loteIds: lotes que han sido orgánicos alguna vez, esOrganico(loteId, fechaInicio de la cinta) }.
export async function cargarClasificador(fincaIds = null) {
  const lotes = fincaIds ? await Lote.findAll({ where: { fincaId: { [Op.in]: fincaIds } }, attributes: ['id'], raw: true, paranoid: false }) : null;
  const mapa = lotes && !lotes.length ? new Map() : await registrosPorLote(lotes ? lotes.map((l) => l.id) : null);
  const loteIds = [...mapa].filter(([, lista]) => lista.some((r) => r.organico)).map(([id]) => id);
  const esOrganico = (loteId, fechaCinta) => {
    let organico = false;
    for (const r of mapa.get(loteId) || []) {
      if (dia(r.semana.fechaInicio) > dia(fechaCinta)) break;
      organico = r.organico;
    }
    return organico;
  };
  return { loteIds, esOrganico };
}

const dto = (lote, lista = []) => {
  const ultimo = lista[lista.length - 1] || null;
  return {
    loteUuid: lote.uuid,
    organico: ultimo?.organico ?? false,
    desde: ultimo ? ultimo.semana.codigo : null,
    historial: lista.map((r) => ({ organico: r.organico, desde: r.semana.codigo })),
  };
};

export const loteManejoService = {
  async listar({ fincaUuid }, user) {
    const finca = await Finca.findOne({ where: { uuid: fincaUuid } });
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    assertFincaPermitida(user, finca.id);
    const lotes = await Lote.findAll({ where: { fincaId: finca.id }, attributes: ['id', 'uuid'], raw: true });
    const mapa = lotes.length ? await registrosPorLote(lotes.map((l) => l.id)) : new Map();
    return lotes.map((l) => dto(l, mapa.get(l.id)));
  },

  // Rige desde la semana actual; si el lote ya tiene embolses con esa cinta (o una posterior, por embolse prematuro), desde la semana
  // siguiente a la última embolsada, para no cambiarles la clase a racimos ya registrados.
  async cambiar(uuid, { organico }, actorId, user) {
    const lote = await Lote.findOne({ where: { uuid } });
    if (!lote) throw ApiError.notFound('Lote no encontrado');
    assertFincaPermitida(user, lote.fincaId);

    return sequelize.transaction(async (transaction) => {
      const actuales = (await registrosPorLote([lote.id], { transaction })).get(lote.id) || [];
      if ((actuales[actuales.length - 1]?.organico ?? false) === organico) {
        throw ApiError.badRequest(`El lote ${lote.nombre} ya está como ${organico ? 'orgánico' : 'convencional'}`);
      }

      const hoy = hoyBogota();
      let desde = await Semana.findOne({ where: { fechaInicio: { [Op.lte]: hoy }, fechaFin: { [Op.gte]: hoy } }, attributes: ATTRS_SEMANA, raw: true, transaction });
      if (!desde) throw ApiError.badRequest('La semana actual no está creada en Maestros → Semanas');
      const ultimoEmbolse = await RacimoMovimiento.findOne({
        where: { loteId: lote.id, tipo: 'EMBOLSE' },
        attributes: ['id'],
        include: [{ model: Semana, as: 'semanaEmbolse', attributes: ATTRS_SEMANA, required: true }],
        order: [[{ model: Semana, as: 'semanaEmbolse' }, 'fechaInicio', 'DESC']],
        transaction,
      });
      const ultimaCinta = ultimoEmbolse?.semanaEmbolse;
      if (ultimaCinta && dia(ultimaCinta.fechaInicio) >= dia(desde.fechaInicio)) {
        desde = await Semana.findOne({
          where: { fechaInicio: { [Op.gt]: dia(ultimaCinta.fechaInicio) } },
          order: [['fechaInicio', 'ASC']],
          attributes: ATTRS_SEMANA,
          raw: true,
          transaction,
        });
        if (!desde) throw ApiError.badRequest(`No existe la semana siguiente a ${ultimaCinta.codigo}: créala en Maestros → Semanas`);
      }

      // Un cambio anterior que todavía no regía (misma semana o posterior) se reemplaza, no se acumula.
      const reemplazados = actuales.filter((r) => dia(r.semana.fechaInicio) >= dia(desde.fechaInicio));
      if (reemplazados.length) await LoteManejo.destroy({ where: { id: { [Op.in]: reemplazados.map((r) => r.id) } }, transaction });
      const vigentes = actuales.filter((r) => !reemplazados.includes(r));
      if ((vigentes[vigentes.length - 1]?.organico ?? false) !== organico) {
        await LoteManejo.create({ loteId: lote.id, organico, semanaId: desde.id, createdBy: actorId }, { transaction });
      }
      return { ...dto(lote, (await registrosPorLote([lote.id], { transaction })).get(lote.id)), rigeDesde: desde.codigo };
    });
  },
};

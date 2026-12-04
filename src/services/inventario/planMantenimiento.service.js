import { planMantenimientoRepository } from '../../repositories/inventario/planMantenimiento.repository.js';
import { Op } from 'sequelize';
import { Equipo, ChecklistPlantilla, ProgramacionMantenimiento } from '../../database/associations.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { campoDeUnidad, fijarAnticipacion, planConEstado } from './lecturaEquipo.service.js';

async function resolveEquipo(uuid) {
  const e = await Equipo.findOne({ where: { uuid } });
  if (!e) throw ApiError.notFound('Equipo no encontrado');
  return e;
}

// `plantillaUuid`: undefined = no tocar, null/'' = quitar, uuid = asignar.
async function resolvePlantillaId(uuid) {
  if (uuid === undefined) return undefined;
  if (!uuid) return null;
  const p = await ChecklistPlantilla.findOne({ where: { uuid } });
  if (!p) throw ApiError.notFound('Plantilla de checklist no encontrada');
  return p.id;
}

const hoyBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);

// Planes por días / meses: cuándo toca el próximo mantenimiento y cuánto falta. Toma la programación abierta más cercana; si no hay, cuenta desde la
// fecha del último mantenimiento (último + periodicidad); sin ninguna de las dos no se puede calcular (SIN_BASE).
async function conProximaFecha(planes) {
  const lista = Array.isArray(planes) ? planes : [planes];
  const config = await configuracionService.getMantenimientoDestinatarios();
  fijarAnticipacion(config); // para el estado de los planes por km / horas (planConEstado)
  const { diasAnticipacion } = config;
  const porFecha = lista.filter((p) => ['DIAS', 'MESES'].includes(p.periodicidadUnidad));
  if (porFecha.length === 0) return planes;
  const abiertas = await ProgramacionMantenimiento.findAll({
    where: { planId: { [Op.in]: porFecha.map((p) => p.id) }, estado: { [Op.in]: ['PENDIENTE', 'PROGRAMADA'] } },
    attributes: ['planId', 'fechaProgramada'],
    raw: true,
  });
  const hoy = hoyBogota();
  for (const p of porFecha) {
    const programada = abiertas.filter((x) => x.planId === p.id).map((x) => String(x.fechaProgramada).slice(0, 10)).sort()[0] || null;
    let proxima = programada;
    if (!proxima && p.fechaUltimo) {
      const f = new Date(`${String(p.fechaUltimo).slice(0, 10)}T12:00:00Z`);
      if (p.periodicidadUnidad === 'DIAS') f.setUTCDate(f.getUTCDate() + Number(p.periodicidadValor));
      else f.setUTCMonth(f.getUTCMonth() + Number(p.periodicidadValor));
      proxima = f.toISOString().slice(0, 10);
    }
    if (!proxima) {
      p.setDataValue('estadoFecha', 'SIN_BASE');
      continue;
    }
    const dias = diasEntre(hoy, proxima);
    p.setDataValue('proximaFecha', proxima);
    p.setDataValue('diasFaltan', dias);
    p.setDataValue('estadoFecha', dias < 0 ? 'VENCIDO' : dias <= diasAnticipacion ? 'PROXIMO' : 'AL_DIA');
  }
  return planes;
}

const MARCA_CALCULADA = 'Calculada desde el último mantenimiento';
const fechaIso = (v) => (v ? String(v).slice(0, 10) : null);

// Planes por días / meses con fecha del último mantenimiento: agenda (o corrige) la próxima programación = último + periodicidad.
async function agendarDesdeUltimo(plan, actorId) {
  if (!plan.estado || !['DIAS', 'MESES'].includes(plan.periodicidadUnidad) || !plan.fechaUltimo) return;
  const siguiente = new Date(`${fechaIso(plan.fechaUltimo)}T12:00:00`);
  if (plan.periodicidadUnidad === 'DIAS') siguiente.setDate(siguiente.getDate() + Number(plan.periodicidadValor));
  else siguiente.setMonth(siguiente.getMonth() + Number(plan.periodicidadValor));
  const fecha = siguiente.toISOString().slice(0, 10);
  const abierta = await ProgramacionMantenimiento.findOne({ where: { planId: plan.id, estado: ['PENDIENTE', 'PROGRAMADA'] } });
  if (!abierta) {
    await ProgramacionMantenimiento.create({ planId: plan.id, equipoId: plan.equipoId, fechaProgramada: fecha, estado: 'PROGRAMADA', prioridad: 'MEDIA', observaciones: `${MARCA_CALCULADA} (${fechaIso(plan.fechaUltimo)})`, createdBy: actorId });
  } else if ((abierta.observaciones || '').startsWith(MARCA_CALCULADA)) {
    await abierta.update({ fechaProgramada: fecha, observaciones: `${MARCA_CALCULADA} (${fechaIso(plan.fechaUltimo)})`, updatedBy: actorId });
  }
}

export const planMantenimientoService = {
  async list(query) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await planMantenimientoRepository.findAndCountAll({
      limit,
      offset,
      equipoUuid: query.equipoUuid,
      tipo: query.tipo,
      estado: query.estado,
      search: query.search,
    });
    await conProximaFecha(rows);
    return { items: rows.map(planConEstado), meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  async getByUuid(uuid) {
    const plan = await planMantenimientoRepository.findByUuid(uuid);
    if (!plan) throw ApiError.notFound('Plan de mantenimiento no encontrado');
    return plan;
  },

  // Igual que getByUuid pero con el estado de lectura (km / horas) para responder a la web.
  async getConEstado(uuid) {
    return planConEstado(await conProximaFecha(await this.getByUuid(uuid)));
  },

  async create(payload, actorId) {
    const equipo = await resolveEquipo(payload.equipoUuid);
    const plan = await planMantenimientoRepository.create({
      equipoId: equipo.id,
      nombre: payload.nombre,
      descripcion: payload.descripcion || null,
      tipo: payload.tipo || 'PREVENTIVO',
      periodicidadValor: payload.periodicidadValor,
      periodicidadUnidad: payload.periodicidadUnidad,
      estado: payload.estado ?? true,
      plantillaId: (await resolvePlantillaId(payload.plantillaUuid)) ?? null,
      fechaUltimo: ['DIAS', 'MESES'].includes(payload.periodicidadUnidad) ? fechaIso(payload.fechaUltimo) : null,
      // Planes por km / horas: desde dónde se cuenta (lo escrito, o la lectura actual del equipo).
      lecturaBase: campoDeUnidad(payload.periodicidadUnidad) ? payload.lecturaBase ?? Number(equipo[campoDeUnidad(payload.periodicidadUnidad)] ?? 0) : null,
      createdBy: actorId,
    });
    await agendarDesdeUltimo(plan, actorId);
    return planConEstado(await conProximaFecha(await planMantenimientoRepository.findByUuid(plan.uuid)));
  },

  async update(uuid, payload, actorId) {
    const plan = await this.getByUuid(uuid);
    let equipoId = plan.equipoId;
    if (payload.equipoUuid) {
      const equipo = await resolveEquipo(payload.equipoUuid);
      equipoId = equipo.id;
    }
    const data = {
      equipoId,
      ...(payload.nombre ? { nombre: payload.nombre } : {}),
      ...(payload.descripcion !== undefined ? { descripcion: payload.descripcion || null } : {}),
      ...(payload.tipo ? { tipo: payload.tipo } : {}),
      ...(payload.periodicidadValor !== undefined ? { periodicidadValor: payload.periodicidadValor } : {}),
      ...(payload.periodicidadUnidad ? { periodicidadUnidad: payload.periodicidadUnidad } : {}),
      ...(payload.estado !== undefined ? { estado: payload.estado } : {}),
      ...(payload.lecturaBase !== undefined ? { lecturaBase: payload.lecturaBase, avisoEstado: null } : {}),
      ...(payload.fechaUltimo !== undefined ? { fechaUltimo: fechaIso(payload.fechaUltimo) } : {}),
      ...(payload.plantillaUuid !== undefined ? { plantillaId: await resolvePlantillaId(payload.plantillaUuid) } : {}),
      updatedBy: actorId,
    };
    // Si el plan pasa a km / horas sin base, se cuenta desde la lectura actual del equipo.
    const unidadFinal = payload.periodicidadUnidad || plan.periodicidadUnidad;
    if (campoDeUnidad(unidadFinal) && payload.lecturaBase === undefined && (plan.lecturaBase === null || plan.lecturaBase === undefined)) {
      const eq = payload.equipoUuid ? await resolveEquipo(payload.equipoUuid) : await Equipo.findByPk(plan.equipoId);
      data.lecturaBase = Number(eq?.[campoDeUnidad(unidadFinal)] ?? 0);
    }
    await planMantenimientoRepository.update(plan, data);
    if (payload.fechaUltimo !== undefined || payload.periodicidadValor !== undefined || payload.periodicidadUnidad) await agendarDesdeUltimo(await this.getByUuid(uuid), actorId);
    return planConEstado(await conProximaFecha(await planMantenimientoRepository.findByUuid(uuid)));
  },

  async delete(uuid, actorId) {
    const plan = await this.getByUuid(uuid);
    await planMantenimientoRepository.softDelete(plan, actorId);
  },
};

export default planMantenimientoService;

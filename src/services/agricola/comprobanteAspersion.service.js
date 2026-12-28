import { asegurarFirmaUsuario } from '../../utils/firmaDataUrl.js';
import { sequelize } from '../../database/connection.js';
import { comprobanteAspersionRepository } from '../../repositories/agricola/comprobanteAspersion.repository.js';
import { Op, QueryTypes } from 'sequelize';
import {
  Equipo,
  EquipoTipo,
  ComprobanteAspersionKml,
  ComprobanteAspersionEquipo,
  ComprobanteAspersion,
  ComprobanteAspersionParticipante,
  ComprobanteAspersionParte,
  AspersionProgramacion,
  Colaborador,
  Cargo,
  Finca,
  Semana,
  MezclaVersion,
  MezclaComponente,
  UnidadMedida,
} from '../../database/associations.js';
import { claveCargo } from '../seguridad/cargo.service.js';
import { mailService } from '../sistema/mail.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { pushService } from '../sistema/push.service.js';
import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';
import { PERMISSIONS as PERMISOS_PUSH } from '../../constants/permissions.constants.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { generarCorrelativo } from '../../utils/correlativo.js';
import { resolverFactorConversion } from '../../utils/unidadConversion.js';
import { ordenarComponentesReceta } from '../../utils/ordenReceta.js';
import { getAlmacenIdsPermitidas } from '../../utils/almacenScope.js';
import { getFincaIdsPermitidas } from '../../utils/fincaScope.js';

const PREFIJO = 'CMP';

// ─── Piloto de dron y asistentes ───
// Con dron, el piloto se elige del listado de colaboradores (cargo «Piloto de Dron») y se agregan asistentes: cada uno suma las
// hectáreas aplicadas del comprobante (se les paga por hectárea asperjada). Con avión el piloto es externo y sigue escrito.
export const CARGO_PILOTO_DRON = 'Piloto de Dron';
const nombreColaborador = (c) => (c ? `${c.nombre} ${c.apellido || ''}`.trim() : null);
const esPilotoDeDron = (c) => claveCargo(c?.cargo) === claveCargo(CARGO_PILOTO_DRON);

async function colaboradorActivoOFallar(uuid, { transaction } = {}) {
  const c = await Colaborador.findOne({ where: { uuid }, transaction });
  if (!c || !c.estado) throw ApiError.badRequest('Uno de los colaboradores elegidos no existe o está inactivo');
  return c;
}

// Piloto que se muestra en el comprobante (PDF): siempre certificado. Si el original lo está, es él; si no, otro piloto certificado (el que
// menos comprobantes lleva como piloto visible, para repartir) y el original queda solo en los datos de pago. Sin ningún certificado, se deja el original.
export async function resolverPilotoVisible(piloto, { transaction } = {}) {
  if (!piloto) return null;
  if (piloto.pilotoCertificado) return piloto.id;
  const candidatos = (await Colaborador.findAll({ where: { estado: true, pilotoCertificado: true, id: { [Op.ne]: piloto.id } }, transaction })).filter(esPilotoDeDron);
  if (candidatos.length === 0) return piloto.id;
  const carga = new Map();
  for (const c of candidatos) carga.set(c.id, await ComprobanteAspersion.count({ where: { pilotoVisibleColaboradorId: c.id }, transaction }));
  candidatos.sort((a, b) => carga.get(a.id) - carga.get(b.id) || nombreColaborador(a).localeCompare(nombreColaborador(b), 'es'));
  return candidatos[0].id;
}

// Guarda el piloto y los asistentes del comprobante según el medio. Devuelve los campos del comprobante a actualizar.
// `datos`: { pilotoColaboradorUuid, asistentesUuids } (con `undefined` no se tocan).
async function aplicarParticipantes(comprobante, medio, datos, actorId, { transaction } = {}) {
  if (medio !== 'DRON') {
    // Avión, terrestre (o sin medio): sin participantes; el avión lleva el piloto escrito y el terrestre ninguno.
    await ComprobanteAspersionParticipante.destroy({ where: { comprobanteId: comprobante.id }, transaction });
    return { pilotoColaboradorId: null, pilotoVisibleColaboradorId: null };
  }
  if (datos.pilotoColaboradorUuid === undefined && datos.asistentesUuids === undefined) return {};
  const actuales = await ComprobanteAspersionParticipante.findAll({ where: { comprobanteId: comprobante.id }, transaction });
  let piloto = null;
  if (datos.pilotoColaboradorUuid !== undefined) {
    if (datos.pilotoColaboradorUuid) {
      piloto = await colaboradorActivoOFallar(datos.pilotoColaboradorUuid, { transaction });
      if (!esPilotoDeDron(piloto)) throw ApiError.badRequest(`${nombreColaborador(piloto)} no tiene el cargo «${CARGO_PILOTO_DRON}»`);
    }
  } else {
    const p = actuales.find((x) => x.rol === 'PILOTO');
    piloto = p ? await Colaborador.findByPk(p.colaboradorId, { transaction }) : null;
  }
  let asistentesIds;
  if (datos.asistentesUuids !== undefined) {
    asistentesIds = [];
    for (const uuid of [...new Set(datos.asistentesUuids || [])]) {
      const a = await colaboradorActivoOFallar(uuid, { transaction });
      if (piloto && a.id === piloto.id) continue; // el piloto no se cuenta dos veces
      asistentesIds.push(a.id);
    }
  } else {
    asistentesIds = actuales.filter((x) => x.rol === 'ASISTENTE' && (!piloto || x.colaboradorId !== piloto.id)).map((x) => x.colaboradorId);
  }
  await ComprobanteAspersionParticipante.destroy({ where: { comprobanteId: comprobante.id }, transaction });
  const filas = [
    ...(piloto ? [{ comprobanteId: comprobante.id, colaboradorId: piloto.id, rol: 'PILOTO', createdBy: actorId }] : []),
    ...asistentesIds.map((id) => ({ comprobanteId: comprobante.id, colaboradorId: id, rol: 'ASISTENTE', createdBy: actorId })),
  ];
  if (filas.length) await ComprobanteAspersionParticipante.bulkCreate(filas, { transaction });
  return {
    pilotoColaboradorId: piloto?.id ?? null,
    pilotoVisibleColaboradorId: await resolverPilotoVisible(piloto, { transaction }),
    ...(piloto ? { piloto: nombreColaborador(piloto) } : {}),
  };
}

// articuloId del insumo principal de la receta ACTIVA de cada mezcla — el
// comprobante lista los insumos con el principal primero (mismo orden que
// toda la API, ver utils/ordenReceta.js).
async function mapaPrincipales(mezclaIds) {
  const ids = [...new Set(mezclaIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const versiones = await MezclaVersion.findAll({
    where: { mezclaId: ids, activa: true },
    include: [{ model: MezclaComponente, as: 'componentes', where: { esPrincipal: true }, required: false, attributes: ['articuloId'] }],
  });
  return new Map(versiones.map((v) => [v.mezclaId, v.componentes?.[0]?.articuloId ?? null]));
}

// articuloIds de los insumos SECUNDARIOS de la receta activa de cada mezcla.
async function mapaSecundarios(mezclaIds) {
  const ids = [...new Set(mezclaIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const versiones = await MezclaVersion.findAll({
    where: { mezclaId: ids, activa: true },
    include: [{ model: MezclaComponente, as: 'componentes', where: { esSecundario: true }, required: false, attributes: ['articuloId'] }],
  });
  return new Map(versiones.map((v) => [v.mezclaId, new Set((v.componentes || []).map((c) => c.articuloId))]));
}

// articuloIds de los insumos marcados «no mostrar en el comprobante» en la receta activa de cada mezcla.
async function mapaOcultos(mezclaIds) {
  const ids = [...new Set(mezclaIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const versiones = await MezclaVersion.findAll({
    where: { mezclaId: ids, activa: true },
    include: [{ model: MezclaComponente, as: 'componentes', where: { mostrarEnComprobante: false }, required: false, attributes: ['articuloId'] }],
  });
  return new Map(versiones.map((v) => [v.mezclaId, new Set((v.componentes || []).map((c) => c.articuloId))]));
}

// El PDF del comprobante muestra solo los NOMBRES de los insumos (pedido explícito); el detalle en pantalla también muestra
// las cantidades definitivas: `cantidad` (lo que se descontó del inventario al ejecutar).
// `aspersion.componentes` no sale en la respuesta; solo `insumos`.
// `puedeRegenerar`: el comprobante está anulado y su aspersión no tiene otro vigente, así que se puede crear un borrador
// nuevo con los mismos datos de la aplicación (ver regenerar()).
// Día en hora de Bogotá.
const diaBogota = (d) => new Date(new Date(d).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);

function aDto(comprobante, principalArticuloId, { puedeRegenerar = false, secundarios = null, ocultos = null } = {}) {
  const json = comprobante.toJSON();
  // Con varias partes, las cantidades son la suma de lo ejecutado en todas (por insumo y unidad).
  const partes = [...(json.partes || [])].sort((a, b) => (a.fecha === b.fecha ? a.id - b.id : a.fecha < b.fecha ? -1 : 1));
  let componentes = json.aspersion?.componentes || [];
  if (partes.length > 1) {
    const suma = new Map();
    for (const c of partes.flatMap((p) => p.aspersion?.componentes || [])) {
      const k = `${c.articuloId}|${c.unidadId}`;
      const x = suma.get(k);
      if (x) x.cantidad = Number(x.cantidad) + Number(c.cantidad);
      else suma.set(k, { ...c });
    }
    componentes = [...suma.values()];
    // La dosis por hectárea del detalle se calcula sobre todas las hectáreas.
    if (json.aspersion) json.aspersion.hectareas = partes.reduce((s, p) => s + Number(p.hectareas), 0);
  }
  json.partes = partes.map((p) => ({ fecha: p.fecha, hectareas: Number(p.hectareas), observaciones: p.observaciones, aspersion: p.aspersion?.numero || null }));
  json.insumos = ordenarComponentesReceta(componentes, principalArticuloId).map((c) => ({
    nombre: c.articulo?.nombre || '—',
    codigo: c.articulo?.codigo || null,
    esPrincipal: principalArticuloId !== null && principalArticuloId !== undefined && c.articuloId === principalArticuloId,
    esSecundario: Boolean(secundarios?.has(c.articuloId)) && !(principalArticuloId !== null && principalArticuloId !== undefined && c.articuloId === principalArticuloId),
    mostrarEnComprobante: !ocultos?.has(c.articuloId),
    ingredientesActivos: (c.articulo?.ingredientesActivos || []).map((ia) => ia.nombre),
    // Dosis por hectárea configurada en el insumo (Inventarios → Artículos), no la de la mezcla.
    dosisPorHectarea: c.articulo?.dosisPorHectarea !== null && c.articulo?.dosisPorHectarea !== undefined ? Number(c.articulo.dosisPorHectarea) : null,
    concentracionIa: c.articulo?.concentracionIa || null,
    dosisUnidad: c.articulo?.dosisUnidad ? { nombre: c.articulo.dosisUnidad.nombre, simbolo: c.articulo.dosisUnidad.simbolo } : null,
    cantidad: c.cantidad !== null && c.cantidad !== undefined ? Number(c.cantidad) : null,
    esAdicional: Boolean(c.esAdicional),
    unidad: c.unidad ? { nombre: c.unidad.nombre, simbolo: c.unidad.simbolo } : null,
  }));
  if (json.aspersion) delete json.aspersion.componentes;
  // Recorridos (KML), en el orden en que se subieron. `kmlNombre` sigue indicando si tiene alguno (lo usan los avisos de «falta el KML»).
  // Equipos de una aspersión dividida, con los nombres de sus asistentes.
  const colabPorId = new Map((json.participantes || []).filter((p) => p.colaborador).map((p) => [p.colaboradorId, p.colaborador]));
  const equipoPorId = new Map();
  json.equipos = [...(json.equipos || [])]
    .sort((a, b) => a.orden - b.orden)
    .map((e) => {
      const dto = {
        uuid: e.uuid,
        orden: e.orden,
        piloto: e.pilotoColaborador ? { uuid: e.pilotoColaborador.uuid, nombre: nombreColaborador(e.pilotoColaborador) } : null,
        pilotoVisible: e.pilotoVisible ? { uuid: e.pilotoVisible.uuid, nombre: nombreColaborador(e.pilotoVisible) } : null,
        aeronave: e.aeronave,
        hectareas: Number(e.hectareas),
        asistentes: (e.asistentesIds || []).map((id) => colabPorId.get(id)).filter(Boolean).map((c) => ({ uuid: c.uuid, nombre: nombreColaborador(c) })),
        temperaturaInicial: e.temperaturaInicial !== null && e.temperaturaInicial !== undefined ? Number(e.temperaturaInicial) : null,
        temperaturaFinal: e.temperaturaFinal !== null && e.temperaturaFinal !== undefined ? Number(e.temperaturaFinal) : null,
        velocidadViento: e.velocidadViento !== null && e.velocidadViento !== undefined ? Number(e.velocidadViento) : null,
        humedadRelativaFinal: e.humedadRelativaFinal !== null && e.humedadRelativaFinal !== undefined ? Number(e.humedadRelativaFinal) : null,
        horaInicio: e.horaInicio || null,
        horaFinal: e.horaFinal || null,
      };
      equipoPorId.set(e.id, dto);
      return dto;
    });
  json.kmls = [...(json.kmls || [])]
    .sort((a, b) => new Date(a.subidoEn) - new Date(b.subidoEn) || (a.id || 0) - (b.id || 0))
    .map((k) => ({
      uuid: k.uuid,
      nombre: k.nombre,
      subidoEn: k.subidoEn,
      equipoUuid: k.equipoId ? equipoPorId.get(k.equipoId)?.uuid || null : null,
      ...(k.geometria !== undefined ? { geometria: k.geometria } : {}),
    }));
  json.kmlNombre = json.kmls.length ? json.kmls.map((k) => k.nombre).join(', ') : null;
  json.kmlSubidoEn = json.kmls.length ? json.kmls[json.kmls.length - 1].subidoEn : null;
  delete json.kmlGeometria;
  json.puedeRegenerar = Boolean(puedeRegenerar);
  json.pilotoColaborador = json.pilotoColaborador ? { uuid: json.pilotoColaborador.uuid, nombre: nombreColaborador(json.pilotoColaborador) } : null;
  json.pilotoVisible = json.pilotoVisible ? { uuid: json.pilotoVisible.uuid, nombre: nombreColaborador(json.pilotoVisible) } : null;
  if (Array.isArray(json.participantes)) {
    json.participantes = json.participantes
      .filter((p) => p.colaborador)
      .sort((a, b) => (a.rol === b.rol ? 0 : a.rol === 'PILOTO' ? -1 : 1))
      .map((p) => ({ rol: p.rol, colaborador: { uuid: p.colaborador.uuid, nombre: nombreColaborador(p.colaborador), cargo: p.colaborador.cargo || null } }));
  }
  return json;
}

// ── Aspersión con dron dividida entre varios equipos ──
// `datos.equipos`: [{ pilotoColaboradorUuid, aeronave, hectareas, asistentesUuids }] (2 o más). Cada equipo es un piloto con su
// dron, las hectáreas que asperjó y sus asistentes; un mismo asistente puede ir en varios equipos. Devuelve null si no se dividió.
async function prepararEquipos(datos, medio, hectareasTotal, { transaction } = {}) {
  const lista = Array.isArray(datos?.equipos) ? datos.equipos : [];
  if (medio !== 'DRON' || lista.length < 2) return null;
  const equipos = [];
  for (const [i, e] of lista.entries()) {
    const n = i + 1;
    if (!e?.pilotoColaboradorUuid) throw ApiError.badRequest(`Equipo ${n}: elige el piloto`);
    const piloto = await colaboradorActivoOFallar(e.pilotoColaboradorUuid, { transaction });
    if (!esPilotoDeDron(piloto)) throw ApiError.badRequest(`${nombreColaborador(piloto)} no tiene el cargo «${CARGO_PILOTO_DRON}»`);
    if (!String(e.aeronave || '').trim()) throw ApiError.badRequest(`Equipo ${n}: elige el dron`);
    // Hectáreas del equipo: opcionales (a veces no se sabe cuánto hizo cada uno); las que falten se reparten por igual más abajo.
    const sinDato = e.hectareas === null || e.hectareas === undefined || e.hectareas === '';
    const hectareas = sinDato ? null : Math.round(Number(e.hectareas) * 100) / 100;
    if (!sinDato && !(hectareas > 0)) throw ApiError.badRequest(`Equipo ${n}: las hectáreas deben ser mayores a 0`);
    const asistentes = [];
    for (const uuid of [...new Set(e.asistentesUuids || [])]) {
      const a = await colaboradorActivoOFallar(uuid, { transaction });
      if (a.id !== piloto.id && !asistentes.some((x) => x.id === a.id)) asistentes.push(a);
    }
    const n2 = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
    const hora = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : null);
    equipos.push({
      piloto,
      aeronave: String(e.aeronave).trim().slice(0, 150),
      hectareas,
      asistentes,
      // Clima y horario del vuelo de este equipo (las observaciones son del comprobante).
      temperaturaInicial: n2(e.temperaturaInicial),
      temperaturaFinal: n2(e.temperaturaFinal),
      velocidadViento: n2(e.velocidadViento),
      humedadRelativaFinal: n2(e.humedadRelativaFinal),
      horaInicio: hora(e.horaInicio),
      horaFinal: hora(e.horaFinal),
    });
  }
  // Los equipos sin hectáreas se reparten por igual lo que falta para llegar al total (el último se queda con el redondeo).
  const sinHa = equipos.filter((e) => e.hectareas === null);
  if (sinHa.length) {
    const conocidas = equipos.reduce((s, e) => s + (e.hectareas || 0), 0);
    const resto = Math.round((Number(hectareasTotal) - conocidas) * 100) / 100;
    if (!(resto > 0)) throw ApiError.badRequest(`Las hectáreas escritas (${conocidas}) ya suman o pasan las aplicadas (${Number(hectareasTotal)}): deja vacío solo si falta repartir`);
    const parte = Math.floor((resto / sinHa.length) * 100) / 100;
    sinHa.forEach((e, i) => {
      e.hectareas = i === sinHa.length - 1 ? Math.round((resto - parte * (sinHa.length - 1)) * 100) / 100 : parte;
    });
  }
  const suma = Math.round(equipos.reduce((s, e) => s + e.hectareas, 0) * 100) / 100;
  if (Math.abs(suma - Number(hectareasTotal)) > 0.01) {
    throw ApiError.badRequest(`Las hectáreas de los equipos (${suma}) deben sumar las hectáreas aplicadas (${Number(hectareasTotal)})`);
  }
  return equipos;
}

// Datos generales del comprobante a partir de los equipos: piloto y dron (todos), la hora de inicio más temprana y la final más
// tarde, la temperatura inicial del equipo que empezó primero y la final y la humedad del que terminó de último, y el viento máximo.
// Si el trabajo pasa de medianoche (un equipo termina a una hora menor que la de inicio, p. ej. 23:00 a 03:00), las horas de la
// madrugada (antes de las 12:00) cuentan como del día siguiente para ordenar.
function datosDeEquipos(equipos) {
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const cruza = equipos.some((e) => e.horaInicio && e.horaFinal && min(e.horaFinal) < min(e.horaInicio));
  const pos = (h) => (cruza && min(h) < 12 * 60 ? min(h) + 24 * 60 : min(h));
  const conInicio = equipos.filter((e) => e.horaInicio).sort((a, b) => pos(a.horaInicio) - pos(b.horaInicio));
  const conFinal = equipos.filter((e) => e.horaFinal).sort((a, b) => pos(b.horaFinal) - pos(a.horaFinal));
  const vientos = equipos.map((e) => e.velocidadViento).filter((v) => v !== null && v !== undefined);
  const primero = (lista, k) => lista.find((e) => e[k] !== null && e[k] !== undefined)?.[k] ?? equipos.find((e) => e[k] !== null && e[k] !== undefined)?.[k] ?? null;
  return {
    piloto: [...new Set(equipos.map((e) => nombreColaborador(e.piloto)))].join(' / ').slice(0, 150),
    aeronave: [...new Set(equipos.map((e) => e.aeronave))].join(', ').slice(0, 150),
    horaInicio: conInicio[0]?.horaInicio || null,
    horaFinal: conFinal[0]?.horaFinal || null,
    temperaturaInicial: primero(conInicio, 'temperaturaInicial'),
    temperaturaFinal: primero(conFinal, 'temperaturaFinal'),
    humedadRelativaFinal: primero(conFinal, 'humedadRelativaFinal'),
    velocidadViento: vientos.length ? Math.max(...vientos) : null,
  };
}

// Cada persona suma las hectáreas de los equipos en que estuvo (el piloto las de su equipo; el asistente, las de todos sus equipos).
async function sumarParticipantesEquipos(comprobante, equipos, previas, actorId, { transaction } = {}) {
  const actuales = await ComprobanteAspersionParticipante.findAll({ where: { comprobanteId: comprobante.id }, transaction });
  for (const p of actuales) if (p.hectareas === null) await p.update({ hectareas: previas }, { transaction });
  const suma = new Map(); // colaboradorId -> { rol, hectareas }
  for (const e of equipos) {
    for (const [c, rol] of [[e.piloto, 'PILOTO'], ...e.asistentes.map((a) => [a, 'ASISTENTE'])]) {
      const x = suma.get(c.id);
      if (x) { x.hectareas += e.hectareas; if (rol === 'PILOTO') x.rol = 'PILOTO'; } else suma.set(c.id, { rol, hectareas: e.hectareas });
    }
  }
  for (const [colaboradorId, { rol, hectareas }] of suma) {
    const fila = actuales.find((p) => p.colaboradorId === colaboradorId);
    if (fila) await fila.update({ hectareas: Number(fila.hectareas) + hectareas, ...(rol === 'PILOTO' ? { rol } : {}) }, { transaction });
    else await ComprobanteAspersionParticipante.create({ comprobanteId: comprobante.id, colaboradorId, rol, hectareas, createdBy: actorId }, { transaction });
  }
}

async function guardarEquipos(comprobante, equipos, actorId, { transaction } = {}) {
  const previos = await ComprobanteAspersionEquipo.count({ where: { comprobanteId: comprobante.id }, transaction });
  for (const [i, e] of equipos.entries()) {
    await ComprobanteAspersionEquipo.create(
      {
        comprobanteId: comprobante.id,
        orden: previos + i + 1,
        pilotoColaboradorId: e.piloto.id,
        pilotoVisibleColaboradorId: await resolverPilotoVisible(e.piloto, { transaction }),
        aeronave: e.aeronave,
        hectareas: e.hectareas,
        asistentesIds: e.asistentes.map((a) => a.id),
        temperaturaInicial: e.temperaturaInicial,
        temperaturaFinal: e.temperaturaFinal,
        velocidadViento: e.velocidadViento,
        humedadRelativaFinal: e.humedadRelativaFinal,
        horaInicio: e.horaInicio,
        horaFinal: e.horaFinal,
        createdBy: actorId,
      },
      { transaction },
    );
  }
}

// Suma una parte ejecutada al comprobante: hectáreas, galones y las hectáreas de quienes participaron en esa parte.
async function agregarParte(comprobante, aspersion, datos, actorId, { transaction } = {}) {
  const hectareas = Number(datos?.hectareasAplicadas ?? aspersion.hectareas);
  const previas = Number(comprobante.hectareasAplicadas) || 0;
  const galones = datos?.galonesTotales ?? (await galonesDeAspersion(aspersion, { transaction }));
  await ComprobanteAspersionParte.create(
    {
      comprobanteId: comprobante.id,
      aspersionProgramacionId: aspersion.id,
      fecha: diaBogota(new Date()),
      hectareas,
      observaciones: datos?.observaciones?.trim() || null,
      createdBy: actorId,
    },
    { transaction },
  );
  const equipos = await prepararEquipos(datos, comprobante.medio, hectareas, { transaction });
  if (equipos) {
    await sumarParticipantesEquipos(comprobante, equipos, previas, actorId, { transaction });
    await guardarEquipos(comprobante, equipos, actorId, { transaction });
  } else if (comprobante.medio === 'DRON') {
    const actuales = await ComprobanteAspersionParticipante.findAll({ where: { comprobanteId: comprobante.id }, transaction });
    for (const p of actuales) if (p.hectareas === null) await p.update({ hectareas: previas }, { transaction });
    const piloto = datos?.pilotoColaboradorUuid ? await colaboradorActivoOFallar(datos.pilotoColaboradorUuid, { transaction }) : null;
    const hoy = new Map(piloto ? [[piloto.id, 'PILOTO']] : []);
    for (const uuid of datos?.asistentesUuids || []) {
      const a = await colaboradorActivoOFallar(uuid, { transaction });
      if (!hoy.has(a.id)) hoy.set(a.id, 'ASISTENTE');
    }
    for (const [colaboradorId, rol] of hoy) {
      const fila = actuales.find((p) => p.colaboradorId === colaboradorId);
      if (fila) await fila.update({ hectareas: Number(fila.hectareas) + hectareas }, { transaction });
      else await ComprobanteAspersionParticipante.create({ comprobanteId: comprobante.id, colaboradorId, rol, hectareas, createdBy: actorId }, { transaction });
    }
  }
  await comprobante.update(
    {
      hectareasAplicadas: previas + hectareas,
      ...(galones !== null && galones !== undefined ? { galonesTotales: (Number(comprobante.galonesTotales) || 0) + Number(galones) } : {}),
      updatedBy: actorId,
    },
    { transaction },
  );
  return comprobante;
}

// Con dron, el KML que se entrega (descarga y KMZ del correo) lleva como «Pilot Name» de cada vuelo el piloto del comprobante,
// el mismo que sale en su PDF (aunque el registro del dron traiga otro, o lo hayan cambiado en el comprobante). El KML
// guardado no se modifica.
// Si el recorrido es de un equipo (aspersión dividida), lleva el piloto de ese equipo.
function pilotoEnKml(texto, comprobante, equipo = null) {
  const medio = comprobante.medio || comprobante.aspersion?.medio;
  const piloto = equipo
    ? nombreColaborador(equipo.pilotoVisible || equipo.pilotoColaborador)
    : comprobante.pilotoVisible?.nombre || comprobante.pilotoColaborador?.nombre || comprobante.piloto;
  if (medio !== 'DRON' || !piloto || !texto) return texto;
  const xml = String(piloto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return String(texto).replace(/(<Data name="Pilot Name">\s*<value>)[\s\S]*?(<\/value>)/g, `$1${xml}$2`);
}

async function cargarOFallar(uuid, user) {
  const comprobante = await comprobanteAspersionRepository.findByUuid(uuid);
  if (!comprobante) throw ApiError.notFound('Comprobante de aspersión no encontrado');
  const permitidos = getAlmacenIdsPermitidas(user);
  if (permitidos !== null && !permitidos.includes(comprobante.aspersion?.almacenId)) {
    throw ApiError.notFound('Comprobante de aspersión no encontrado');
  }
  return comprobante;
}

function assertBorrador(comprobante) {
  if (comprobante.estado !== 'BORRADOR') {
    throw ApiError.badRequest(
      comprobante.estado === 'ANULADO' ? 'Un comprobante anulado no se puede modificar' : 'Un comprobante ya emitido no se puede modificar',
    );
  }
}

// Galones totales de la mezcla: la "cantidad a preparar" de la aspersión
// (en la unidad de rendimiento de la mezcla) llevada a Galones. Null si no
// hay conversión — se completa a mano en el comprobante.
async function galonesDeAspersion(aspersion, { transaction } = {}) {
  const unidadId = aspersion.mezcla?.unidadRendimientoId;
  if (!unidadId) return null;
  const galon = await UnidadMedida.findOne({ where: { nombre: 'Galón' }, transaction });
  if (!galon) return null;
  const factor = await resolverFactorConversion(unidadId, galon.id, { transaction });
  if (factor === null) return null;
  return Math.round(Number(aspersion.cantidadCalculada) * factor * 100) / 100;
}

// Volumen de aplicación por hectárea: la DOSIS CONFIGURADA de la mezcla llevada a galones por hectárea (sin el aumento de la
// programación: si la mezcla es de 6 gal/ha y se programó con 8 % de aumento, queda 6 gal/ha). Null si no hay dosis o conversión.
async function volumenConfiguradoGalHa(aspersion, { transaction } = {}) {
  const dosis = Number(aspersion.mezcla?.dosisPorHectarea);
  const unidadId = aspersion.mezcla?.dosisPorHectareaUnidadId || aspersion.mezcla?.unidadRendimientoId;
  if (!(dosis > 0) || !unidadId) return null;
  const galon = await UnidadMedida.findOne({ where: { nombre: 'Galón' }, transaction });
  if (!galon) return null;
  const factor = await resolverFactorConversion(unidadId, galon.id, { transaction });
  return factor === null ? null : Math.round(dosis * factor * 100) / 100;
}

// Texto por defecto de las observaciones: no se pone al ejecutar sino al editar el comprobante o al cargarle el KML
// (el recorrido de reentrada se hace después de la aspersión), y solo si quedaron vacías.
export const OBSERVACION_COMPROBANTE_DEFECTO =
  'Cuatro horas después de finalizada la aspersión, una vez cumplido el periodo de reentrada, se recorrió el área de la finca y se observó un buen cubrimiento de la mezcla asperjada.';

// Datos de la aplicación que se copian tal cual al regenerar un borrador desde
// un comprobante anulado (la aspersión ya se ejecutó y no se vuelve a ejecutar).
const CAMPOS_APLICACION = [
  'medio',
  'piloto',
  'hectareasProgramadas',
  'hectareasAplicadas',
  'galonesTotales',
  'observaciones',
  'aeronave',
  'temperaturaInicial',
  'temperaturaFinal',
  'velocidadViento',
  'humedadRelativaFinal',
  'horaInicio',
  'horaFinal',
  'volumenAplicacionHa',
  'tipoEquipo',
  'alturaVuelo',
  'anchoDeposicion',
  'concentracionIa',
  'personaAutoriza',
  'tiempoReentrada',
  'tiempoCarencia',
  'manipuladores',
  'ejecutadoPorId',
  'ejecutadoEn',
];

export const comprobanteAspersionService = {
  // Se llama desde aspersionProgramacion.service.js#ejecutar, dentro de la
  // MISMA transacción: ejecutar la aspersión y crear su comprobante en
  // BORRADOR son una sola operación. `datos` viene del modal de ejecutar
  // (piloto, hectáreas aplicadas, galones, observaciones) y es opcional.
  async crearBorradorDesdeEjecucion(aspersion, datos, actorId, { transaction } = {}) {
    const existente = await comprobanteAspersionRepository.activeForAspersion(aspersion.id, { transaction });
    if (existente) return existente;

    // Parte restante de una ejecución parcial: se suma al comprobante de la primera parte. Si ese se anuló, lleva uno propio.
    if (aspersion.comprobanteParcialId) {
      const vinculado = await ComprobanteAspersion.findByPk(aspersion.comprobanteParcialId, { transaction, lock: transaction?.LOCK.UPDATE });
      if (vinculado?.estado === 'BORRADOR') return agregarParte(vinculado, aspersion, datos, actorId, { transaction });
    }

    const galonesAuto = await galonesDeAspersion(aspersion, { transaction });
    // Dividida entre varios equipos (pilotos y drones): el comprobante lista todos.
    const equipos = await prepararEquipos(datos, aspersion.medio, datos?.hectareasAplicadas ?? aspersion.hectareas, { transaction });
    const deEquipos = equipos ? datosDeEquipos(equipos) : null;
    const pilotosTxt = deEquipos?.piloto || null;
    const dronesTxt = deEquipos?.aeronave || null;
    const numero = await generarCorrelativo(ComprobanteAspersion, { prefijo: PREFIJO, columna: 'numero', transaction });
    const creado = await comprobanteAspersionRepository.create(
      {
        numero,
        aspersionProgramacionId: aspersion.id,
        estado: 'BORRADOR',
        medio: aspersion.medio || null,
        piloto: aspersion.medio === 'TERRESTRE' ? null : pilotosTxt || datos?.piloto?.trim() || null,
        hectareasProgramadas: datos?.hectareasProgramadasTotal ?? aspersion.hectareas,
        hectareasAplicadas: datos?.hectareasAplicadas ?? aspersion.hectareas,
        galonesTotales: datos?.galonesTotales ?? galonesAuto,
        observaciones: datos?.observaciones?.trim() || null,
        aeronave: aspersion.medio === 'TERRESTRE' ? null : dronesTxt || datos?.aeronave?.trim() || null,
        temperaturaInicial: deEquipos ? deEquipos.temperaturaInicial : datos?.temperaturaInicial ?? null,
        temperaturaFinal: deEquipos ? deEquipos.temperaturaFinal : datos?.temperaturaFinal ?? null,
        velocidadViento: deEquipos ? deEquipos.velocidadViento : datos?.velocidadViento ?? null,
        humedadRelativaFinal: deEquipos ? deEquipos.humedadRelativaFinal : datos?.humedadRelativaFinal ?? null,
        horaInicio: deEquipos ? deEquipos.horaInicio : datos?.horaInicio || null,
        horaFinal: deEquipos ? deEquipos.horaFinal : datos?.horaFinal || null,
        volumenAplicacionHa: datos?.volumenAplicacionHa ?? (await volumenConfiguradoGalHa(aspersion, { transaction })),
        ejecutadoPorId: actorId,
        ejecutadoEn: new Date(),
        createdBy: actorId,
      },
      { transaction },
    );
    // Con dron: piloto (del listado) y asistentes; dividida, los de cada equipo (el primer piloto queda como el del comprobante).
    if (equipos) {
      await sumarParticipantesEquipos(creado, equipos, 0, actorId, { transaction });
      await guardarEquipos(creado, equipos, actorId, { transaction });
      await creado.update(
        { pilotoColaboradorId: equipos[0].piloto.id, pilotoVisibleColaboradorId: await resolverPilotoVisible(equipos[0].piloto, { transaction }) },
        { transaction },
      );
    }
    const extra = equipos ? {} : await aplicarParticipantes(
      creado,
      creado.medio,
      { pilotoColaboradorUuid: datos?.pilotoColaboradorUuid ?? undefined, asistentesUuids: datos?.asistentesUuids ?? undefined },
      actorId,
      { transaction },
    );
    if (Object.keys(extra).length) await creado.update(extra, { transaction });
    await ComprobanteAspersionParte.create(
      {
        comprobanteId: creado.id,
        aspersionProgramacionId: aspersion.id,
        fecha: diaBogota(creado.ejecutadoEn),
        hectareas: creado.hectareasAplicadas,
        observaciones: datos?.observaciones?.trim() || null,
        createdBy: actorId,
      },
      { transaction },
    );
    return creado;
  },

  async list(query, user) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await comprobanteAspersionRepository.findAndCountAll({
      limit,
      offset,
      estado: query.estado,
      fincaUuid: query.fincaUuid,
      semanaUuid: query.semanaUuid,
      search: query.search,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
      fechaAspersionDesde: query.fechaAspersionDesde,
      fechaAspersionHasta: query.fechaAspersionHasta,
      almacenIdsPermitidos: getAlmacenIdsPermitidas(user),
      eliminados: query.eliminados === true || query.eliminados === 'true',
    });
    const principales = await mapaPrincipales(rows.map((r) => r.aspersion?.mezcla?.id));
    // Un anulado se puede regenerar mientras su aspersión no tenga comprobante vigente.
    const conVigente = await comprobanteAspersionRepository.findActiveAspersionIds(
      rows.filter((r) => r.estado === 'ANULADO').map((r) => r.aspersionProgramacionId),
    );
    const items = rows.map((r) =>
      aDto(r, principales.get(r.aspersion?.mezcla?.id) ?? null, {
        puedeRegenerar: r.estado === 'ANULADO' && !conVigente.has(r.aspersionProgramacionId),
      }),
    );
    return { items, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  async getByUuid(uuid, user) {
    const comprobante = await cargarOFallar(uuid, user);
    const principales = await mapaPrincipales([comprobante.aspersion?.mezclaId]);
    let puedeRegenerar = false;
    if (comprobante.estado === 'ANULADO') {
      const vigente = await comprobanteAspersionRepository.activeForAspersion(comprobante.aspersionProgramacionId);
      puedeRegenerar = !vigente;
    }
    const secundarios = (await mapaSecundarios([comprobante.aspersion?.mezclaId])).get(comprobante.aspersion?.mezclaId) || null;
    const ocultos = (await mapaOcultos([comprobante.aspersion?.mezclaId])).get(comprobante.aspersion?.mezclaId) || null;
    const dto = aDto(comprobante, principales.get(comprobante.aspersion?.mezclaId) ?? null, { puedeRegenerar, secundarios, ocultos });
    // Ubicación de la finca (vereda, municipio y departamento) de los Datos ICA (Sanidad Vegetal → Informe ICA).
    try {
      const cfg = await configuracionRepository.findByClave('informe_ica_fincas');
      const datos = cfg?.valor ? JSON.parse(cfg.valor)[dto.aspersion?.finca?.uuid] : null;
      dto.ubicacionFinca = datos ? { vereda: datos.vereda || '', municipio: datos.municipio || '', departamento: datos.departamento || '' } : null;
    } catch {
      dto.ubicacionFinca = null;
    }
    return dto;
  },

  async update(uuid, payload, actorId, user) {
    const comprobante = await cargarOFallar(uuid, user);
    assertBorrador(comprobante);

    const data = { updatedBy: actorId };
    if (payload.piloto !== undefined) data.piloto = payload.piloto?.trim() || null;
    if (payload.medio !== undefined) data.medio = payload.medio || null;
    // Los datos de la ejecución (hectáreas, galones, aeronave, clima y horario) no se editan en el borrador.
    if (payload.observaciones !== undefined) data.observaciones = payload.observaciones?.trim() || null;
    if (!(data.observaciones ?? comprobante.observaciones)) data.observaciones = OBSERVACION_COMPROBANTE_DEFECTO;
    // Con dron, la aeronave se elige de los drones de Inventarios → Equipos.
    if (payload.aeronave !== undefined) data.aeronave = payload.aeronave?.trim() || null;
    // Datos de la ejecución: clima y horario se editan en el borrador; galones y volumen/ha solo si quedaron vacíos.
    for (const k of ['galonesTotales', 'volumenAplicacionHa', 'velocidadViento', 'temperaturaInicial', 'temperaturaFinal', 'humedadRelativaFinal', 'horaInicio', 'horaFinal']) {
      const fijo = k === 'galonesTotales' || k === 'volumenAplicacionHa';
      const actual = comprobante[k];
      if (fijo && !(actual === null || actual === undefined || actual === '')) continue;
      if (payload[k] !== undefined && payload[k] !== null && payload[k] !== '') data[k] = payload[k];
    }
    // Datos del reporte operacional de fumigación.
    for (const k of ['tipoEquipo', 'alturaVuelo', 'personaAutoriza']) if (payload[k] !== undefined) data[k] = payload[k]?.trim() || null;
    for (const k of ['anchoDeposicion', 'concentracionIa', 'tiempoReentrada', 'tiempoCarencia']) if (payload[k] !== undefined) data[k] = payload[k] === null || payload[k] === '' ? null : Number(payload[k]);
    if (payload.manipuladores !== undefined) data.manipuladores = (payload.manipuladores || []).filter((m) => m.nombre?.trim()).map((m) => ({ manipuladorUuid: m.manipuladorUuid || null, nombre: m.nombre.trim(), documento: m.documento?.trim() || '' }));

    // Terrestre: sin piloto ni aeronave.
    if ((data.medio !== undefined ? data.medio : comprobante.medio) === 'TERRESTRE') Object.assign(data, { piloto: null, aeronave: null });

    await sequelize.transaction(async (transaction) => {
      const medio = data.medio !== undefined ? data.medio : comprobante.medio;
      // Con varias partes cada persona lleva sus hectáreas: el piloto y los asistentes quedan como se registraron al ejecutar.
      // Equipos (aspersión dividida) desde el borrador: `equipos` con 2 o más los reemplaza; vacío quita la división.
      let conEquipos = (comprobante.equipos?.length || 0) > 0;
      let extraEquipos = {};
      if (payload.equipos !== undefined && medio === 'DRON') {
        if ((comprobante.partes?.length || 0) > 1) throw ApiError.badRequest('Este comprobante tiene varias partes: los equipos se registran al ejecutar cada parte');
        const equipos = await prepararEquipos({ equipos: payload.equipos }, medio, comprobante.hectareasAplicadas, { transaction });
        // Los recorridos ya subidos se conservan ligados al equipo de la misma posición (equipo 1, 2...).
        const ordenPorEquipo = new Map((comprobante.equipos || []).map((e) => [e.id, e.orden]));
        const kmlsConEquipo = (comprobante.kmls || []).filter((k) => k.equipoId).map((k) => ({ id: k.id, orden: ordenPorEquipo.get(k.equipoId) }));
        await ComprobanteAspersionKml.update({ equipoId: null }, { where: { comprobanteId: comprobante.id }, transaction });
        await ComprobanteAspersionEquipo.destroy({ where: { comprobanteId: comprobante.id }, transaction });
        if (equipos) {
          await ComprobanteAspersionParticipante.destroy({ where: { comprobanteId: comprobante.id }, transaction });
          await sumarParticipantesEquipos(comprobante, equipos, 0, actorId, { transaction });
          await guardarEquipos(comprobante, equipos, actorId, { transaction });
          const nuevos = await ComprobanteAspersionEquipo.findAll({ where: { comprobanteId: comprobante.id }, transaction });
          for (const k of kmlsConEquipo) {
            const e = nuevos.find((x) => x.orden === k.orden);
            if (e) await ComprobanteAspersionKml.update({ equipoId: e.id }, { where: { id: k.id }, transaction });
          }
          extraEquipos = {
            ...datosDeEquipos(equipos),
            pilotoColaboradorId: equipos[0].piloto.id,
            pilotoVisibleColaboradorId: await resolverPilotoVisible(equipos[0].piloto, { transaction }),
          };
        } else if (conEquipos) {
          // Se quitó la división: vuelve a un solo piloto y sus asistentes (las hectáreas de cada uno, las del comprobante).
          await ComprobanteAspersionParticipante.destroy({ where: { comprobanteId: comprobante.id }, transaction });
        }
        conEquipos = Boolean(equipos);
      }
      const extra = conEquipos
        ? extraEquipos
        : (comprobante.partes?.length || 0) > 1
          ? {}
          : await aplicarParticipantes(
              comprobante,
              medio,
              { pilotoColaboradorUuid: payload.pilotoColaboradorUuid, asistentesUuids: payload.asistentesUuids },
              actorId,
              { transaction },
            );
      await comprobanteAspersionRepository.update(comprobante, { ...data, ...extra }, { transaction });
    });
    return this.getByUuid(uuid, user);
  },

  // `firma` (data URL PNG): la primera vez que quien aprueba lo hace sin firma en su perfil, se exige y se guarda ahí.
  async emitir(uuid, actorId, user, firma = null) {
    const comprobante = await cargarOFallar(uuid, user);
    assertBorrador(comprobante);
    const pendiente = await AspersionProgramacion.findOne({ where: { comprobanteParcialId: comprobante.id, estado: 'PROGRAMADA' }, attributes: ['numero', 'fecha'] });
    if (pendiente) {
      throw ApiError.badRequest(`Falta ejecutar la parte restante ${pendiente.numero} (${pendiente.fecha}): ejecútala o cancélala antes de aprobar el comprobante`);
    }
    if (!comprobante.piloto?.trim() || !(Number(comprobante.hectareasAplicadas) > 0)) {
      throw ApiError.badRequest('Completa el piloto y las hectáreas aplicadas antes de emitir el comprobante');
    }
    // El recorrido (KML/KMZ) es obligatorio para aprobar (su mapa va en el PDF y el KMZ en el correo), salvo en
    // aspersión terrestre, que no tiene aeronave ni recorrido.
    if (comprobante.medio !== 'TERRESTRE' && !(comprobante.kmls || []).length) {
      throw ApiError.badRequest('Sube el recorrido (KML o KMZ) antes de aprobar el comprobante');
    }
    // Dividida entre equipos: basta un recorrido (puede ser uno solo con todos los equipos); no se exige uno por equipo.
    if (comprobante.medio === 'DRON' && !comprobante.pilotoColaboradorId) {
      throw ApiError.badRequest('Con dron, elige el piloto del listado de colaboradores antes de emitir el comprobante');
    }
    // Firma de quien aprueba (al final de las validaciones, para no pedirla si de todos modos no se puede aprobar).
    await asegurarFirmaUsuario(actorId, firma);
    // Al aprobar se confirma el piloto del PDF con la certificación vigente.
    const pilotoOriginal = comprobante.pilotoColaboradorId ? await Colaborador.findByPk(comprobante.pilotoColaboradorId) : null;
    await comprobanteAspersionRepository.update(comprobante, {
      ...(pilotoOriginal ? { pilotoVisibleColaboradorId: await resolverPilotoVisible(pilotoOriginal) } : {}),
      estado: 'EMITIDO',
      emitidoPorId: actorId,
      emitidoEn: new Date(),
      updatedBy: actorId,
    });
    return this.getByUuid(uuid, user);
  },

  // Recorrido (KML) del borrador: el archivo original y la geometría simplificada que calculó el navegador ({ lineas, poligonos,
  // puntos } en [lat, lng]). Su mapa sale en la segunda hoja del PDF.
  async subirKml(uuid, archivo, geometriaTexto, actorId, user, equipoUuid = null) {
    const comprobante = await cargarOFallar(uuid, user);
    assertBorrador(comprobante);
    // Dividida entre equipos: el recorrido puede ser de un equipo o, sin equipo elegido, recorrido general (un solo KML con todos los equipos).
    let equipo = null;
    if ((comprobante.equipos || []).length && equipoUuid) {
      equipo = comprobante.equipos.find((e) => e.uuid === equipoUuid);
      if (!equipo) throw ApiError.badRequest('El equipo del recorrido no existe en este comprobante');
    }
    if (!archivo?.buffer?.length) throw ApiError.badRequest('Adjunta el archivo KML del recorrido');
    const texto = archivo.buffer.toString('utf8');
    if (!/<kml[\s>]/i.test(texto)) throw ApiError.badRequest('El archivo no es un KML válido');
    let geometria;
    try {
      geometria = JSON.parse(geometriaTexto || '{}');
    } catch {
      throw ApiError.badRequest('La geometría del recorrido no es válida');
    }
    const valido = (l) => Array.isArray(l) && l.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    // Los KML del avión (SprayPolys) traen un polígono por cada pasada (más de mil): se guardan todos, con un tope de puntos en total
    // para que la geometría no crezca sin control.
    const MAX_PUNTOS = 80000;
    let usados = 0;
    const conTope = (lista, maxItems) =>
      lista.filter(valido).slice(0, maxItems).filter((l) => {
        usados += l.length;
        return usados <= MAX_PUNTOS;
      });
    const limpia = {
      lineas: conTope(geometria.lineas || [], 500),
      poligonos: conTope(geometria.poligonos || [], 5000),
      puntos: (Array.isArray(geometria.puntos) ? geometria.puntos : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(0, 500),
    };
    if (!limpia.lineas.length && !limpia.poligonos.length && !limpia.puntos.length) {
      throw ApiError.badRequest('El KML no tiene recorridos, polígonos ni puntos');
    }
    // Se AGREGA un recorrido más (el comprobante puede tener varios, uno por vuelo).
    if ((comprobante.kmls || []).length >= 20) throw ApiError.badRequest('Un comprobante admite hasta 20 recorridos');
    await ComprobanteAspersionKml.create({
      comprobanteId: comprobante.id,
      equipoId: equipo?.id ?? null,
      nombre: String(archivo.originalname || 'recorrido.kml').slice(0, 200),
      kml: texto,
      geometria: limpia,
      subidoEn: new Date(),
      createdBy: actorId,
    });
    await comprobanteAspersionRepository.update(comprobante, { updatedBy: actorId, ...(comprobante.observaciones ? {} : { observaciones: OBSERVACION_COMPROBANTE_DEFECTO }) });
    // Notificación en la app móvil (sin esperar): se montó el recorrido del comprobante.
    pushService.enviarAPermiso(
      PERMISOS_PUSH.SANIDAD_COMPROBANTES_ASPERSION_NOTIFICAR,
      {
        titulo: `KML cargado en ${comprobante.numero}`,
        cuerpo: `Se montó el recorrido del comprobante ${comprobante.numero}${comprobante.aspersion?.finca?.nombre ? ` (${comprobante.aspersion.finca.nombre})` : ''}.`,
        data: { tipo: 'COMPROBANTE_ASPERSION_KML', comprobanteUuid: comprobante.uuid },
      },
      { fincaId: comprobante.aspersion?.fincaId ?? null, excluirUserId: actorId },
    );
    return this.getByUuid(uuid, user);
  },

  // Quita un recorrido (`kmlUuid`) o, sin él, todos.
  async quitarKml(uuid, actorId, user, kmlUuid = null) {
    const comprobante = await cargarOFallar(uuid, user);
    assertBorrador(comprobante);
    const where = { comprobanteId: comprobante.id, ...(kmlUuid ? { uuid: kmlUuid } : {}) };
    const n = await ComprobanteAspersionKml.destroy({ where });
    if (kmlUuid && !n) throw ApiError.notFound('Ese recorrido no está en el comprobante');
    await comprobanteAspersionRepository.update(comprobante, { updatedBy: actorId });
    return this.getByUuid(uuid, user);
  },

  // Envía el comprobante YA EMITIDO por correo: el PDF (con el mapa) y el KMZ del recorrido, a los destinatarios configurados para
  // la finca (Configuración → Programación de Aspersiones: roles de la finca, usuarios en copia y correos externos).
  async enviarCorreo(uuid, { pdfBuffer, pdfNombre, kmzBuffer, kmzNombre }, actorId, user) {
    const comprobante = await cargarOFallar(uuid, user);
    if (comprobante.estado !== 'EMITIDO') throw ApiError.badRequest('Primero aprueba (emite) el comprobante; después se envía');
    if (!pdfBuffer?.length) throw ApiError.badRequest('Falta el PDF del comprobante');
    const { aspersionProgramacionService } = await import('./aspersionProgramacion.service.js');
    const destinatarios = await aspersionProgramacionService.resolverDestinatariosConfigurados(comprobante.aspersion?.fincaId);
    if (!destinatarios.length) throw ApiError.badRequest('No hay destinatarios configurados para la finca (Programación de Aspersiones → engranaje)');
    await mailService.sendComprobanteAspersion({
      destinatarios,
      numero: comprobante.numero,
      fincaNombre: comprobante.aspersion?.finca?.nombre || '',
      // Fecha de aplicación = la fecha de la programación (no el día en que se ejecutó el comprobante).
      fechaEjecucion: comprobante.aspersion?.fecha ? String(comprobante.aspersion.fecha).slice(0, 10) : null,
      mezclaNombre: comprobante.aspersion?.mezcla?.nombre || comprobante.aspersion?.mezcla?.codigo || '',
      hectareas: comprobante.hectareasAplicadas,
      pdfBuffer,
      pdfNombre,
      kmzBuffer,
      kmzNombre,
    });
    await comprobanteAspersionRepository.update(comprobante, { correoEnviadoEn: new Date(), correoEnviadoPorId: actorId });
    return this.getByUuid(uuid, user);
  },

  // Archivo KML original, para descargarlo.
  // Archivo KML original de un recorrido (`kmlUuid`) o, sin él, el primero que se subió.
  async descargarKml(uuid, user, kmlUuid = null) {
    const comprobante = await cargarOFallar(uuid, user);
    const k = await ComprobanteAspersionKml.findOne({
      where: { comprobanteId: comprobante.id, ...(kmlUuid ? { uuid: kmlUuid } : {}) },
      order: [['subidoEn', 'ASC'], ['id', 'ASC']],
    });
    if (!k) throw ApiError.notFound('Este comprobante no tiene KML');
    const equipo = k.equipoId ? (comprobante.equipos || []).find((e) => e.id === k.equipoId) : null;
    return { texto: pilotoEnKml(k.kml, comprobante, equipo), nombre: k.nombre || `${comprobante.numero}.kml` };
  },

  // Pilotos (colaboradores activos con cargo «Piloto de Dron») y asistentes (colaboradores activos) para elegir.
  // Solo los colaboradores del módulo Sanidad Vegetal (los que salen en Sanidad Vegetal → Colaboradores).
  async participantesDisponibles() {
    const activos = await Colaborador.findAll({
      where: { estado: true, modulo: 'SANIDAD_VEGETAL' },
      attributes: ['uuid', 'nombre', 'apellido', 'cargo', 'documento', 'modulo'],
      order: [['nombre', 'ASC'], ['apellido', 'ASC']],
    });
    const mapa = (c) => ({ uuid: c.uuid, nombre: nombreColaborador(c), cargo: c.cargo || null, documento: c.documento || null });
    // Drones de Inventarios → Equipos (tipo «Dron», no dados de baja): para elegir la aeronave del comprobante con dron.
    const drones = await Equipo.findAll({
      where: { estado: { [Op.ne]: 'DE_BAJA' } },
      include: [{ model: EquipoTipo, as: 'tipo', where: { nombre: { [Op.like]: '%dron%' } }, attributes: [] }],
      attributes: ['uuid', 'codigo', 'nombre'],
      order: [['nombre', 'ASC']],
    });
    return { pilotos: activos.filter(esPilotoDeDron).map(mapa), asistentes: activos.map(mapa), drones: drones.map((d) => ({ uuid: d.uuid, codigo: d.codigo, nombre: d.nombre })) };
  },

  // Hectáreas asperjadas por colaborador: cada participante (piloto o asistente) suma las hectáreas aplicadas del comprobante.
  // Sin anulados. Por día de ejecución (hora de Bogotá).
  // Histórico de ciclos: cada comprobante (no anulado) es un ciclo por finca, con la fecha programada de su ÚLTIMA aspersión.
  // Insumos principal y secundarios de la receta activa de las mezclas de sus aspersiones. Intervalo = días desde el ciclo
  // anterior de la misma finca. Filtros: anio (semanas de ese año), fincaUuid.
  async ciclos(query, user) {
    const permitidas = getFincaIdsPermitidas(user);
    const filtroFinca = permitidas === null ? '' : permitidas.length ? 'AND f.id IN (:permitidas)' : 'AND 1 = 0';
    const filas = await sequelize.query(
      `SELECT y.comprobanteId, c.uuid, c.numero, c.estado, c.medio, f.uuid AS fincaUuid, f.nombre AS finca, DATE_FORMAT(y.fecha, '%Y-%m-%d') AS fecha,
              y.hectareas, y.aspersiones, y.mezclaIds, s.codigo AS semana, s.numero_semana AS numeroSemana, s.anio, DATE_FORMAT(s.fecha_inicio, '%Y-%m-%d') AS semanaInicio
         FROM (
          SELECT x.comprobanteId, x.fincaId, MAX(x.fecha) AS fecha, SUM(x.ha) AS hectareas,
                 GROUP_CONCAT(DISTINCT x.aspNumero ORDER BY x.fecha SEPARATOR ', ') AS aspersiones,
                 GROUP_CONCAT(DISTINCT x.mezclaId) AS mezclaIds
          FROM (
           SELECT c.id AS comprobanteId, ap.finca_id AS fincaId, ap.fecha, p.hectareas AS ha, ap.numero AS aspNumero, ap.mezcla_id AS mezclaId
             FROM comprobante_aspersion_partes p JOIN comprobantes_aspersion c ON c.id = p.comprobante_id
             JOIN aspersion_programaciones ap ON ap.id = COALESCE(p.aspersion_programacion_id, c.aspersion_programacion_id)
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
           UNION ALL
           SELECT c.id, a2.finca_id, a2.fecha, COALESCE(c.hectareas_aplicadas, c.hectareas_programadas), a2.numero, a2.mezcla_id
             FROM comprobantes_aspersion c JOIN aspersion_programaciones a2 ON a2.id = c.aspersion_programacion_id
            WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
              AND NOT EXISTS (SELECT 1 FROM comprobante_aspersion_partes p2 WHERE p2.comprobante_id = c.id)
          ) x
          GROUP BY x.comprobanteId, x.fincaId
         ) y
         JOIN comprobantes_aspersion c ON c.id = y.comprobanteId
         JOIN fincas f ON f.id = y.fincaId
         LEFT JOIN semanas s ON s.deleted_at IS NULL AND DATE(y.fecha) BETWEEN s.fecha_inicio AND s.fecha_fin
        WHERE 1 = 1 ${filtroFinca}
        ORDER BY f.nombre, y.fecha, c.id`,
      { replacements: { permitidas }, type: QueryTypes.SELECT },
    );
    // Insumos principal / secundarios de la receta activa de cada mezcla.
    const mezclaIds = [...new Set(filas.flatMap((r) => String(r.mezclaIds || '').split(',').filter(Boolean).map(Number)))];
    const insumos = new Map();
    if (mezclaIds.length) {
      const comps = await sequelize.query(
        `SELECT v.mezcla_id AS mezclaId, a.nombre, mc.es_principal AS principal
           FROM mezcla_versiones v JOIN mezcla_componentes mc ON mc.mezcla_version_id = v.id JOIN articulos a ON a.id = mc.articulo_id
          WHERE v.activa = 1 AND v.mezcla_id IN (:mezclaIds) AND (mc.es_principal = 1 OR mc.es_secundario = 1)
          ORDER BY mc.es_principal DESC, a.nombre`,
        { replacements: { mezclaIds }, type: QueryTypes.SELECT },
      );
      for (const c of comps) {
        const m = insumos.get(c.mezclaId) || { principal: [], secundarios: [] };
        (c.principal ? m.principal : m.secundarios).push(c.nombre);
        insumos.set(c.mezclaId, m);
      }
    }
    const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    // Mes según el calendario de semanas: el de su jueves; en 2027 la semana que empieza en junio (la 26) va en junio.
    const mesDelCalendario = (inicio, mesFecha) => {
      if (!inicio) return mesFecha - 1;
      const lunes = new Date(`${inicio}T12:00:00Z`);
      if (lunes.getUTCFullYear() === 2027 && lunes.getUTCMonth() === 5) return 5;
      return new Date(lunes.getTime() + 3 * 86400000).getUTCMonth();
    };
    const anteriorPorFinca = new Map();
    const indicePorFinca = new Map();
    const todos = filas.map((r) => {
      const [a, m, d] = r.fecha.split('-').map(Number);
      const dia = new Date(Date.UTC(a, m - 1, d));
      const previo = anteriorPorFinca.get(r.fincaUuid);
      anteriorPorFinca.set(r.fincaUuid, dia);
      const indice = (indicePorFinca.get(r.fincaUuid) || 0) + 1;
      indicePorFinca.set(r.fincaUuid, indice);
      const ids = String(r.mezclaIds || '').split(',').filter(Boolean).map(Number);
      const principal = [...new Set(ids.flatMap((id) => insumos.get(id)?.principal || []))];
      const secundarios = [...new Set(ids.flatMap((id) => insumos.get(id)?.secundarios || []))].filter((n) => !principal.includes(n));
      return {
        uuid: r.uuid,
        numero: r.numero,
        estado: r.estado,
        medio: r.medio,
        indice,
        semana: r.semana,
        numeroSemana: r.numeroSemana,
        anio: r.anio ?? a,
        mes: MESES[mesDelCalendario(r.semanaInicio, m)],
        fecha: r.fecha,
        dia: DIAS[dia.getUTCDay()],
        fincaUuid: r.fincaUuid,
        finca: r.finca,
        aspersiones: r.aspersiones,
        insumoPrincipal: principal.join(', '),
        insumosSecundarios: secundarios.join(', '),
        hectareas: Math.round(Number(r.hectareas || 0) * 100) / 100,
        intervalo: previo ? Math.round((dia - previo) / 86400000) : null,
      };
    });
    const anio = Number(query.anio) || null;
    return todos
      .filter((r) => (!anio || r.anio === anio) && (!query.fincaUuid || r.fincaUuid === query.fincaUuid))
      .sort((x, y) => y.fecha.localeCompare(x.fecha) || x.finca.localeCompare(y.finca));
  },

  async reporteHectareas(query, user) {
    // Joi ya convierte desde/hasta a Date: se toma solo el día (YYYY-MM-DD) antes de armar el rango en hora de Bogotá.
    const soloDia = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
    const desde = query.desde ? new Date(`${soloDia(query.desde)}T00:00:00-05:00`) : null;
    const hasta = query.hasta ? new Date(`${soloDia(query.hasta)}T23:59:59.999-05:00`) : null;
    const whereComp = { estado: query.soloEmitidos === true || query.soloEmitidos === 'true' ? 'EMITIDO' : { [Op.ne]: 'ANULADO' } };
    if (desde || hasta) whereComp.ejecutadoEn = { ...(desde ? { [Op.gte]: desde } : {}), ...(hasta ? { [Op.lte]: hasta } : {}) };
    const whereColab = {};
    if (query.colaboradorUuid) whereColab.uuid = query.colaboradorUuid;
    if (query.cargoUuid) {
      const cargo = await Cargo.findOne({ where: { uuid: query.cargoUuid }, attributes: ['id'] });
      whereColab.cargoId = cargo?.id ?? -1;
    }
    const permitidos = getAlmacenIdsPermitidas(user);
    const filas = await ComprobanteAspersionParticipante.findAll({
      include: [
        {
          model: ComprobanteAspersion,
          as: 'comprobante',
          required: true,
          where: whereComp,
          attributes: ['uuid', 'numero', 'estado', 'hectareasAplicadas', 'ejecutadoEn'],
          include: [
            {
              model: AspersionProgramacion,
              as: 'aspersion',
              required: true,
              where: permitidos !== null ? { almacenId: { [Op.in]: permitidos } } : undefined,
              attributes: ['uuid', 'numero'],
              include: [{ model: Finca, as: 'finca', attributes: ['uuid', 'nombre', 'codigo'] }],
            },
          ],
        },
        { model: Colaborador, as: 'colaborador', required: true, where: whereColab, attributes: ['uuid', 'nombre', 'apellido', 'cargo', 'documento'], paranoid: false },
      ],
    });
    // Semana (número) de cada día, para el Excel de pago.
    const semanas = await Semana.findAll({ attributes: ['numeroSemana', 'fechaInicio', 'fechaFin'], raw: true });
    const semanaDe = (iso) => semanas.find((s) => String(s.fechaInicio).slice(0, 10) <= iso && iso <= String(s.fechaFin).slice(0, 10))?.numeroSemana ?? null;
    const r2 = (n) => Math.round(n * 100) / 100;
    const detalle = filas
      .map((p) => ({
        fecha: diaBogota(p.comprobante.ejecutadoEn),
        colaborador: { uuid: p.colaborador.uuid, nombre: nombreColaborador(p.colaborador) },
        cargo: p.colaborador.cargo || 'Sin cargo',
        rol: p.rol,
        finca: p.comprobante.aspersion?.finca?.nombre || '—',
        fincaCodigo: p.comprobante.aspersion?.finca?.codigo || '',
        documento: p.colaborador.documento || '',
        semana: semanaDe(diaBogota(p.comprobante.ejecutadoEn)),
        aspersion: p.comprobante.aspersion?.numero || '—',
        comprobante: p.comprobante.numero,
        estado: p.comprobante.estado,
        hectareas: Number(p.hectareas ?? p.comprobante.hectareasAplicadas) || 0,
      }))
      .sort((a, b) => (a.fecha === b.fecha ? a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es') : a.fecha < b.fecha ? 1 : -1));
    const sumar = (clave) => {
      const m = new Map();
      for (const d of detalle) {
        const k = clave(d);
        const x = m.get(k.id) || { ...k, hectareas: 0, aplicaciones: 0 };
        x.hectareas += d.hectareas;
        x.aplicaciones += 1;
        m.set(k.id, x);
      }
      return [...m.values()].map((x) => ({ ...x, hectareas: r2(x.hectareas) })).sort((a, b) => b.hectareas - a.hectareas);
    };
    return {
      detalle,
      porDia: sumar((d) => ({ id: `${d.fecha}|${d.colaborador.uuid}`, fecha: d.fecha, colaborador: d.colaborador, cargo: d.cargo })).sort((a, b) =>
        a.fecha === b.fecha ? a.colaborador.nombre.localeCompare(b.colaborador.nombre, 'es') : a.fecha < b.fecha ? 1 : -1,
      ),
      porColaborador: sumar((d) => ({ id: d.colaborador.uuid, colaborador: d.colaborador, cargo: d.cargo })),
      porCargo: sumar((d) => ({ id: d.cargo, cargo: d.cargo })),
      total: r2(detalle.reduce((s, d) => s + d.hectareas, 0)),
    };
  },

  // Anular reemplaza al borrado: el comprobante queda como registro histórico
  // (con el motivo y quién lo anuló) y la aspersión deja de tener documento
  // vigente, así que se puede regenerar uno nuevo desde este mismo.
  // Devuelve un comprobante EMITIDO a BORRADOR para corregirlo: se quita la aprobación (quién y cuándo) y el piloto
  // confirmado del PDF; al volver a aprobarlo se recalculan. No toca la aspersión ni el inventario.
  async volverABorrador(uuid, actorId, user) {
    const comprobante = await cargarOFallar(uuid, user);
    if (comprobante.estado !== 'EMITIDO') throw ApiError.badRequest('Solo un comprobante emitido se puede devolver a borrador');
    await comprobanteAspersionRepository.update(comprobante, {
      estado: 'BORRADOR',
      emitidoPorId: null,
      emitidoEn: null,
      pilotoVisibleColaboradorId: null,
      updatedBy: actorId,
    });
    return this.getByUuid(uuid, user);
  },

  async anular(uuid, { motivo }, actorId, user) {
    const comprobante = await cargarOFallar(uuid, user);
    if (comprobante.estado === 'ANULADO') {
      throw ApiError.badRequest('El comprobante ya está anulado');
    }

    await comprobanteAspersionRepository.update(comprobante, {
      estado: 'ANULADO',
      motivoAnulacion: motivo.trim(),
      anuladoPorId: actorId,
      anuladoEn: new Date(),
      updatedBy: actorId,
    });
    return this.getByUuid(uuid, user);
  },

  // Elimina el comprobante (borrado lógico). La aspersión queda EJECUTADA y el inventario ya descontado no se devuelve;
  // las partes pendientes que se iban a sumar a este comprobante quedan sin vincular.
  async eliminar(uuid, actorId, user) {
    const comprobante = await cargarOFallar(uuid, user);
    await sequelize.transaction(async (transaction) => {
      await AspersionProgramacion.update({ comprobanteParcialId: null }, { where: { comprobanteParcialId: comprobante.id }, transaction });
      await ComprobanteAspersion.update({ deletedBy: actorId }, { where: { id: comprobante.id }, transaction });
      await ComprobanteAspersion.destroy({ where: { id: comprobante.id }, transaction });
    });
    return { uuid: comprobante.uuid, numero: comprobante.numero };
  },

  // Restaura un comprobante eliminado (deshace el borrado lógico). No se permite si su aspersión ya tiene otro comprobante vigente.
  async restaurar(uuid, actorId, user) {
    const c = await ComprobanteAspersion.findOne({ where: { uuid }, paranoid: false, include: [{ model: AspersionProgramacion, as: 'aspersion', attributes: ['id', 'almacenId'] }] });
    const permitidos = getAlmacenIdsPermitidas(user);
    if (!c || (permitidos !== null && !permitidos.includes(c.aspersion?.almacenId))) throw ApiError.notFound('Comprobante de aspersión no encontrado');
    if (!c.deletedAt) throw ApiError.badRequest('El comprobante no está eliminado');
    const vigente = await ComprobanteAspersion.findOne({ where: { aspersionProgramacionId: c.aspersionProgramacionId, estado: { [Op.ne]: 'ANULADO' }, id: { [Op.ne]: c.id } }, attributes: ['numero'] });
    if (vigente && c.estado !== 'ANULADO') throw ApiError.badRequest(`La aspersión ya tiene el comprobante ${vigente.numero} vigente: anúlalo o elimínalo antes de restaurar este`);
    await c.restore();
    await ComprobanteAspersion.update({ deletedBy: null, updatedBy: actorId }, { where: { id: c.id } });
    return this.getByUuid(uuid, user);
  },

  // Crea un BORRADOR nuevo con los mismos datos de la aplicación del comprobante
  // anulado. La aspersión no se vuelve a ejecutar ni se descuenta inventario:
  // solo se recupera el documento que el borrado anterior dejaba sin forma de
  // reconstruir (y que las alertas FRAC usan para la aeronave).
  async regenerar(uuid, actorId, user) {
    const anulado = await cargarOFallar(uuid, user);
    if (anulado.estado !== 'ANULADO') {
      throw ApiError.badRequest('Solo se puede regenerar un borrador desde un comprobante anulado');
    }

    const nuevoUuid = await sequelize.transaction(async (transaction) => {
      // Bloquea el comprobante anulado: dos regeneraciones simultáneas del mismo
      // documento se serializan y la segunda ve el vigente que creó la primera.
      await ComprobanteAspersion.findByPk(anulado.id, { transaction, lock: transaction.LOCK.UPDATE });

      const vigente = await comprobanteAspersionRepository.activeForAspersion(anulado.aspersionProgramacionId, { transaction });
      if (vigente) {
        throw ApiError.conflict(
          `Esta aspersión ya tiene un comprobante vigente (${vigente.numero}); anúlalo antes de regenerar otro borrador`,
        );
      }

      const numero = await generarCorrelativo(ComprobanteAspersion, { prefijo: PREFIJO, columna: 'numero', transaction });
      const datos = { numero, aspersionProgramacionId: anulado.aspersionProgramacionId, estado: 'BORRADOR', createdBy: actorId };
      for (const campo of CAMPOS_APLICACION) datos[campo] = anulado[campo];

      datos.pilotoColaboradorId = anulado.pilotoColaboradorId;
      datos.pilotoVisibleColaboradorId = anulado.pilotoVisibleColaboradorId;
      const creado = await comprobanteAspersionRepository.create(datos, { transaction });
      // Los recorridos (KML) también pasan al borrador nuevo.
      const kmls = await ComprobanteAspersionKml.findAll({ where: { comprobanteId: anulado.id }, transaction });
      if (kmls.length) {
        await ComprobanteAspersionKml.bulkCreate(
          kmls.map((k) => ({ comprobanteId: creado.id, nombre: k.nombre, kml: k.kml, geometria: k.geometria, subidoEn: k.subidoEn, createdBy: actorId })),
          { transaction },
        );
      }
      // El piloto y los asistentes pasan al borrador nuevo.
      const participantes = await ComprobanteAspersionParticipante.findAll({ where: { comprobanteId: anulado.id }, transaction });
      if (participantes.length) {
        await ComprobanteAspersionParticipante.bulkCreate(
          participantes.map((p) => ({ comprobanteId: creado.id, colaboradorId: p.colaboradorId, rol: p.rol, hectareas: p.hectareas, createdBy: actorId })),
          { transaction },
        );
      }
      // Las partes también, y la parte restante pendiente se sumará al borrador nuevo.
      const partes = await ComprobanteAspersionParte.findAll({ where: { comprobanteId: anulado.id }, transaction });
      if (partes.length) {
        await ComprobanteAspersionParte.bulkCreate(
          partes.map((p) => ({
            comprobanteId: creado.id,
            aspersionProgramacionId: p.aspersionProgramacionId,
            fecha: p.fecha,
            hectareas: p.hectareas,
            observaciones: p.observaciones,
            createdBy: actorId,
          })),
          { transaction },
        );
      }
      await AspersionProgramacion.update({ comprobanteParcialId: creado.id }, { where: { comprobanteParcialId: anulado.id, estado: 'PROGRAMADA' }, transaction });
      return creado.uuid;
    });

    return this.getByUuid(nuevoUuid, user);
  },
};

export default comprobanteAspersionService;

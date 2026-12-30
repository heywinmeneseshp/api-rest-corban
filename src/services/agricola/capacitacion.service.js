import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import {
  Capacitacion,
  CapacitacionEnlace,
  CapacitacionPregunta,
  CapacitacionInvitado,
  CapacitacionRespuesta,
  Colaborador,
  ColaboradorRostro,
  Finca,
  User,
  AsistenciaLugar,
} from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../../constants/roles.constants.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { alcanceColaboradores, validarDocumentoUnico } from './colaborador.service.js';
import { resolverCargo } from '../seguridad/cargo.service.js';
import { identificar, descriptorValido } from './asistencia.service.js';
import { mailService } from '../sistema/mail.service.js';
import { logger } from '../../utils/logger.js';
import { avisarCampana } from '../../realtime/socket.js';

// Capacitaciones (Colaboradores). Se programan en la web (quien tenga `capacitacion.gestionar`), se invita a usuarios y a
// colaboradores sin usuario; el creador habilita la marcación desde App Finca. Los invitados con usuario marcan ellos mismos
// respondiendo las preguntas (si las hay); a los demás los registra el capacitador con reconocimiento facial.

const esAdmin = (user) => (user?.roles || []).includes(ROLES.ADMINISTRADOR);
const puedeGestionar = (user) => esAdmin(user) || (user?.permissions || []).includes(PERMISSIONS.CAPACITACION_GESTIONAR);
const esCreador = (cap, user) => Boolean(user?.id) && cap.createdBy === user.id;
const nombreDe = (x) => (x ? `${x.nombre || ''} ${x.apellido || ''}`.trim() : null);

const CAMPOS = ['tema', 'objetivos', 'temasTratados', 'dirigidaA', 'fecha', 'hora', 'duracion', 'competencias', 'frecuencia', 'materialDidactico', 'entidad', 'capacitadorNombre', 'frecuenciaCada', 'frecuenciaUnidad'];

// Frecuencia: «Cada 6 meses», «Cada semana», «Cada 15 días»; sin frecuencia = única vez.
const UNIDADES = { DIAS: ['día', 'días'], SEMANAS: ['semana', 'semanas'], MESES: ['mes', 'meses'] };
export const textoFrecuencia = (cada, unidad) => {
  if (!cada || !UNIDADES[unidad]) return 'Única vez';
  return Number(cada) === 1 ? `Cada ${UNIDADES[unidad][0]}` : `Cada ${cada} ${UNIDADES[unidad][1]}`;
};
// Fecha de la siguiente según la frecuencia (YYYY-MM-DD).
const sumarFrecuencia = (fecha, cada, unidad) => {
  const d = new Date(`${String(fecha).slice(0, 10)}T12:00:00Z`);
  if (unidad === 'DIAS') d.setUTCDate(d.getUTCDate() + cada);
  else if (unidad === 'SEMANAS') d.setUTCDate(d.getUTCDate() + cada * 7);
  else d.setUTCMonth(d.getUTCMonth() + cada);
  return d.toISOString().slice(0, 10);
};
// Normaliza los campos que llegan del formulario: la frecuencia también se guarda en texto para el formato de registro.
const datosDe = (payload) => {
  const data = Object.fromEntries(CAMPOS.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k] === '' ? null : payload[k]]));
  if (payload.frecuenciaCada !== undefined || payload.frecuenciaUnidad !== undefined) {
    const cada = Number(payload.frecuenciaCada) || null;
    const unidad = cada ? payload.frecuenciaUnidad || 'MESES' : null;
    data.frecuenciaCada = cada;
    data.frecuenciaUnidad = unidad;
    data.frecuencia = textoFrecuencia(cada, unidad);
  }
  return data;
};

// Correo de invitación a los invitados con correo (el usuario o su ficha de colaborador). No bloquea ni hace fallar el guardado.
async function enviarInvitaciones(capId, invitadoIds = null) {
  try {
    const cap = await Capacitacion.findByPk(capId, { include: INCLUDE_DETALLE });
    const invitados = (cap.invitados || []).filter((i) => !invitadoIds || invitadoIds.includes(i.id));
    if (!invitados.length) return;
    // La invitación aparece al instante en la campana de la web.
    avisarCampana(invitados.map((i) => i.userId || i.colaborador?.userId));
    const usuarios = await User.findAll({ where: { id: invitados.map((i) => i.userId).filter(Boolean) }, attributes: ['id', 'email'] });
    const colabs = await Colaborador.findAll({ where: { id: invitados.map((i) => i.colaboradorId).filter(Boolean) }, attributes: ['id', 'email'] });
    const correoUsuario = new Map(usuarios.map((u) => [u.id, u.email]));
    const correoColab = new Map(colabs.map((c) => [c.id, c.email]));
    const fecha = String(cap.fecha).slice(0, 10).split('-').reverse().join('/');
    const lugar = cap.finca?.nombre || cap.lugar?.nombre || null;
    const preguntas = (cap.preguntas || []).length;
    const lineas = [
      `Fuiste invitado a la capacitación «${cap.tema}».`,
      '',
      `Fecha: ${fecha}${cap.hora ? ` a las ${cap.hora}` : ''}`,
      ...(lugar ? [`Lugar: ${lugar}`] : []),
      ...(cap.duracion ? [`Duración: ${cap.duracion}`] : []),
      ...(cap.capacitadorNombre ? [`Capacitador: ${cap.capacitadorNombre}`] : []),
      ...(cap.frecuenciaCada ? [`Frecuencia: ${textoFrecuencia(cap.frecuenciaCada, cap.frecuenciaUnidad)}`] : []),
      ...(cap.objetivos ? ['', `Objetivos: ${cap.objetivos}`] : []),
      ...((cap.enlaces || []).length ? ['', 'Material de estudio:', ...cap.enlaces.map((e) => `• ${e.titulo ? `${e.titulo}: ` : ''}${e.url}`)] : []),
      '',
      `Marca tu asistencia en App Finca → Capacitaciones cuando el capacitador la habilite${preguntas ? ` (deberás responder ${preguntas} pregunta${preguntas === 1 ? '' : 's'})` : ''}.`,
    ];
    const enviados = new Set();
    for (const inv of invitados) {
      const email = correoUsuario.get(inv.userId) || correoColab.get(inv.colaboradorId);
      if (!email || enviados.has(email.toLowerCase())) continue;
      enviados.add(email.toLowerCase());
      const nombre = nombreDe(inv.colaborador) || nombreDe(inv.usuario);
      await mailService
        .sendComunicado({ email, nombre }, { asunto: `Capacitación programada: ${cap.tema}`, mensaje: lineas.join('\n') })
        .catch((e) => logger.error('No se pudo enviar la invitación a la capacitación', { email, message: e.message }));
    }
  } catch (e) {
    logger.error('Invitaciones de capacitación', { message: e.message });
  }
}

const INCLUDE_INVITADOS = {
  model: CapacitacionInvitado,
  as: 'invitados',
  include: [
    { model: User, as: 'usuario', attributes: ['id', 'uuid', 'nombre', 'apellido', 'cargo', 'firmaDriveId'] },
    {
      model: Colaborador,
      as: 'colaborador',
      attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'sexo', 'cargo', 'userId', 'firmaTrazos'],
      include: [{ model: Finca, as: 'finca', attributes: ['uuid', 'nombre'] }],
    },
    { model: CapacitacionRespuesta, as: 'respuestas', attributes: ['preguntaId', 'respuesta', 'correcta'] },
  ],
};

const INCLUDE_DETALLE = [
  { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'] },
  { model: AsistenciaLugar, as: 'lugar', attributes: ['id', 'uuid', 'nombre'], paranoid: false },
  { model: User, as: 'creador', attributes: ['id', 'uuid', 'nombre', 'apellido', 'cargo', 'firmaDriveId'] },
  { model: CapacitacionEnlace, as: 'enlaces', attributes: ['titulo', 'url', 'orden'] },
  { model: CapacitacionPregunta, as: 'preguntas', attributes: ['id', 'uuid', 'texto', 'tipo', 'opciones', 'respuestaCorrecta', 'orden'] },
  INCLUDE_INVITADOS,
];

// Calificación del invitado: { aciertos, total, porcentaje } o null si no hubo preguntas calificables.
const calificacionDe = (inv) =>
  inv?.calificables ? { aciertos: inv.aciertos || 0, total: inv.calificables, porcentaje: Math.round(((inv.aciertos || 0) / inv.calificables) * 100) } : null;
const ordenar = (lista) => [...(lista || [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
const opcionesDe = (p) => (typeof p.opciones === 'string' ? JSON.parse(p.opciones) : p.opciones) || [];

function serializarInvitado(inv, preguntasPorId, { conRespuestas }) {
  const c = inv.colaborador;
  const u = inv.usuario;
  return {
    uuid: inv.uuid,
    tipo: u ? 'USUARIO' : 'COLABORADOR',
    nombre: nombreDe(c) || nombreDe(u) || '—',
    documento: c?.documento || null,
    sexo: c?.sexo || null,
    cargo: c?.cargo || u?.cargo || null,
    fincaNombre: c?.finca?.nombre || null,
    usuarioUuid: u?.uuid || null,
    colaboradorUuid: c?.uuid || null,
    tieneFirma: Boolean(u?.firmaDriveId),
    // Firma dibujada en App Finca (de su ficha de colaborador), para el registro.
    firmaTrazos: (typeof c?.firmaTrazos === 'string' ? JSON.parse(c.firmaTrazos) : c?.firmaTrazos) || null,
    asistioEn: inv.asistioEn,
    metodo: inv.metodo,
    respuesta: inv.respuesta || null,
    respondidaEn: inv.respondidaEn || null,
    calificacion: calificacionDe(inv),
    ...(conRespuestas
      ? {
          respuestas: (inv.respuestas || []).map((r) => ({
            preguntaUuid: preguntasPorId.get(r.preguntaId)?.uuid || null,
            pregunta: preguntasPorId.get(r.preguntaId)?.texto || '',
            respuesta: r.respuesta,
            correcta: r.correcta ?? null,
          })),
        }
      : {}),
  };
}

function serializar(cap, user, { detalle = true } = {}) {
  const gestiona = puedeGestionar(user) || esCreador(cap, user);
  const preguntas = ordenar(cap.preguntas);
  const preguntasPorId = new Map(preguntas.map((p) => [p.id, p]));
  const invitados = (cap.invitados || []).map((i) => serializarInvitado(i, preguntasPorId, { conRespuestas: gestiona }));
  const base = {
    uuid: cap.uuid,
    ...Object.fromEntries(CAMPOS.map((k) => [k, cap[k] ?? null])),
    frecuenciaTexto: textoFrecuencia(cap.frecuenciaCada, cap.frecuenciaUnidad),
    firmada: Boolean(cap.firmaCapacitador),
    firmaCapacitadorEn: cap.firmaCapacitadorEn || null,
    proximaFecha: cap.frecuenciaCada ? sumarFrecuencia(cap.fecha, cap.frecuenciaCada, cap.frecuenciaUnidad) : null,
    estado: cap.estado,
    habilitadaEn: cap.habilitadaEn,
    cerradaEn: cap.cerradaEn,
    finca: cap.finca ? { uuid: cap.finca.uuid, nombre: cap.finca.nombre } : null,
    lugar: cap.lugar ? { uuid: cap.lugar.uuid, nombre: cap.lugar.nombre } : null,
    creador: cap.creador ? { uuid: cap.creador.uuid, nombre: nombreDe(cap.creador), cargo: cap.creador.cargo || null, tieneFirma: Boolean(cap.creador.firmaDriveId) } : null,
    soyCreador: esCreador(cap, user),
    puedoGestionar: gestiona,
    totalInvitados: invitados.length,
    totalAsistentes: invitados.filter((i) => i.asistioEn).length,
    totalPreguntas: preguntas.length,
  };
  if (!detalle) return base;
  return {
    ...base,
    enlaces: ordenar(cap.enlaces).map((e) => ({ titulo: e.titulo, url: e.url })),
    preguntas: preguntas.map((p) => ({ uuid: p.uuid, texto: p.texto, tipo: p.tipo, opciones: opcionesDe(p), califica: Boolean(p.respuestaCorrecta), ...(gestiona ? { respuestaCorrecta: p.respuestaCorrecta || null } : {}) })),
    invitados: gestiona ? invitados : [],
    // Trazos de la firma del capacitador (para el formato de registro).
    firmaCapacitador: gestiona ? (typeof cap.firmaCapacitador === 'string' ? JSON.parse(cap.firmaCapacitador) : cap.firmaCapacitador) || null : null,
  };
}

async function findOrFail(uuid, opts = {}) {
  const cap = await Capacitacion.findOne({ where: { uuid }, include: INCLUDE_DETALLE, ...opts });
  if (!cap) throw ApiError.notFound('Capacitación no encontrada');
  return cap;
}

// Invitación del usuario de la sesión: por su usuario o por su ficha de colaborador vinculada.
async function invitacionDe(cap, user) {
  if (!user?.id) return null;
  const colab = await Colaborador.findOne({ where: { userId: user.id }, attributes: ['id'] });
  return (cap.invitados || []).find((i) => i.userId === user.id || (colab && i.colaboradorId === colab.id)) || null;
}

async function resolverUbicacion(payload) {
  const out = {};
  if (payload.fincaUuid !== undefined) {
    if (payload.fincaUuid) {
      const f = await Finca.findOne({ where: { uuid: payload.fincaUuid }, attributes: ['id'] });
      if (!f) throw ApiError.badRequest('Finca no encontrada');
      out.fincaId = f.id;
    } else out.fincaId = null;
  }
  if (payload.lugarUuid !== undefined) {
    if (payload.lugarUuid) {
      const l = await AsistenciaLugar.findOne({ where: { uuid: payload.lugarUuid }, attributes: ['id'] });
      if (!l) throw ApiError.badRequest('Lugar no encontrado');
      out.lugarId = l.id;
    } else out.lugarId = null;
  }
  return out;
}

// Invitados: usuarios y colaboradores. Un colaborador con usuario queda como un solo invitado (marca él mismo). Se conservan
// los que ya estaban (con su asistencia); se quitan los que salieron de la lista, salvo los que ya asistieron.
async function guardarInvitados(cap, { userUuids = [], colaboradorUuids = [] }, actorId, transaction) {
  const usuarios = userUuids.length ? await User.findAll({ where: { uuid: userUuids }, attributes: ['id'], transaction }) : [];
  const colabs = colaboradorUuids.length ? await Colaborador.findAll({ where: { uuid: colaboradorUuids }, attributes: ['id', 'userId'], transaction }) : [];
  const fichas = usuarios.length ? await Colaborador.findAll({ where: { userId: usuarios.map((u) => u.id) }, attributes: ['id', 'userId'], transaction }) : [];
  const fichaDeUsuario = new Map(fichas.map((c) => [c.userId, c.id]));

  const deseados = new Map(); // clave -> { userId, colaboradorId }
  for (const u of usuarios) deseados.set(`u${u.id}`, { userId: u.id, colaboradorId: fichaDeUsuario.get(u.id) || null });
  for (const c of colabs) {
    if (c.userId) {
      if (!deseados.has(`u${c.userId}`)) deseados.set(`u${c.userId}`, { userId: c.userId, colaboradorId: c.id });
    } else deseados.set(`c${c.id}`, { userId: null, colaboradorId: c.id });
  }

  const actuales = await CapacitacionInvitado.findAll({ where: { capacitacionId: cap.id }, transaction });
  const claveDe = (i) => (i.userId ? `u${i.userId}` : `c${i.colaboradorId}`);
  const actualesPorClave = new Map(actuales.map((i) => [claveDe(i), i]));

  const aBorrar = actuales.filter((i) => !deseados.has(claveDe(i)) && !i.asistioEn).map((i) => i.id);
  if (aBorrar.length) await CapacitacionInvitado.destroy({ where: { id: aBorrar }, transaction });
  const nuevos = [...deseados.entries()].filter(([k]) => !actualesPorClave.has(k)).map(([, v]) => ({ capacitacionId: cap.id, ...v, createdBy: actorId }));
  if (!nuevos.length) return [];
  const creados = await CapacitacionInvitado.bulkCreate(nuevos, { transaction });
  return creados.map((c) => c.id);
}

async function guardarEnlacesYPreguntas(cap, payload, actorId, transaction) {
  if (payload.enlaces !== undefined) {
    await CapacitacionEnlace.destroy({ where: { capacitacionId: cap.id }, transaction });
    const enlaces = (payload.enlaces || []).filter((e) => e?.url);
    if (enlaces.length) {
      await CapacitacionEnlace.bulkCreate(enlaces.map((e, i) => ({ capacitacionId: cap.id, titulo: e.titulo || null, url: e.url, orden: i, createdBy: actorId })), { transaction });
    }
  }
  if (payload.preguntas !== undefined) {
    const yaRespondieron = await CapacitacionRespuesta.count({
      include: [{ model: CapacitacionPregunta, as: 'pregunta', where: { capacitacionId: cap.id }, attributes: [] }],
      transaction,
    });
    const preguntas = (payload.preguntas || []).filter((p) => p?.texto?.trim());
    if (yaRespondieron) {
      // Con respuestas guardadas no se reemplazan (se perderían): solo se permite dejarlas igual.
      const actuales = await CapacitacionPregunta.findAll({ where: { capacitacionId: cap.id }, order: [['orden', 'ASC']], transaction });
      const igual = actuales.length === preguntas.length && actuales.every((a, i) => a.texto === preguntas[i].texto.trim());
      if (!igual) throw ApiError.badRequest('Ya hay respuestas registradas: no se pueden cambiar las preguntas');
      return;
    }
    await CapacitacionPregunta.destroy({ where: { capacitacionId: cap.id }, transaction });
    if (preguntas.length) {
      await CapacitacionPregunta.bulkCreate(
        preguntas.map((p, i) => ({
          capacitacionId: cap.id,
          texto: p.texto.trim(),
          tipo: p.tipo === 'OPCIONES' ? 'OPCIONES' : 'ABIERTA',
          opciones: p.tipo === 'OPCIONES' ? (p.opciones || []).map((o) => String(o).trim()).filter(Boolean) : null,
          respuestaCorrecta: correctaValida(p),
          orden: i,
          createdBy: actorId,
        })),
        { transaction },
      );
    }
  }
}

// La respuesta correcta solo aplica a preguntas de opciones y debe ser una de ellas.
function correctaValida(p) {
  if (p.tipo !== 'OPCIONES' || !p.respuestaCorrecta) return null;
  const opciones = (p.opciones || []).map((o) => String(o).trim());
  const c = String(p.respuestaCorrecta).trim();
  if (!opciones.includes(c)) throw ApiError.badRequest(`La respuesta correcta de «${p.texto}» debe ser una de sus opciones`);
  return c;
}

// Respuestas obligatorias: una por pregunta; en las de opciones, una de las opciones. Las que tienen respuesta correcta se califican.
function validarRespuestas(preguntas, respuestas = []) {
  const porPregunta = new Map((respuestas || []).map((r) => [r.preguntaUuid, String(r.respuesta ?? '').trim()]));
  return preguntas.map((p) => {
    const valor = porPregunta.get(p.uuid);
    if (!valor) throw ApiError.badRequest(`Responde la pregunta: ${p.texto}`);
    if (p.tipo === 'OPCIONES' && !opcionesDe(p).includes(valor)) throw ApiError.badRequest(`Elige una de las opciones en: ${p.texto}`);
    return { preguntaId: p.id, respuesta: valor, correcta: p.respuestaCorrecta ? valor === p.respuestaCorrecta : null };
  });
}

// Resultado para quien respondió: cada pregunta con su respuesta, si acertó y cuál era la correcta; y la calificación.
function resultadoDe(preguntas, validas) {
  const porId = new Map(validas.map((v) => [v.preguntaId, v]));
  const detalle = preguntas.map((p) => ({
    pregunta: p.texto,
    respuesta: porId.get(p.id)?.respuesta ?? null,
    correcta: porId.get(p.id)?.correcta ?? null,
    respuestaCorrecta: p.respuestaCorrecta || null,
  }));
  const calificables = detalle.filter((d) => d.correcta !== null);
  const aciertos = calificables.filter((d) => d.correcta).length;
  return { detalle, calificacion: calificables.length ? { aciertos, total: calificables.length, porcentaje: Math.round((aciertos / calificables.length) * 100) } : null };
}

async function registrarAsistencia(inv, { metodo, respuestas, registradoPor, distancia = null }) {
  await sequelize.transaction(async (transaction) => {
    await CapacitacionRespuesta.destroy({ where: { invitadoId: inv.id }, transaction });
    if (respuestas.length) await CapacitacionRespuesta.bulkCreate(respuestas.map((r) => ({ ...r, invitadoId: inv.id, createdBy: registradoPor })), { transaction });
    const calificables = respuestas.filter((r) => r.correcta !== null && r.correcta !== undefined);
    await inv.update(
      { asistioEn: new Date(), metodo, registradoPor, distancia, aciertos: calificables.length ? calificables.filter((r) => r.correcta).length : null, calificables: calificables.length || null },
      { transaction },
    );
  });
}

// Con frecuencia, al cerrar una capacitación se programa la siguiente: misma ficha, enlaces, preguntas e invitados (los
// que estaban invitados), con la fecha corrida según la frecuencia, y se envían las invitaciones. Si ya existe, no se repite.
async function programarSiguiente(cap, user) {
  if (!cap.frecuenciaCada || !cap.frecuenciaUnidad) return null;
  const ya = await Capacitacion.findOne({ where: { origenId: cap.id }, attributes: ['id'] });
  if (ya) return null;
  const completa = await Capacitacion.findByPk(cap.id, { include: INCLUDE_DETALLE });
  const nueva = await sequelize.transaction(async (transaction) => {
    const n = await Capacitacion.create(
      {
        ...Object.fromEntries(CAMPOS.map((k) => [k, completa[k] ?? null])),
        frecuencia: textoFrecuencia(completa.frecuenciaCada, completa.frecuenciaUnidad),
        fecha: sumarFrecuencia(completa.fecha, completa.frecuenciaCada, completa.frecuenciaUnidad),
        fincaId: completa.fincaId,
        lugarId: completa.lugarId,
        origenId: completa.id,
        createdBy: completa.createdBy || user.id,
      },
      { transaction },
    );
    const enlaces = ordenar(completa.enlaces);
    if (enlaces.length) await CapacitacionEnlace.bulkCreate(enlaces.map((e, i) => ({ capacitacionId: n.id, titulo: e.titulo, url: e.url, orden: i, createdBy: user.id })), { transaction });
    const preguntas = ordenar(completa.preguntas);
    if (preguntas.length) {
      await CapacitacionPregunta.bulkCreate(
        preguntas.map((p, i) => ({ capacitacionId: n.id, texto: p.texto, tipo: p.tipo, opciones: opcionesDe(p), respuestaCorrecta: p.respuestaCorrecta || null, orden: i, createdBy: user.id })),
        { transaction },
      );
    }
    const invitados = (completa.invitados || []).map((i) => ({ capacitacionId: n.id, userId: i.userId, colaboradorId: i.colaboradorId, createdBy: user.id }));
    if (invitados.length) await CapacitacionInvitado.bulkCreate(invitados, { transaction });
    return n;
  });
  enviarInvitaciones(nueva.id);
  return nueva;
}

// Ficha del colaborador al marcar: si le falta cédula, sexo, cargo o firma se piden en ese momento. Primero se aplican los
// datos que llegaron (actualizando la ficha) y luego se revisa qué sigue faltando. La firma no falta si el usuario vinculado
// tiene firma en su perfil.
async function completarFicha(colaboradorId, datos, actorId) {
  const c = await Colaborador.findByPk(colaboradorId, {
    attributes: ['id', 'uuid', 'nombre', 'apellido', 'documento', 'sexo', 'cargo', 'cargoId', 'userId', 'firmaTrazos'],
    include: [{ model: User, as: 'usuario', attributes: ['id', 'firmaDriveId'] }],
  });
  if (!c) return { faltan: [] };
  if (datos && Object.keys(datos).length) {
    const cambio = { updatedBy: actorId };
    if (datos.documento && !c.documento) {
      await validarDocumentoUnico(datos.documento, c.id);
      cambio.documento = datos.documento.trim();
    }
    if (datos.sexo && !c.sexo) cambio.sexo = datos.sexo;
    if (datos.cargo && !c.cargo) Object.assign(cambio, await resolverCargo(datos.cargo, { crearSiNoExiste: true, actorId }));
    if (datos.firma && !c.firmaTrazos) cambio.firmaTrazos = datos.firma;
    await c.update(cambio);
  }
  const faltan = [];
  if (!c.documento) faltan.push('documento');
  if (!c.sexo) faltan.push('sexo');
  if (!c.cargo) faltan.push('cargo');
  if (!c.firmaTrazos && !c.usuario?.firmaDriveId) faltan.push('firma');
  return { faltan, colaborador: { uuid: c.uuid, nombre: nombreDe(c) } };
}

export const capacitacionService = {
  async listar(query, user) {
    if (!puedeGestionar(user)) throw ApiError.forbidden('No tienes permiso para ver las capacitaciones');
    const where = {};
    if (query.estado) where.estado = query.estado;
    if (query.fincaUuid) {
      const f = await Finca.findOne({ where: { uuid: query.fincaUuid }, attributes: ['id'] });
      where.fincaId = f ? f.id : -1;
    }
    if (query.desde || query.hasta) where.fecha = { ...(query.desde ? { [Op.gte]: query.desde } : {}), ...(query.hasta ? { [Op.lte]: query.hasta } : {}) };
    const filas = await Capacitacion.findAll({
      where,
      include: [
        { model: Finca, as: 'finca', attributes: ['uuid', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugar', attributes: ['uuid', 'nombre'], paranoid: false },
        { model: User, as: 'creador', attributes: ['id', 'uuid', 'nombre', 'apellido', 'cargo', 'firmaDriveId'] },
        { model: CapacitacionPregunta, as: 'preguntas', attributes: ['id'] },
        { model: CapacitacionInvitado, as: 'invitados', attributes: ['id', 'asistioEn'] },
      ],
      order: [['fecha', 'DESC'], ['id', 'DESC']],
    });
    return { items: filas.map((c) => serializar(c, user, { detalle: false })) };
  },

  // Invitaciones sin responder del usuario (campana de la web): no ha aceptado ni rechazado, no ha marcado asistencia y la
  // capacitación no está cerrada. Desaparecen solas al responder, al marcar o al cerrarse.
  async invitacionesPendientes(user) {
    const colab = await Colaborador.findOne({ where: { userId: user.id }, attributes: ['id'] });
    const invs = await CapacitacionInvitado.findAll({
      where: { respuesta: null, asistioEn: null, [Op.or]: [{ userId: user.id }, ...(colab ? [{ colaboradorId: colab.id }] : [])] },
      include: [
        {
          model: Capacitacion,
          as: 'capacitacion',
          required: true,
          where: { estado: { [Op.ne]: 'CERRADA' } },
          attributes: ['uuid', 'tema', 'fecha', 'hora', 'estado'],
          include: [
            { model: Finca, as: 'finca', attributes: ['nombre'] },
            { model: AsistenciaLugar, as: 'lugar', attributes: ['nombre'], paranoid: false },
          ],
        },
      ],
    });
    return invs
      .map((i) => ({
        uuid: i.capacitacion.uuid,
        tema: i.capacitacion.tema,
        fecha: i.capacitacion.fecha,
        hora: i.capacitacion.hora,
        estado: i.capacitacion.estado,
        lugar: i.capacitacion.finca?.nombre || i.capacitacion.lugar?.nombre || null,
      }))
      .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  },

  // El invitado acepta o rechaza la invitación (se puede cambiar mientras la capacitación no esté cerrada).
  async responderInvitacion(uuid, respuesta, user) {
    const cap = await findOrFail(uuid);
    if (cap.estado === 'CERRADA') throw ApiError.badRequest('La capacitación está cerrada');
    const inv = await invitacionDe(cap, user);
    if (!inv) throw ApiError.forbidden('No estás invitado a esta capacitación');
    await CapacitacionInvitado.update({ respuesta, respondidaEn: new Date(), updatedBy: user.id }, { where: { id: inv.id } });
    return this.invitacionesPendientes(user);
  },

  // Para App Finca: las capacitaciones abiertas o programadas donde está invitado, y las que creó (sin cerrar).
  async mias(user) {
    const colab = await Colaborador.findOne({ where: { userId: user.id }, attributes: ['id'] });
    const invitaciones = await CapacitacionInvitado.findAll({
      where: { [Op.or]: [{ userId: user.id }, ...(colab ? [{ colaboradorId: colab.id }] : [])] },
      attributes: ['capacitacionId', 'asistioEn'],
    });
    const ids = invitaciones.map((i) => i.capacitacionId);
    const filas = await Capacitacion.findAll({
      where: { estado: { [Op.ne]: 'CERRADA' }, [Op.or]: [{ createdBy: user.id }, ...(ids.length ? [{ id: ids }] : [])] },
      include: [
        { model: Finca, as: 'finca', attributes: ['uuid', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugar', attributes: ['uuid', 'nombre'], paranoid: false },
        { model: User, as: 'creador', attributes: ['id', 'uuid', 'nombre', 'apellido', 'cargo', 'firmaDriveId'] },
        { model: CapacitacionPregunta, as: 'preguntas', attributes: ['id'] },
        { model: CapacitacionInvitado, as: 'invitados', attributes: ['id', 'asistioEn'] },
      ],
      order: [['fecha', 'ASC'], ['id', 'ASC']],
    });
    const marcada = new Map(invitaciones.map((i) => [i.capacitacionId, i.asistioEn]));
    return {
      items: filas.map((c) => ({
        ...serializar(c, user, { detalle: false }),
        soyInvitado: marcada.has(c.id),
        miAsistencia: marcada.get(c.id) || null,
      })),
    };
  },

  async detalle(uuid, user) {
    const cap = await findOrFail(uuid);
    const inv = await invitacionDe(cap, user);
    if (!inv && !puedeGestionar(user) && !esCreador(cap, user)) throw ApiError.forbidden('No estás invitado a esta capacitación');
    return {
      ...serializar(cap, user),
      soyInvitado: Boolean(inv),
      miAsistencia: inv?.asistioEn || null,
      miCalificacion: inv?.asistioEn ? calificacionDe(inv) : null,
    };
  },

  // A quién se puede invitar: colaboradores activos de su alcance (con o sin usuario) y usuarios activos.
  async candidatos(user) {
    if (!puedeGestionar(user)) throw ApiError.forbidden('No tienes permiso para programar capacitaciones');
    const alcance = alcanceColaboradores(user, 'ver', null, { porPermisos: false });
    const [colabs, usuarios, lugares] = await Promise.all([
      Colaborador.findAll({
        where: { estado: true, ...(alcance || {}) },
        attributes: ['uuid', 'nombre', 'apellido', 'documento', 'cargo', 'userId'],
        include: [
          { model: Finca, as: 'finca', attributes: ['nombre'] },
          { model: ColaboradorRostro, as: 'rostros', attributes: ['id'], required: false },
        ],
        order: [['nombre', 'ASC']],
      }),
      User.findAll({ where: { estado: true }, attributes: ['uuid', 'nombre', 'apellido', 'email', 'cargo'], order: [['nombre', 'ASC']] }),
      AsistenciaLugar.findAll({ attributes: ['uuid', 'nombre', 'tipo'], order: [['nombre', 'ASC']] }),
    ]);
    return {
      colaboradores: colabs.map((c) => ({
        uuid: c.uuid,
        nombre: nombreDe(c),
        documento: c.documento,
        cargo: c.cargo,
        fincaNombre: c.finca?.nombre || null,
        tieneUsuario: Boolean(c.userId),
        tieneRostro: (c.rostros || []).length > 0,
      })),
      usuarios: usuarios.map((u) => ({ uuid: u.uuid, nombre: nombreDe(u), email: u.email, cargo: u.cargo })),
      // Lugares (oficinas, plantas...) donde también se puede dictar la capacitación, además de las fincas.
      lugares: lugares.map((l) => ({ uuid: l.uuid, nombre: l.nombre, tipo: l.tipo })),
    };
  },

  async crear(payload, user) {
    if (!puedeGestionar(user)) throw ApiError.forbidden('No tienes permiso para programar capacitaciones');
    const ubic = await resolverUbicacion(payload);
    const uuid = await sequelize.transaction(async (transaction) => {
      const cap = await Capacitacion.create({ ...datosDe(payload), ...ubic, createdBy: user.id }, { transaction });
      await guardarEnlacesYPreguntas(cap, payload, user.id, transaction);
      await guardarInvitados(cap, payload, user.id, transaction);
      return cap;
    });
    enviarInvitaciones(uuid.id);
    return this.detalle(uuid.uuid, user);
  },

  async actualizar(uuid, payload, user) {
    const cap = await Capacitacion.findOne({ where: { uuid } });
    if (!cap) throw ApiError.notFound('Capacitación no encontrada');
    if (!puedeGestionar(user) && !esCreador(cap, user)) throw ApiError.forbidden('No puedes editar esta capacitación');
    if (cap.estado === 'CERRADA') throw ApiError.badRequest('La capacitación está cerrada');
    const ubic = await resolverUbicacion(payload);
    const nuevosIds = await sequelize.transaction(async (transaction) => {
      await cap.update({ ...datosDe(payload), ...ubic, updatedBy: user.id }, { transaction });
      await guardarEnlacesYPreguntas(cap, payload, user.id, transaction);
      if (payload.userUuids !== undefined || payload.colaboradorUuids !== undefined) return guardarInvitados(cap, payload, user.id, transaction);
      return [];
    });
    // Solo a los que se agregaron en esta edición.
    if (nuevosIds.length) enviarInvitaciones(cap.id, nuevosIds);
    return this.detalle(uuid, user);
  },

  async eliminar(uuid, user) {
    const cap = await Capacitacion.findOne({ where: { uuid } });
    if (!cap) throw ApiError.notFound('Capacitación no encontrada');
    if (!puedeGestionar(user) && !esCreador(cap, user)) throw ApiError.forbidden('No puedes eliminar esta capacitación');
    await cap.update({ deletedBy: user.id });
    await cap.destroy();
  },

  async cambiarEstado(uuid, estado, user) {
    const cap = await Capacitacion.findOne({ where: { uuid } });
    if (!cap) throw ApiError.notFound('Capacitación no encontrada');
    if (!esCreador(cap, user) && !esAdmin(user) && !puedeGestionar(user)) throw ApiError.forbidden('Solo quien programó la capacitación puede habilitarla o cerrarla');
    if (estado === 'ABIERTA') await cap.update({ estado, habilitadaEn: cap.habilitadaEn || new Date(), cerradaEn: null, updatedBy: user.id });
    else {
      if (!cap.firmaCapacitador) throw ApiError.badRequest('Firma la capacitación antes de cerrarla');
      await cap.update({ estado, cerradaEn: new Date(), updatedBy: user.id });
      await programarSiguiente(cap, user);
      // Al cerrarse, la invitación desaparece de la campana de quienes no habían respondido.
      const invs = await CapacitacionInvitado.findAll({ where: { capacitacionId: cap.id }, include: [{ model: Colaborador, as: 'colaborador', attributes: ['userId'] }] });
      avisarCampana(invs.map((i) => i.userId || i.colaborador?.userId));
    }
    return this.detalle(uuid, user);
  },

  // Firma del capacitador (App Finca): la dibuja quien la programó o quien gestiona; se puede volver a firmar mientras no esté cerrada.
  async firmar(uuid, { firma }, user) {
    const cap = await Capacitacion.findOne({ where: { uuid } });
    if (!cap) throw ApiError.notFound('Capacitación no encontrada');
    if (!esCreador(cap, user) && !puedeGestionar(user)) throw ApiError.forbidden('Solo quien programó la capacitación puede firmarla');
    if (cap.estado === 'CERRADA') throw ApiError.badRequest('La capacitación está cerrada');
    const redondear = (n) => Math.round(n * 10) / 10;
    const limpia = { ancho: redondear(firma.ancho), alto: redondear(firma.alto), trazos: firma.trazos.map((t) => t.map(([x, y]) => [redondear(x), redondear(y)])) };
    await cap.update({ firmaCapacitador: limpia, firmaCapacitadorEn: new Date(), firmaCapacitadorPor: user.id, updatedBy: user.id });
    return this.detalle(uuid, user);
  },

  // El invitado marca su propia asistencia (App Finca), respondiendo las preguntas.
  async marcar(uuid, { respuestas, datos }, user) {
    const cap = await findOrFail(uuid);
    if (cap.estado !== 'ABIERTA') throw ApiError.badRequest('La marcación de esta capacitación no está habilitada');
    const inv = await invitacionDe(cap, user);
    if (!inv) throw ApiError.forbidden('No estás invitado a esta capacitación');
    if (inv.asistioEn) return { yaMarcada: true, asistioEn: inv.asistioEn };
    const validas = validarRespuestas(ordenar(cap.preguntas), respuestas);
    // Su ficha de colaborador (por la invitación o por su usuario): si le faltan datos, se piden antes de registrar.
    const fichaId = inv.colaboradorId || (await Colaborador.findOne({ where: { userId: user.id }, attributes: ['id'] }))?.id;
    if (fichaId) {
      const { faltan, colaborador } = await completarFicha(fichaId, datos, user.id);
      if (faltan.length) return { estado: 'FALTAN_DATOS', faltan, nombre: colaborador.nombre };
    }
    await registrarAsistencia(inv, { metodo: 'APP', respuestas: validas, registradoPor: user.id });
    return { yaMarcada: false, asistioEn: inv.asistioEn, ...resultadoDe(ordenar(cap.preguntas), validas) };
  },

  // Asistencia con reconocimiento facial: la toma quien la programó, quien gestiona o cualquier usuario invitado, desde su
  // celular. Se reconoce entre TODOS los colaboradores activos con rostro enrolado; si el reconocido no estaba invitado, se
  // agrega como invitado al registrarlo.
  async marcarBiometrico(uuid, { descriptor, respuestas, datos }, user) {
    const cap = await findOrFail(uuid);
    const yo = await invitacionDe(cap, user);
    if (!esCreador(cap, user) && !puedeGestionar(user) && !(yo && yo.userId === user.id)) {
      throw ApiError.forbidden('Solo quien programó la capacitación o un usuario invitado puede tomar la asistencia');
    }
    if (cap.estado !== 'ABIERTA') throw ApiError.badRequest('La marcación de esta capacitación no está habilitada');
    if (!descriptorValido(descriptor)) throw ApiError.badRequest('Rostro no válido, intenta de nuevo');
    const conRostro = await Colaborador.findAll({
      where: { estado: true },
      attributes: ['id', 'uuid', 'nombre', 'apellido', 'userId'],
      include: [{ model: ColaboradorRostro, as: 'rostros', attributes: ['descriptor'], required: true }],
    });
    const candidatos = conRostro.map((c) => ({
      id: c.id,
      uuid: c.uuid,
      userId: c.userId,
      nombre: nombreDe(c),
      vectores: c.rostros.map((r) => (typeof r.descriptor === 'string' ? JSON.parse(r.descriptor) : r.descriptor)),
    }));
    if (!candidatos.length) throw ApiError.badRequest('No hay colaboradores con el rostro registrado');
    const r = identificar(descriptor, candidatos);
    if (r.estado !== 'VERIFICADA') {
      return { estado: r.estado === 'AMBIGUA' ? 'AMBIGUA' : 'NO_RECONOCIDA', mensaje: 'No se reconoció el rostro. Intenta de nuevo con buena luz.' };
    }
    const c = r.mejor.candidato;
    // Su invitación (por ficha o por su usuario); si no estaba invitado, se agrega ahora.
    let inv = (cap.invitados || []).find((i) => i.colaboradorId === c.id || (c.userId && i.userId === c.userId));
    if (inv?.asistioEn) return { estado: 'YA_MARCADA', nombre: c.nombre, asistioEn: inv.asistioEn };
    const validas = validarRespuestas(ordenar(cap.preguntas), respuestas);
    // Si a su ficha le faltan datos, se piden (la app reenvía el mismo rostro con los datos) antes de registrar.
    const { faltan } = await completarFicha(c.id, datos, user.id);
    if (faltan.length) return { estado: 'FALTAN_DATOS', faltan, nombre: c.nombre };
    if (!inv) inv = await CapacitacionInvitado.create({ capacitacionId: cap.id, colaboradorId: c.id, userId: c.userId || null, createdBy: user.id });
    await registrarAsistencia(inv, { metodo: 'BIOMETRICO', respuestas: validas, registradoPor: user.id, distancia: r.mejor.distancia });
    return { estado: 'MARCADA', nombre: c.nombre, asistioEn: inv.asistioEn, agregado: !cap.invitados.some((i) => i.id === inv.id), ...resultadoDe(ordenar(cap.preguntas), validas) };
  },
};

export default capacitacionService;

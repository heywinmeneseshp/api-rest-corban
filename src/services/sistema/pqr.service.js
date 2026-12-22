import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Pqr, PqrMensaje, PqrAdjunto, PqrCopia, User } from '../../database/associations.js';
import { cargarSoportesPqr, descargarArchivoDeDrive } from '../googleDrive/cargueFotosLabor.js';
import { ApiError } from '../../utils/ApiError.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { pushService } from './push.service.js';
import { mailService } from './mail.service.js';
import { logger } from '../../utils/logger.js';

// PQRS (como en Logística):
// - Todos envían y ven las suyas y aquellas en las que están en copia. Quien tiene `pqr.gestionar` ve todas,
//   responde y cambia el estado.
// - Copias: las pone quien la envía (al crearla o mientras no esté cerrada) o quien la gestiona. Quien la envió
//   puede quitar una copia puesta por error hasta que haya un mensaje después de agregarla; desde ahí, solo quien gestiona.
// - Turnos: quien la envió y los usuarios en copia son un solo lado (solicitante). Si el último mensaje (o la
//   descripción) es de ese lado, esperan la respuesta de quien gestiona; mientras tanto, el autor de ese último
//   mensaje puede complementarlo.
// - Cerrada: nadie escribe; quien la gestiona la pasa a «En proceso» para volver a escribir.
// - Novedades: una PQRS tiene novedades para un usuario si alguien más la cambió después de la última vez que la abrió.
export const TIPOS_PQR = ['PETICION', 'QUEJA', 'RECLAMO', 'SUGERENCIA'];
export const ESTADOS_PQR = ['ABIERTA', 'EN_PROCESO', 'CERRADA'];

const TIPO_TEXTO = { PETICION: 'Petición', QUEJA: 'Queja', RECLAMO: 'Reclamo', SUGERENCIA: 'Sugerencia' };
const ESTADO_TEXTO = { ABIERTA: 'Abierta', EN_PROCESO: 'En proceso', CERRADA: 'Cerrada' };

const USUARIO_ATTRS = ['id', 'uuid', 'nombre', 'apellido', 'usuario', 'email'];
const nombre = (u) => (u ? [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario || u.email : null);
const esGestor = (user) => (user?.permissions || []).includes(PERMISSIONS.PQR_GESTIONAR);

const adjuntoDto = (a) => ({ uuid: a.uuid, nombre: a.nombreOriginal, mime: a.mime });

// Con novedades para :u: la cambió otra persona después de la última vez que :u la abrió.
const SQL_NOVEDAD = `(p.actualizado_por_id <> :u AND NOT EXISTS (SELECT 1 FROM pqr_vistas v WHERE v.pqr_id = p.id AND v.usuario_id = :u AND v.visto_en >= p.actualizado_en))`;
const SQL_PROPIAS = '(p.usuario_id = :u OR EXISTS (SELECT 1 FROM pqr_copias c WHERE c.pqr_id = p.id AND c.usuario_id = :u))';

const seguidoresDe = (p) => new Set([p.usuarioId, ...(p.copias || []).map((c) => c.usuarioId)]);

// Estado de la conversación para el usuario.
function turnoDe(p, user) {
  const seguidores = seguidoresDe(p);
  const ultimo = (p.mensajes || []).slice().sort((a, b) => a.id - b.id).pop() || null;
  const autor = ultimo ? ultimo.usuarioId : p.usuarioId;
  const cerrada = p.estado === 'CERRADA';
  const esperando = seguidores.has(user.id) && seguidores.has(autor);
  return {
    seguidores,
    ultimo,
    puedeEscribir: !cerrada && !esperando,
    esperando: !cerrada && esperando,
    puedeComplementar: !cerrada && esperando && autor === user.id,
  };
}

// Copia «fija»: ya hubo un mensaje después de ponerla (desde ahí solo quien gestiona la quita).
const copiaFija = (p, c) => (p.mensajes || []).some((m) => new Date(m.createdAt) > new Date(c.createdAt));

const dto = (p, user, { conDetalle = false } = {}) => {
  const base = {
    uuid: p.uuid,
    numero: p.numero,
    tipo: p.tipo,
    asunto: p.asunto,
    descripcion: p.descripcion,
    estado: p.estado,
    usuario: p.usuario ? { uuid: p.usuario.uuid, nombre: nombre(p.usuario) } : null,
    creadaEn: p.createdAt,
    actualizadaEn: p.actualizadoEn || p.updatedAt,
    cerradaEn: p.cerradaEn,
    ...(p.get('cantidadRespuestas') !== undefined ? { cantidadRespuestas: Number(p.get('cantidadRespuestas') || 0) } : {}),
    ...(p.get('cantidadAdjuntos') !== undefined ? { cantidadAdjuntos: Number(p.get('cantidadAdjuntos') || 0) } : {}),
    ...(p.get('nueva') !== undefined ? { nueva: Number(p.get('nueva')) > 0 } : {}),
  };
  if (!conDetalle) return base;
  const turno = turnoDe(p, user);
  const gestor = esGestor(user);
  const duenio = p.usuarioId === user.id;
  return {
    ...base,
    mensajes: (p.mensajes || [])
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((m) => ({
        uuid: m.uuid,
        mensaje: m.mensaje,
        // Rol visible del autor: GESTION (quien gestiona), COPIA (en copia) o SOLICITANTE (quien la envió).
        rol: !turno.seguidores.has(m.usuarioId) ? 'GESTION' : m.usuarioId === p.usuarioId ? 'SOLICITANTE' : 'COPIA',
        esRespuesta: !turno.seguidores.has(m.usuarioId),
        propio: m.usuarioId === user.id,
        usuario: nombre(m.usuario),
        fecha: m.createdAt,
        soportes: (p.adjuntos || []).filter((a) => a.mensajeId === m.id).map(adjuntoDto),
      })),
    soportes: (p.adjuntos || []).filter((a) => !a.mensajeId).map(adjuntoDto),
    copias: (p.copias || [])
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((c) => ({ uuid: c.usuario?.uuid, nombre: nombre(c.usuario), usuario: c.usuario?.usuario, fija: copiaFija(p, c) })),
    esGestor: gestor,
    esSolicitante: duenio,
    puedeEscribir: turno.puedeEscribir,
    esperando: turno.esperando,
    puedeComplementar: turno.puedeComplementar,
    puedeCopiar: gestor || (duenio && p.estado !== 'CERRADA'),
    puedeQuitarCopias: gestor,
  };
};

async function cargar(uuid, { transaction } = {}) {
  const p = await Pqr.findOne({
    where: { uuid },
    include: [
      { model: User, as: 'usuario', attributes: USUARIO_ATTRS },
      { model: PqrMensaje, as: 'mensajes', include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS }] },
      { model: PqrAdjunto, as: 'adjuntos', required: false },
      { model: PqrCopia, as: 'copias', required: false, include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS }] },
    ],
    transaction,
  });
  if (!p) throw ApiError.notFound('PQR no encontrada');
  return p;
}

async function pqrAccesible(uuid, user, opciones) {
  const p = await cargar(uuid, opciones);
  if (!esGestor(user) && !seguidoresDe(p).has(user.id)) throw ApiError.forbidden('No puedes ver esta PQR');
  return p;
}

const marcarCambio = (p, userId, transaction) => p.update({ actualizadoPorId: userId, actualizadoEn: new Date(), updatedBy: userId }, { transaction });

// Avisos (campana/celular y correo). Nunca hacen fallar la acción.
async function avisar(fn) {
  try {
    await fn();
  } catch (error) {
    logger.error('No se pudo enviar el aviso de PQR', { message: error.message });
  }
}

const filasSoportes = (subidos, p, mensajeId, userId) => subidos.map((a) => ({ ...a, pqrId: p.id, mensajeId, createdBy: userId }));

async function correosDe(ids) {
  if (!ids.length) return [];
  const us = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['email'] });
  return [...new Set(us.map((u) => u.email).filter(Boolean))];
}

// Usuarios en copia recibidos como uuids (arreglo o JSON del formulario con archivos): existentes, activos, sin el dueño.
async function idsDeCopias(lista, duenioId, { permitidos = [] } = {}) {
  let v = lista;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      v = [];
    }
  }
  const uuids = [...new Set((Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 20);
  if (!uuids.length) return [];
  const us = await User.findAll({ where: { uuid: { [Op.in]: uuids } }, attributes: ['id', 'estado'] });
  if (us.length !== uuids.length) throw ApiError.badRequest('Uno de los usuarios en copia no existe');
  // Un usuario inactivo que ya estaba en copia se conserva; no se agregan nuevos inactivos.
  return us.filter((u) => u.id !== duenioId && (u.estado || permitidos.includes(u.id))).map((u) => u.id);
}

const textoAdjuntos = (n) => (n ? `Adjuntó ${n === 1 ? 'un archivo' : `${n} archivos`}` : '');

export const pqrService = {
  esGestor,

  // Usuarios para poner en copia (cualquier usuario autenticado).
  async usuarios() {
    const us = await User.findAll({ where: { estado: true }, attributes: USUARIO_ATTRS, order: [['nombre', 'ASC'], ['apellido', 'ASC']] });
    return us.map((u) => ({ uuid: u.uuid, nombre: nombre(u), usuario: u.usuario }));
  },

  // PQRS con novedades sin ver (para el contador del menú).
  async novedades(user) {
    const [r] = await sequelize.query(
      `SELECT COUNT(*) n FROM pqrs p WHERE p.deleted_at IS NULL AND ${SQL_NOVEDAD}${esGestor(user) ? '' : ` AND ${SQL_PROPIAS}`}`,
      { replacements: { u: user.id }, type: QueryTypes.SELECT },
    );
    return { total: Number(r?.n || 0) };
  },

  async listar(user, { vista, estado, tipo, buscar } = {}) {
    const todas = vista === 'todas' && esGestor(user);
    const u = sequelize.escape(user.id);
    const where = {
      ...(todas ? {} : { [Op.and]: [sequelize.literal(SQL_PROPIAS.replaceAll(':u', u).replaceAll('p.', '`Pqr`.'))] }),
      ...(estado ? { estado } : {}),
      ...(tipo ? { tipo } : {}),
      ...(buscar
        ? {
            [Op.or]: [
              { asunto: { [Op.like]: `%${buscar}%` } },
              { descripcion: { [Op.like]: `%${buscar}%` } },
              ...(/^\d+$/.test(String(buscar).trim()) ? [{ numero: Number(buscar) }] : []),
            ],
          }
        : {}),
    };
    const filas = await Pqr.findAll({
      where,
      attributes: {
        include: [
          [sequelize.literal('(SELECT COUNT(*) FROM pqr_mensajes m WHERE m.pqr_id = `Pqr`.`id` AND m.es_respuesta = 1)'), 'cantidadRespuestas'],
          [sequelize.literal('(SELECT COUNT(*) FROM pqr_adjuntos a WHERE a.pqr_id = `Pqr`.`id`)'), 'cantidadAdjuntos'],
          [sequelize.literal(SQL_NOVEDAD.replaceAll(':u', u).replaceAll('p.', '`Pqr`.')), 'nueva'],
        ],
      },
      include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS }],
      order: [['id', 'DESC']],
      limit: 500,
    });
    return { items: filas.map((p) => dto(p, user)), esGestor: esGestor(user) };
  },

  // Archivo de un soporte (para verlo sin salir de la app): solo si se puede ver su PQRS.
  async descargarSoporte(adjuntoUuid, user) {
    const a = await PqrAdjunto.findOne({ where: { uuid: adjuntoUuid } });
    if (!a) throw ApiError.notFound('Soporte no encontrado');
    const p = await Pqr.findByPk(a.pqrId, { attributes: ['uuid'] });
    await pqrAccesible(p?.uuid, user);
    const archivo = await descargarArchivoDeDrive(a.idDrive);
    return { ...archivo, nombre: a.nombreOriginal, mime: a.mime };
  },

  // Abrirla la marca como vista para quien la abre.
  async detalle(uuid, user) {
    const p = await pqrAccesible(uuid, user);
    await sequelize.query(
      `INSERT INTO pqr_vistas (pqr_id, usuario_id, visto_en) VALUES (:p, :u, NOW(3)) ON DUPLICATE KEY UPDATE visto_en = NOW(3)`,
      { replacements: { p: p.id, u: user.id } },
    );
    return dto(p, user, { conDetalle: true });
  },

  async crear({ tipo, asunto, descripcion, copias }, user, archivos = []) {
    const idsCopias = await idsDeCopias(copias, user.id);
    const p = await sequelize.transaction(async (transaction) => {
      const ultimo = await Pqr.max('numero', { paranoid: false, transaction, lock: transaction.LOCK.UPDATE });
      const nueva = await Pqr.create(
        { numero: (ultimo || 0) + 1, tipo, asunto, descripcion, usuarioId: user.id, createdBy: user.id, actualizadoPorId: user.id, actualizadoEn: new Date() },
        { transaction },
      );
      if (idsCopias.length) await PqrCopia.bulkCreate(idsCopias.map((id) => ({ pqrId: nueva.id, usuarioId: id, agregadoPorId: user.id })), { transaction });
      return nueva;
    });
    // La PQRS ya quedó guardada: si Drive falla no se devuelve error (al reintentar se duplicaría), se avisa para adjuntarlos en la conversación.
    let avisoSoportes = null;
    if (archivos?.length) {
      try {
        const { archivos: subidos } = await cargarSoportesPqr({ numero: p.numero }, archivos);
        await PqrAdjunto.bulkCreate(filasSoportes(subidos, p, null, user.id));
      } catch (error) {
        logger.error('No se pudieron guardar los soportes de la PQR', { numero: p.numero, message: error.message });
        avisoSoportes = 'La PQRS se envió, pero no se pudieron guardar los archivos. Adjúntalos de nuevo en la conversación.';
      }
    }
    const autor = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
    await avisar(async () => {
      const gestores = await pushService.usuariosConPermiso(PERMISSIONS.PQR_GESTIONAR, { excluirUserId: user.id });
      await pushService.enviarAUsuarios(gestores, {
        titulo: `Nueva PQRS N.° ${p.numero}: ${TIPO_TEXTO[tipo]}`,
        cuerpo: `${nombre(autor)} · ${asunto}`,
        data: { tipo: 'PQR', pqrUuid: p.uuid },
      });
      await mailService.sendAvisoPqr({
        destinatarios: await correosDe(gestores),
        titulo: `Nueva PQRS N.° ${p.numero}`,
        intro: `${nombre(autor)} envió una nueva ${TIPO_TEXTO[tipo].toLowerCase()}.`,
        numero: p.numero,
        tipo: TIPO_TEXTO[tipo],
        asunto,
        mensaje: descripcion,
        estado: ESTADO_TEXTO[p.estado],
        pqrUuid: p.uuid,
      });
      const copiados = idsCopias.filter((id) => !gestores.includes(id));
      if (copiados.length) {
        await pushService.enviarAUsuarios(copiados, {
          titulo: `Te pusieron en copia: PQRS N.° ${p.numero}`,
          cuerpo: `${nombre(autor)} · ${asunto}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        });
      }
    });
    return { ...(await this.detalle(p.uuid, user)), avisoSoportes };
  },

  // Mensaje en la conversación (y, para quien gestiona, cambio de estado en el mismo envío o solo el estado).
  async responder(uuid, { mensaje, estado }, user, archivos = []) {
    const p = await pqrAccesible(uuid, user);
    const gestor = esGestor(user);
    if (estado && !gestor) throw ApiError.forbidden('Solo quien gestiona las PQRS cambia el estado');
    const texto = String(mensaje || '').trim();
    const conMensaje = Boolean(texto || archivos?.length);
    if (!conMensaje && (!estado || estado === p.estado)) throw ApiError.badRequest('Escribe un mensaje o adjunta un soporte');
    // Reabrir (pasarla a Abierta o En proceso) y escribir en el mismo envío es válido para quien gestiona.
    const reabre = p.estado === 'CERRADA' && estado && estado !== 'CERRADA';
    if (conMensaje) {
      if (p.estado === 'CERRADA' && !reabre) throw ApiError.badRequest('La PQRS está cerrada: para escribir, quien la gestiona debe pasarla a «En proceso»');
      const turno = turnoDe(reabre ? { ...p.get(), mensajes: p.mensajes, copias: p.copias, estado: estado } : p, user);
      if (!turno.puedeEscribir) throw ApiError.forbidden('Debes esperar la respuesta de quien gestiona la PQRS. Puedes complementar tu último mensaje.');
    }
    const seguidores = seguidoresDe(p);
    const esRespuesta = !seguidores.has(user.id);
    // Los archivos se suben antes de guardar el mensaje: si Drive falla no queda nada a medias y se puede reintentar.
    const subidos = archivos?.length ? (await cargarSoportesPqr({ numero: p.numero }, archivos)).archivos : [];
    const nuevoEstado = estado || (esRespuesta && conMensaje && p.estado === 'ABIERTA' ? 'EN_PROCESO' : p.estado);
    await sequelize.transaction(async (transaction) => {
      const m = conMensaje ? await PqrMensaje.create({ pqrId: p.id, usuarioId: user.id, mensaje: texto, esRespuesta }, { transaction }) : null;
      if (subidos.length) await PqrAdjunto.bulkCreate(filasSoportes(subidos, p, m.id, user.id), { transaction });
      if (nuevoEstado !== p.estado) {
        await p.update({ estado: nuevoEstado, cerradaEn: nuevoEstado === 'CERRADA' ? new Date() : null }, { transaction });
      }
      await marcarCambio(p, user.id, transaction);
    });
    const adjuntos = textoAdjuntos(subidos.length);
    const quien = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
    await avisar(async () => {
      if (esRespuesta) {
        // Respuesta o cambio de estado de quien gestiona: se avisa a quien la envió y a los usuarios en copia.
        const ids = [...seguidores];
        const titulo = conMensaje ? `Respuesta a la PQRS N.° ${p.numero}` : `PQRS N.° ${p.numero}: ${ESTADO_TEXTO[nuevoEstado]}`;
        await pushService.enviarAUsuarios(ids, {
          titulo,
          cuerpo: texto ? texto.slice(0, 200) : adjuntos || `Estado: ${ESTADO_TEXTO[nuevoEstado]}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        });
        await mailService.sendAvisoPqr({
          destinatarios: await correosDe(ids),
          titulo,
          intro: conMensaje ? `${nombre(quien)} respondió la ${TIPO_TEXTO[p.tipo].toLowerCase()}.` : `${nombre(quien)} cambió el estado a ${ESTADO_TEXTO[nuevoEstado]}.`,
          numero: p.numero,
          tipo: TIPO_TEXTO[p.tipo],
          asunto: p.asunto,
          mensaje: [texto, adjuntos && `${adjuntos}. Ábrela para verlos.`].filter(Boolean).join('\n\n') || null,
          estado: ESTADO_TEXTO[nuevoEstado],
          pqrUuid: p.uuid,
        });
      } else if (conMensaje) {
        // Escribió el lado solicitante: se avisa a quienes gestionan y a los demás del lado solicitante.
        const gestores = await pushService.usuariosConPermiso(PERMISSIONS.PQR_GESTIONAR, { excluirUserId: user.id });
        const ids = [...new Set([...gestores, ...[...seguidores].filter((id) => id !== user.id)])];
        await pushService.enviarAUsuarios(ids, {
          titulo: `PQRS N.° ${p.numero}: nuevo mensaje`,
          cuerpo: `${nombre(quien)} · ${(texto || adjuntos).slice(0, 180)}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        });
      }
    });
    return dto(await pqrAccesible(uuid, user), user, { conDetalle: true });
  },

  // Complementar el último mensaje propio (texto y/o soportes) mientras se espera la respuesta.
  async complementar(uuid, { mensaje }, user, archivos = []) {
    const p = await pqrAccesible(uuid, user);
    const turno = turnoDe(p, user);
    if (!turno.puedeComplementar) throw ApiError.forbidden('Solo puedes complementar tu último mensaje mientras esperas la respuesta');
    const extra = String(mensaje || '').trim();
    if (!extra && !archivos?.length) throw ApiError.badRequest('Escribe el complemento o adjunta un soporte');
    const subidos = archivos?.length ? (await cargarSoportesPqr({ numero: p.numero }, archivos)).archivos : [];
    await sequelize.transaction(async (transaction) => {
      if (extra) {
        if (turno.ultimo) await turno.ultimo.update({ mensaje: [turno.ultimo.mensaje, extra].filter(Boolean).join('\n\n').slice(0, 10000) }, { transaction });
        else await p.update({ descripcion: [p.descripcion, extra].join('\n\n').slice(0, 10000) }, { transaction });
      }
      if (subidos.length) await PqrAdjunto.bulkCreate(filasSoportes(subidos, p, turno.ultimo?.id || null, user.id), { transaction });
      await marcarCambio(p, user.id, transaction);
    });
    const quien = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
    await avisar(async () => {
      // A quienes gestionan y a los demás del lado solicitante (quien la envió y los usuarios en copia).
      const gestores = await pushService.usuariosConPermiso(PERMISSIONS.PQR_GESTIONAR, { excluirUserId: user.id });
      const ids = [...new Set([...gestores, ...[...seguidoresDe(p)].filter((id) => id !== user.id)])];
      await pushService.enviarAUsuarios(ids, {
        titulo: `PQRS N.° ${p.numero}: complementó su mensaje`,
        cuerpo: `${nombre(quien)} · ${(extra || textoAdjuntos(subidos.length)).slice(0, 180)}`,
        data: { tipo: 'PQR', pqrUuid: p.uuid },
      });
    });
    return dto(await pqrAccesible(uuid, user), user, { conDetalle: true });
  },

  // Reemplaza los usuarios en copia. Quien gestiona, o quien la envió mientras no esté cerrada.
  async cambiarCopias(uuid, { usuarios }, user) {
    const p = await pqrAccesible(uuid, user);
    const gestor = esGestor(user);
    if (!gestor && !(p.usuarioId === user.id && p.estado !== 'CERRADA')) throw ApiError.forbidden('No puedes cambiar los usuarios en copia de esta PQR');
    const antes = (p.copias || []).map((c) => c.usuarioId);
    const nuevos = await idsDeCopias(usuarios, p.usuarioId, { permitidos: antes });
    if (!gestor && (p.copias || []).some((c) => copiaFija(p, c) && !nuevos.includes(c.usuarioId))) {
      throw ApiError.forbidden('Ese usuario ya está fijo en copia: solo quien gestiona la PQRS puede quitarlo');
    }
    const agregados = nuevos.filter((id) => !antes.includes(id));
    const quitados = antes.filter((id) => !nuevos.includes(id));
    if (!agregados.length && !quitados.length) return dto(p, user, { conDetalle: true });
    await sequelize.transaction(async (transaction) => {
      if (quitados.length) await PqrCopia.destroy({ where: { pqrId: p.id, usuarioId: { [Op.in]: quitados } }, transaction });
      if (agregados.length) await PqrCopia.bulkCreate(agregados.map((id) => ({ pqrId: p.id, usuarioId: id, agregadoPorId: user.id })), { transaction });
      await marcarCambio(p, user.id, transaction);
    });
    if (agregados.length) {
      const quien = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
      await avisar(() =>
        pushService.enviarAUsuarios(agregados, {
          titulo: `Te pusieron en copia: PQRS N.° ${p.numero}`,
          cuerpo: `${nombre(quien)} · ${p.asunto}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        }),
      );
    }
    return dto(await pqrAccesible(uuid, user), user, { conDetalle: true });
  },
};

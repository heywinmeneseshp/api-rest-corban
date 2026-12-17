import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Pqr, PqrMensaje, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { pushService } from './push.service.js';
import { mailService } from './mail.service.js';
import { logger } from '../../utils/logger.js';

// PQR: todos los usuarios envían y ven las suyas; quien tiene `pqr.gestionar` ve todas, responde y cambia el estado.
export const TIPOS_PQR = ['PETICION', 'QUEJA', 'RECLAMO', 'SUGERENCIA'];
export const ESTADOS_PQR = ['ABIERTA', 'EN_PROCESO', 'CERRADA'];
const TIPO_TEXTO = { PETICION: 'Petición', QUEJA: 'Queja', RECLAMO: 'Reclamo', SUGERENCIA: 'Sugerencia' };
const ESTADO_TEXTO = { ABIERTA: 'Abierta', EN_PROCESO: 'En proceso', CERRADA: 'Cerrada' };

const USUARIO_ATTRS = ['id', 'uuid', 'nombre', 'apellido', 'usuario', 'email'];
const nombre = (u) => (u ? [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario || u.email : null);
const esGestor = (user) => (user?.permissions || []).includes(PERMISSIONS.PQR_GESTIONAR);

const dto = (p, { conMensajes = false } = {}) => ({
  uuid: p.uuid,
  numero: p.numero,
  tipo: p.tipo,
  asunto: p.asunto,
  descripcion: p.descripcion,
  estado: p.estado,
  usuario: p.usuario ? { uuid: p.usuario.uuid, nombre: nombre(p.usuario) } : null,
  creadaEn: p.createdAt,
  actualizadaEn: p.updatedAt,
  cerradaEn: p.cerradaEn,
  ...(p.get('cantidadRespuestas') !== undefined ? { cantidadRespuestas: Number(p.get('cantidadRespuestas') || 0) } : {}),
  ...(conMensajes
    ? {
        mensajes: (p.mensajes || [])
          .slice()
          .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
          .map((m) => ({ uuid: m.uuid, mensaje: m.mensaje, esRespuesta: m.esRespuesta, usuario: nombre(m.usuario), fecha: m.createdAt })),
      }
    : {}),
});

async function pqrAccesible(uuid, user, { transaction } = {}) {
  const p = await Pqr.findOne({
    where: { uuid },
    include: [
      { model: User, as: 'usuario', attributes: USUARIO_ATTRS },
      { model: PqrMensaje, as: 'mensajes', include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS }] },
    ],
    transaction,
  });
  if (!p) throw ApiError.notFound('PQR no encontrada');
  if (p.usuarioId !== user.id && !esGestor(user)) throw ApiError.forbidden('No puedes ver esta PQR');
  return p;
}

// Avisos (campana/celular y correo). Nunca hacen fallar la acción.
async function avisar(fn) {
  try {
    await fn();
  } catch (error) {
    logger.error('No se pudo enviar el aviso de PQR', { message: error.message });
  }
}
async function correosDe(ids) {
  if (!ids.length) return [];
  const us = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['email'] });
  return [...new Set(us.map((u) => u.email).filter(Boolean))];
}

export const pqrService = {
  esGestor,

  async listar(user, { vista, estado, tipo, buscar } = {}) {
    const todas = vista === 'todas' && esGestor(user);
    const where = {
      ...(todas ? {} : { usuarioId: user.id }),
      ...(estado ? { estado } : {}),
      ...(tipo ? { tipo } : {}),
      ...(buscar ? { [Op.or]: [{ asunto: { [Op.like]: `%${buscar}%` } }, { descripcion: { [Op.like]: `%${buscar}%` } }] } : {}),
    };
    const filas = await Pqr.findAll({
      where,
      attributes: { include: [[sequelize.literal('(SELECT COUNT(*) FROM pqr_mensajes m WHERE m.pqr_id = `Pqr`.`id` AND m.es_respuesta = 1)'), 'cantidadRespuestas']] },
      include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS }],
      order: [['createdAt', 'DESC']],
      limit: 500,
    });
    return { items: filas.map((p) => dto(p)), esGestor: esGestor(user) };
  },

  async detalle(uuid, user) {
    return dto(await pqrAccesible(uuid, user), { conMensajes: true });
  },

  async crear({ tipo, asunto, descripcion }, user) {
    const p = await sequelize.transaction(async (transaction) => {
      const ultimo = await Pqr.max('numero', { paranoid: false, transaction, lock: transaction.LOCK.UPDATE });
      return Pqr.create({ numero: (ultimo || 0) + 1, tipo, asunto, descripcion, usuarioId: user.id, createdBy: user.id }, { transaction });
    });
    const autor = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
    await avisar(async () => {
      const gestores = await pushService.usuariosConPermiso(PERMISSIONS.PQR_GESTIONAR, { excluirUserId: user.id });
      await pushService.enviarAUsuarios(gestores, {
        titulo: `Nueva PQR N.° ${p.numero}: ${TIPO_TEXTO[tipo]}`,
        cuerpo: `${nombre(autor)} · ${asunto}`,
        data: { tipo: 'PQR', pqrUuid: p.uuid },
      });
      await mailService.sendAvisoPqr({
        destinatarios: await correosDe(gestores),
        titulo: `Nueva PQR N.° ${p.numero}`,
        intro: `${nombre(autor)} envió una nueva ${TIPO_TEXTO[tipo].toLowerCase()}.`,
        numero: p.numero,
        tipo: TIPO_TEXTO[tipo],
        asunto,
        mensaje: descripcion,
        estado: ESTADO_TEXTO[p.estado],
        pqrUuid: p.uuid,
      });
    });
    return this.detalle(p.uuid, user);
  },

  // Mensaje en la conversación: el autor agrega información; quien gestiona responde (y puede cambiar el estado a la vez).
  async responder(uuid, { mensaje, estado }, user) {
    const p = await pqrAccesible(uuid, user);
    // Es respuesta si la escribe quien gestiona y no es el autor de la PQR.
    const gestor = esGestor(user) && p.usuarioId !== user.id;
    if (p.estado === 'CERRADA' && !esGestor(user)) throw ApiError.badRequest('La PQR está cerrada');
    if (estado && !esGestor(user)) throw ApiError.forbidden('Solo quien gestiona las PQR cambia el estado');
    const texto = String(mensaje || '').trim();
    if (!texto && !estado) throw ApiError.badRequest('Escribe un mensaje');
    await sequelize.transaction(async (transaction) => {
      if (texto) await PqrMensaje.create({ pqrId: p.id, usuarioId: user.id, mensaje: texto, esRespuesta: gestor }, { transaction });
      const nuevoEstado = estado || (gestor && p.estado === 'ABIERTA' ? 'EN_PROCESO' : p.estado);
      if (nuevoEstado !== p.estado || texto) {
        await p.update({ estado: nuevoEstado, cerradaEn: nuevoEstado === 'CERRADA' ? new Date() : null, updatedBy: user.id }, { transaction });
      }
    });
    const actual = await pqrAccesible(uuid, user);
    const quien = await User.findByPk(user.id, { attributes: USUARIO_ATTRS });
    await avisar(async () => {
      if (gestor || (estado && p.usuarioId !== user.id)) {
        // Respuesta o cambio de estado: se avisa a quien envió la PQR.
        await pushService.enviarAUsuarios([p.usuarioId], {
          titulo: `Respuesta a tu PQR N.° ${p.numero}`,
          cuerpo: texto ? texto.slice(0, 200) : `Estado: ${ESTADO_TEXTO[actual.estado]}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        });
        await mailService.sendAvisoPqr({
          destinatarios: await correosDe([p.usuarioId]),
          titulo: `Respuesta a tu PQR N.° ${p.numero}`,
          intro: `${nombre(quien)} respondió tu ${TIPO_TEXTO[p.tipo].toLowerCase()}.`,
          numero: p.numero,
          tipo: TIPO_TEXTO[p.tipo],
          asunto: p.asunto,
          mensaje: texto || null,
          estado: ESTADO_TEXTO[actual.estado],
          pqrUuid: p.uuid,
        });
      } else if (texto) {
        // El autor agregó información: se avisa a quienes gestionan.
        const gestores = await pushService.usuariosConPermiso(PERMISSIONS.PQR_GESTIONAR, { excluirUserId: user.id });
        await pushService.enviarAUsuarios(gestores, {
          titulo: `PQR N.° ${p.numero}: nuevo mensaje`,
          cuerpo: `${nombre(quien)} · ${texto.slice(0, 180)}`,
          data: { tipo: 'PQR', pqrUuid: p.uuid },
        });
      }
    });
    return dto(actual, { conMensajes: true });
  },
};

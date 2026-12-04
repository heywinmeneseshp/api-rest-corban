import { Op } from 'sequelize';
import { User, Role, Finca, Almacen, AsistenciaLugar } from '../../database/associations.js';
import { UsuarioRol, UsuarioFinca, UsuarioLugar, UsuarioAlmacen } from '../../database/models/pivotModels.js';
import { sequelize } from '../../database/connection.js';

export const userRepository = {
  async findAndCountAll({ limit, offset, search, fincaId }) {
    const where = search
      ? {
          [Op.or]: [
            { usuario: { [Op.like]: `%${search}%` } },
            { nombre: { [Op.like]: `%${search}%` } },
            { apellido: { [Op.like]: `%${search}%` } },
            { email: { [Op.like]: `%${search}%` } },
          ],
        }
      : {};
    // Solo usuarios con esa finca asignada explícitamente (sin restringir las
    // fincas que se listan de cada uno).
    if (fincaId) {
      const filas = await UsuarioFinca.findAll({ where: { fincaId }, attributes: ['userId'], raw: true });
      where.id = { [Op.in]: filas.length ? filas.map((f) => f.userId) : [0] };
    }

    return User.findAndCountAll({
      where,
      limit,
      offset,
      order: [['id', 'ASC']],
      include: [
        { model: Role, as: 'roles', through: { attributes: [] } },
        { model: Finca, as: 'fincas', through: { attributes: [] }, attributes: ['id', 'uuid', 'codigo', 'nombre'] },
        { model: Almacen, as: 'almacenes', through: { attributes: [] }, attributes: ['id', 'uuid', 'codigo', 'nombre'] },
        { model: AsistenciaLugar, as: 'lugares', through: { attributes: [] }, attributes: ['id', 'uuid', 'nombre'] },
      ],
      distinct: true,
    });
  },

  findByUuid(uuid, { includeRoles = true, includeFincas = false, includeAlmacenes = false, includeLugares = false } = {}) {
    const include = [];
    if (includeRoles) include.push({ model: Role, as: 'roles', through: { attributes: [] } });
    if (includeFincas) include.push({ model: Finca, as: 'fincas', through: { attributes: [] } });
    if (includeAlmacenes) include.push({ model: Almacen, as: 'almacenes', through: { attributes: [] } });
    if (includeLugares) include.push({ model: AsistenciaLugar, as: 'lugares', through: { attributes: [] } });
    return User.findOne({ where: { uuid }, include });
  },

  // Ids de las fincas asignadas a un usuario (para el JWT y el scoping de
  // datos). Consulta liviana, sin traer el modelo completo.
  async findLugarIdsByUserId(userId) {
    const filas = await UsuarioLugar.findAll({ where: { userId }, attributes: ['lugarId'], raw: true });
    return filas.map((f) => f.lugarId);
  },

  async findFincaIdsByUserId(userId) {
    const filas = await UsuarioFinca.findAll({ where: { userId }, attributes: ['fincaId'], raw: true });
    return filas.map((f) => f.fincaId);
  },

  // Mismo propósito, para almacenes (ver utils/almacenScope.js).
  async findAlmacenIdsByUserId(userId) {
    const filas = await UsuarioAlmacen.findAll({ where: { userId }, attributes: ['almacenId'], raw: true });
    return filas.map((f) => f.almacenId);
  },

  findById(id) {
    return User.findByPk(id);
  },

  findByUsuarioWithPassword(usuario) {
    return User.scope('withPassword').findOne({
      where: { usuario },
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
    });
  },

  findByUsuarioOrEmail(usuario, email) {
    return User.findOne({ where: { [Op.or]: [{ usuario }, { email }] } });
  },

  // Trae de un tirón todos los usuarios cuyo login (`usuario`) esté en la
  // lista — usado por el cargue masivo para saber, ANTES de procesar fila
  // por fila, cuáles ya existen (se actualizan) y cuáles son nuevos (se
  // crean), sin una consulta por fila.
  findByUsuarios(usuarios) {
    if (!usuarios || usuarios.length === 0) return [];
    return User.findAll({ where: { usuario: { [Op.in]: usuarios } } });
  },

  // Mismo propósito que findByUsuarios, pero por email — para detectar en
  // el cargue masivo un email que ya usa OTRO usuario (login distinto),
  // caso que findByUsuarios solo no alcanza a ver.
  findByEmails(emails) {
    if (!emails || emails.length === 0) return [];
    return User.findAll({ where: { email: { [Op.in]: emails } } });
  },

  create(data, { transaction } = {}) {
    return User.create(data, { transaction });
  },

  async update(user, data, { transaction } = {}) {
    await user.update(data, { transaction });
    return user;
  },

  async softDelete(user, deletedBy, { transaction } = {}) {
    await user.update({ deletedBy }, { transaction });
    await user.destroy({ transaction });
    return user;
  },

  async assignRole(userId, roleId, createdBy, { transaction } = {}) {
    return UsuarioRol.findOrCreate({
      where: { userId, roleId },
      defaults: { userId, roleId, createdBy },
      transaction,
    });
  },

  removeRole(userId, roleId, { transaction } = {}) {
    return UsuarioRol.destroy({ where: { userId, roleId }, transaction });
  },

  async assignFinca(userId, fincaId, createdBy, { transaction } = {}) {
    const r = await UsuarioFinca.findOrCreate({
      where: { userId, fincaId },
      defaults: { userId, fincaId, createdBy },
      transaction,
    });
    if (r[1]) await historialFinca(userId, fincaId, true, createdBy, transaction);
    return r;
  },

  async removeFinca(userId, fincaId, { transaction } = {}) {
    const n = await UsuarioFinca.destroy({ where: { userId, fincaId }, transaction });
    if (n) await historialFinca(userId, fincaId, false, null, transaction);
    return n;
  },

  async assignLugar(userId, lugarId, createdBy, { transaction } = {}) {
    return UsuarioLugar.findOrCreate({ where: { userId, lugarId }, defaults: { userId, lugarId, createdBy }, transaction });
  },

  removeLugar(userId, lugarId, { transaction } = {}) {
    return UsuarioLugar.destroy({ where: { userId, lugarId }, transaction });
  },

  async assignAlmacen(userId, almacenId, createdBy, { transaction } = {}) {
    return UsuarioAlmacen.findOrCreate({
      where: { userId, almacenId },
      defaults: { userId, almacenId, createdBy },
      transaction,
    });
  },

  removeAlmacen(userId, almacenId, { transaction } = {}) {
    return UsuarioAlmacen.destroy({ where: { userId, almacenId }, transaction });
  },

  // Reemplaza el conjunto COMPLETO de roles de un usuario por `roleIds`
  // (quita los que ya no estén en la lista, agrega los que falten) — usado
  // por el cargue masivo, para que volver a subir el mismo archivo con la
  // columna "roles" cambiada deje al usuario exactamente con esos roles,
  // no con la unión de los viejos más los nuevos.
  async setRoles(userId, roleIds, createdBy, { transaction } = {}) {
    await UsuarioRol.destroy({ where: { userId, roleId: { [Op.notIn]: roleIds.length ? roleIds : [0] } }, transaction });
    for (const roleId of roleIds) {
      await UsuarioRol.findOrCreate({ where: { userId, roleId }, defaults: { userId, roleId, createdBy }, transaction });
    }
  },

  // Igual que setRoles, para el conjunto de fincas asignadas.
  async setFincas(userId, fincaIds, createdBy, { transaction } = {}) {
    const quitadas = await UsuarioFinca.findAll({ where: { userId, fincaId: { [Op.notIn]: fincaIds.length ? fincaIds : [0] } }, attributes: ['fincaId'], raw: true, transaction });
    await UsuarioFinca.destroy({ where: { userId, fincaId: { [Op.notIn]: fincaIds.length ? fincaIds : [0] } }, transaction });
    for (const q of quitadas) await historialFinca(userId, q.fincaId, false, createdBy, transaction);
    for (const fincaId of fincaIds) {
      const [, creada] = await UsuarioFinca.findOrCreate({ where: { userId, fincaId }, defaults: { userId, fincaId, createdBy }, transaction });
      if (creada) await historialFinca(userId, fincaId, true, createdBy, transaction);
    }
  },
};

// Histórico de fincas asignadas (tabla usuario_fincas_historial): cada asignar / quitar con la fecha desde la que rige.
async function historialFinca(userId, fincaId, asignada, actorId, transaction) {
  await sequelize.query(
    'INSERT INTO usuario_fincas_historial (user_id, finca_id, asignada, desde, usuario_id, created_at) VALUES (:userId, :fincaId, :asignada, NOW(), :actorId, NOW())',
    { replacements: { userId, fincaId, asignada, actorId: actorId ?? null }, transaction, logging: false },
  );
}

export default userRepository;

import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { User, Permiso, Role } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../../constants/roles.constants.js';

// Permisos adicionales de un usuario: se suman a los de sus roles (no quitan ninguno). Le llegan al volver a iniciar
// sesión o cuando la app refresca la sesión.
async function usuarioOFail(uuid) {
  const u = await User.findOne({ where: { uuid }, attributes: ['id', 'uuid', 'nombre', 'apellido'], include: [{ model: Role, as: 'roles', attributes: ['id', 'nombre'], through: { attributes: [] } }] });
  if (!u) throw ApiError.notFound('Usuario no encontrado');
  return u;
}

export const usuarioPermisoService = {
  async listar(uuid) {
    const u = await usuarioOFail(uuid);
    const adicionales = await sequelize.query('SELECT p.codigo FROM usuario_permisos up JOIN permisos p ON p.id = up.permiso_id WHERE up.user_id = :id', { replacements: { id: u.id }, type: QueryTypes.SELECT });
    const roleIds = (u.roles || []).map((r) => r.id);
    const deRoles = roleIds.length
      ? await sequelize.query('SELECT DISTINCT p.codigo FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE rp.role_id IN (:roleIds)', { replacements: { roleIds }, type: QueryTypes.SELECT })
      : [];
    return {
      roles: (u.roles || []).map((r) => r.nombre),
      esAdministrador: (u.roles || []).some((r) => r.nombre === ROLES.ADMINISTRADOR),
      deRoles: deRoles.map((x) => x.codigo),
      adicionales: adicionales.map((x) => x.codigo),
    };
  },

  async guardar(uuid, permisoUuids, actorId) {
    const u = await usuarioOFail(uuid);
    const permisos = permisoUuids.length ? await Permiso.findAll({ where: { uuid: { [Op.in]: permisoUuids } }, attributes: ['id'] }) : [];
    if (permisos.length !== new Set(permisoUuids).size) throw ApiError.badRequest('Uno o más permisos no existen');
    await sequelize.transaction(async (transaction) => {
      await sequelize.query('DELETE FROM usuario_permisos WHERE user_id = :id', { replacements: { id: u.id }, transaction });
      for (const p of permisos) {
        await sequelize.query('INSERT INTO usuario_permisos (user_id, permiso_id, created_by, created_at) VALUES (:u, :p, :a, NOW())', { replacements: { u: u.id, p: p.id, a: actorId }, transaction });
      }
    });
    return this.listar(uuid);
  },
};

import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { sequelize } from '../../database/connection.js';
import { User } from '../../database/models/user.model.js';
import { CajaMenor } from '../../database/models/cajaMenor.model.js';
import { userRepository } from '../../repositories/seguridad/user.repository.js';
import { roleRepository } from '../../repositories/seguridad/role.repository.js';
import { authRepository } from '../../repositories/seguridad/auth.repository.js';
import { expandirFincaIds } from '../../utils/fincaScope.js';
import { mailService } from '../sistema/mail.service.js';
import { cargarFirmaUsuario, eliminarFotoDeDrive, descargarArchivoDeDrive } from '../googleDrive/cargueFotosLabor.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { configuracionService } from '../sistema/configuracion.service.js';

// ¿Le toca actualizar la contraseña? Solo si hay periodicidad configurada: la contraseña nunca la cambió él (null) o ya pasó el plazo.
async function debeCambiarPassword(user) {
  const meses = await configuracionService.getPasswordVigenciaMeses();
  if (!meses) return false;
  if (!user.passwordActualizadaEn) return true;
  const vence = new Date(user.passwordActualizadaEn);
  vence.setMonth(vence.getMonth() + meses);
  return vence <= new Date();
}
import { ROLES } from '../../constants/roles.constants.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  signAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiryDate,
} from '../../utils/jwt.js';

/**
 * Lista completa de permisos quemada para el rol Administrador.
 * Así el admin siempre tiene todos los permisos sin depender de
 * seeders ni de la tabla rol_permisos.
 */
const ALL_PERMISSION_CODES = Object.values(PERMISSIONS);

const buildTokenPair = async (user, { impersonatedBy } = {}) => {
  const roleNames = (user.roles || []).map((r) => r.nombre);
  const roleIds = (user.roles || []).map((r) => r.id);
  const esAdmin = roleNames.includes(ROLES.ADMINISTRADOR);
  const permisosRol = esAdmin
    ? ALL_PERMISSION_CODES
    : await roleRepository.findPermissionCodesForUser(roleIds, user.id);
  // Caja menor: quien tiene una caja activa asignada ve el módulo (solo sus cajas), sin depender de su rol.
  // Caja menor: la ve quien es responsable o usuario autorizado de una caja activa.
  const tieneCajaMenor =
    !esAdmin &&
    ((await CajaMenor.count({ where: { responsableId: user.id, estado: true } })) > 0 ||
      (await CajaMenor.count({ where: { estado: true }, include: [{ model: User, as: 'usuarios', where: { id: user.id }, attributes: [], through: { attributes: [] } }] })) > 0);
  const permissions = tieneCajaMenor ? [...new Set([...permisosRol, PERMISSIONS.MENU_CAJA_MENOR])] : permisosRol;

  // Fincas asignadas al usuario (para restringir qué datos puede ver/crear
  // /editar). Administrador se salta esta restricción por completo (igual
  // que ya se salta la tabla rol_permisos): fincaIds=null significa "sin
  // restricción, ve todas las fincas". Para cualquier otro usuario, un
  // arreglo vacío significa que no ve ningún dato hasta que se le asignen
  // fincas explícitamente.
  //
  // Se expande por Grupo de Finca (fincas que operativamente son una sola,
  // ver utils/fincaScope.js) UNA SOLA VEZ acá, al emitir el token — así el
  // resto del código (getFincaIdsPermitidas/assertFincaPermitida, usadas
  // sincrónicamente en decenas de lugares) no necesita saber nada de grupos.
  // Trade-off: una sesión activa no ve un cambio de agrupamiento hasta que
  // el access token expire y se refresque (JWT_EXPIRES_IN), igual que ya
  // pasa hoy con cambios de rol/permisos.
  const fincaIdsAsignados = esAdmin ? null : await userRepository.findFincaIdsByUserId(user.id);
  const fincaIds = fincaIdsAsignados === null ? null : await expandirFincaIds(fincaIdsAsignados);

  // Almacenes asignados al usuario (para restringir qué almacenes/artículos
  // puede ver/seleccionar) — mismo criterio que fincaIds arriba, sin
  // expansión por grupo (Almacén no tiene ese concepto).
  const almacenIdsAsignados = esAdmin ? null : await userRepository.findAlmacenIdsByUserId(user.id);
  const almacenIds = almacenIdsAsignados;
  // Lugares de asistencia asignados: junto con las fincas, limitan qué colaboradores ve en Colaboradores y Asistencia.
  const lugarIds = esAdmin ? null : await userRepository.findLugarIdsByUserId(user.id);

  const accessToken = signAccessToken({
    id: user.id,
    uuid: user.uuid,
    usuario: user.usuario,
    roles: roleNames,
    permissions,
    fincaIds,
    almacenIds,
    lugarIds,
    // Presente solo en tokens de suplantación (ver authService.impersonate)
    // — queda en el JWT para poder rastrear, si hace falta, qué admin
    // suplantó a quién durante una sesión puntual.
    ...(impersonatedBy ? { impersonatedBy } : {}),
  });

  const refreshTokenPlain = generateRefreshToken();
  await authRepository.createRefreshToken({
    userId: user.id,
    tokenHash: hashRefreshToken(refreshTokenPlain),
    expiresAt: refreshTokenExpiryDate(),
    impersonatedBy,
  });

  return {
    accessToken,
    refreshToken: refreshTokenPlain,
    user: {
      ...user.toSafeJSON(),
      roles: roleNames,
      permissions,
      fincaIds,
      almacenIds,
      lugarIds,
      // En «ver como» no se le pide al admin cambiar la contraseña de otro.
      debeCambiarPassword: impersonatedBy ? false : await debeCambiarPassword(user),
    },
  };
};

export const authService = {
  async login(usuario, password) {
    const user = await userRepository.findByUsuarioWithPassword(usuario);

    if (!user || !user.estado) {
      logger.warn('Intento de login fallido: usuario no encontrado o inactivo', { usuario });
      throw ApiError.unauthorized('Credenciales inválidas');
    }

    const passwordMatches = await user.comparePassword(password);
    if (!passwordMatches) {
      logger.warn('Intento de login fallido: contraseña incorrecta', { usuario, userId: user.id });
      throw ApiError.unauthorized('Credenciales inválidas');
    }

    logger.info('Login exitoso', { usuario, userId: user.id });
    return buildTokenPair(user);
  },

  async refresh(refreshTokenPlain) {
    const tokenHash = hashRefreshToken(refreshTokenPlain);
    const storedToken = await authRepository.findByTokenHash(tokenHash);

    if (!storedToken || storedToken.revokedAt || storedToken.expiresAt < new Date()) {
      throw ApiError.unauthorized('Refresh token inválido o expirado');
    }

    return sequelize.transaction(async (transaction) => {
      await authRepository.revoke(storedToken, { transaction });
      const user = await userRepository.findById(storedToken.userId);
      if (!user || !user.estado) {
        throw ApiError.unauthorized('Usuario no encontrado o inactivo');
      }
      const fullUser = await userRepository.findByUuid(user.uuid);
      // Si el refresh token que se está renovando venía de una sesión de
      // suplantación, la renovación tiene que seguir siéndolo — si no, al
      // primer refresh silencioso (access token de 15 min) se perdería el
      // admin real como actor y quedaría el usuario suplantado otra vez.
      return buildTokenPair(fullUser, { impersonatedBy: storedToken.impersonatedBy || undefined });
    });
  },

  // Suplantación real: emite un token propio del usuario elegido (mismos
  // permisos/fincaIds que tendría si iniciara sesión de verdad), sin pedir
  // su contraseña. Reservado a Administrador (ver requireAdmin en la
  // ruta) — a diferencia de "Ver como rol/usuario" (simulación de
  // frontend, ver lib/auth.js en app-corbana), esto sí cambia con qué
  // identidad responde el backend: los selectores/listados/reportes
  // quedan filtrados exactamente como los vería esa persona.
  async impersonate(targetUuid, actor) {
    const target = await userRepository.findByUuid(targetUuid);
    if (!target) throw ApiError.notFound('Usuario no encontrado');
    if (!target.estado) throw ApiError.badRequest('No se puede ver como un usuario inactivo');
    if (target.id === actor.id) throw ApiError.badRequest('No podés verte como vos mismo');

    logger.info('Suplantación de usuario (Ver como)', {
      adminId: actor.id,
      adminUsuario: actor.usuario,
      targetId: target.id,
      targetUsuario: target.usuario,
    });

    return buildTokenPair(target, { impersonatedBy: { id: actor.id, uuid: actor.uuid, usuario: actor.usuario } });
  },

  async logout(refreshTokenPlain) {
    const tokenHash = hashRefreshToken(refreshTokenPlain);
    const storedToken = await authRepository.findByTokenHash(tokenHash);
    if (storedToken && !storedToken.revokedAt) {
      await authRepository.revoke(storedToken);
    }
  },

  async me(userId) {
    const user = await userRepository.findById(userId);
    if (!user) throw ApiError.notFound('Usuario no encontrado');
    const fullUser = await userRepository.findByUuid(user.uuid);

    // findByUuid trae `roles` como instancias completas del modelo Role
    // ({id, uuid, nombre, ...}). login/refresh en cambio devuelven `roles`
    // como array de nombres (strings) — normalizamos acá para que ambos
    // endpoints tengan la misma forma; si no, el cliente que renderiza
    // roles.join(', ') muestra "[object Object]" cuando la sesión se
    // recargó desde /auth/me en vez de login/refresh.
    const roleNames = (fullUser.roles || []).map((r) => r.nombre);
    const roleIds = (fullUser.roles || []).map((r) => r.id);
    const esAdmin = roleNames.includes(ROLES.ADMINISTRADOR);

    // `permissions` y `fincaIds` NO venían en /auth/me (solo en
    // login/refresh) — la app móvil llama a /auth/me en segundo plano y
    // pisa la sesión guardada, así que sin esto perdía los permisos y las
    // fincas asignadas del usuario (y terminaba viendo TODAS las fincas en
    // el selector de evaluaciones). Se recalculan frescos acá, mismo
    // criterio que buildTokenPair.
    const permissions = esAdmin
      ? ALL_PERMISSION_CODES
      : await roleRepository.findPermissionCodesForUser(roleIds, fullUser.id);
    const fincaIdsAsignados = esAdmin ? null : await userRepository.findFincaIdsByUserId(fullUser.id);
    const fincaIds = fincaIdsAsignados === null ? null : await expandirFincaIds(fincaIdsAsignados);
    const almacenIds = esAdmin ? null : await userRepository.findAlmacenIdsByUserId(fullUser.id);
    const lugarIds = esAdmin ? null : await userRepository.findLugarIdsByUserId(fullUser.id);

    return { ...fullUser.toSafeJSON(), roles: roleNames, permissions, fincaIds, almacenIds, lugarIds, debeCambiarPassword: await debeCambiarPassword(fullUser) };
  },

  async updateProfile(userId, payload) {
    const user = await userRepository.findById(userId);
    if (!user) throw ApiError.notFound('Usuario no encontrado');

    if (payload.email && payload.email !== user.email) {
      const existing = await userRepository.findByUsuarioOrEmail(null, payload.email);
      if (existing) throw ApiError.conflict('El email ya está registrado por otro usuario');
    }

    const updated = await userRepository.update(user, payload);
    return updated.toSafeJSON();
  },

  // Firma del usuario (PNG) para los documentos. Se guarda en Google Drive (Firmas_Usuarios); al reemplazarla se borra
  // la anterior de Drive (si no se puede borrar, solo queda huérfana: no impide guardar la nueva).
  async subirFirma(userId, archivo) {
    if (!archivo) throw ApiError.badRequest('Adjunta la imagen PNG de la firma');
    // userId puede ser el id propio o { userUuid } cuando el administrador la sube por otro usuario.
    const user = userId?.userUuid ? await User.findOne({ where: { uuid: userId.userUuid } }) : await userRepository.findById(userId);
    if (!user) throw ApiError.notFound('Usuario no encontrado');
    const anterior = user.firmaDriveId;
    const { idDrive } = await cargarFirmaUsuario({ usuario: user.usuario }, archivo);
    const updated = await userRepository.update(user, { firmaDriveId: idDrive, firmaActualizadaEn: new Date() });
    if (anterior) await eliminarFotoDeDrive(anterior);
    return updated.toSafeJSON();
  },

  async quitarFirma(userId) {
    const user = userId?.userUuid ? await User.findOne({ where: { uuid: userId.userUuid } }) : await userRepository.findById(userId);
    if (!user) throw ApiError.notFound('Usuario no encontrado');
    const anterior = user.firmaDriveId;
    const updated = await userRepository.update(user, { firmaDriveId: null, firmaActualizadaEn: null });
    if (anterior) await eliminarFotoDeDrive(anterior);
    return updated.toSafeJSON();
  },

  // Imagen de la firma de un usuario (por id o uuid) para mostrarla o ponerla en un documento.
  async obtenerFirma({ userId, userUuid }) {
    const user = userId ? await userRepository.findById(userId) : await User.findOne({ where: { uuid: userUuid } });
    if (!user || !user.firmaDriveId) throw ApiError.notFound('Este usuario no tiene firma registrada');
    return descargarArchivoDeDrive(user.firmaDriveId);
  },

  async changePassword(userId, currentPassword, newPassword) {
    const user = await userRepository.findById(userId);
    if (!user) throw ApiError.notFound('Usuario no encontrado');

    const fullUser = await User.scope('withPassword').findOne({ where: { uuid: user.uuid } });
    if (!fullUser) throw ApiError.notFound('Usuario no encontrado');

    const passwordMatches = await fullUser.comparePassword(currentPassword);
    if (!passwordMatches) {
      throw ApiError.badRequest('La contraseña actual es incorrecta');
    }

    if (await fullUser.comparePassword(newPassword)) {
      throw ApiError.badRequest('La contraseña nueva debe ser distinta a la actual');
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await userRepository.update(fullUser, { password: hashedPassword, passwordActualizadaEn: new Date() });
  },

  // Sin importar si el usuario/email existe, esta función nunca lanza error
  // ni distingue el caso en su valor de retorno — el controller siempre
  // responde el mismo mensaje genérico. Es deliberado: evita que alguien
  // use este endpoint público para averiguar qué usuarios existen en el
  // sistema (enumeración de cuentas).
  async forgotPassword(usuarioOrEmail) {
    const user = await userRepository.findByUsuarioOrEmail(usuarioOrEmail, usuarioOrEmail);
    if (!user || !user.estado) {
      logger.info('Forgot-password: usuario no encontrado o inactivo', { usuarioOrEmail });
      return;
    }

    const newPassword = crypto.randomBytes(4).toString('hex');
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    // Contraseña temporal: si hay periodicidad configurada, se pide cambiarla al entrar.
    await userRepository.update(user, { password: hashedPassword, passwordActualizadaEn: null });

    try {
      await mailService.sendPasswordReset(user.toSafeJSON(), newPassword);
      logger.info('Forgot-password: correo enviado', { userId: user.id });
    } catch (err) {
      logger.error('Forgot-password: fallo al enviar correo', { userId: user.id, error: err.message });
    }
  },
};

export default authService;

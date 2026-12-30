import crypto from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { avisarCampana } from '../../realtime/socket.js';
import { logger } from '../../utils/logger.js';

// Notificaciones push de la app móvil por Expo Push (https://exp.host). Cada celular registra su token al iniciar sesión.
// Destinatarios: usuarios activos cuyo rol tiene el permiso dado; si el usuario tiene fincas asignadas, solo recibe los avisos
// de esas fincas (sin fincas asignadas = todas).
const URL_EXPO = 'https://exp.host/--/api/v2/push/send';

export const pushService = {
  async registrarToken(userId, { token, plataforma }) {
    await sequelize.query(
      `INSERT INTO push_tokens (user_id, token, plataforma, activo, created_at, updated_at) VALUES (:userId, :token, :plataforma, 1, NOW(), NOW())
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), plataforma = VALUES(plataforma), updated_at = NOW()`,
      { replacements: { userId, token, plataforma: plataforma || null } },
    );
    return this.estado(userId, token);
  },

  async quitarToken(token) {
    await sequelize.query('DELETE FROM push_tokens WHERE token = :token', { replacements: { token } });
  },

  async estado(userId, token) {
    const [fila] = await sequelize.query('SELECT activo FROM push_tokens WHERE token = :token AND user_id = :userId', {
      replacements: { token, userId },
      type: QueryTypes.SELECT,
    });
    return { registrado: Boolean(fila), activo: fila ? Boolean(fila.activo) : false };
  },

  async cambiarActivo(userId, token, activo) {
    await sequelize.query('UPDATE push_tokens SET activo = :activo, updated_at = NOW() WHERE token = :token AND user_id = :userId', {
      replacements: { token, userId, activo: activo ? 1 : 0 },
    });
    return this.estado(userId, token);
  },

  // Usuarios activos con el permiso (por rol) y acceso a la finca/almacén. `excluirUserId`: quien hizo la acción.
  async usuariosConPermiso(codigo, { fincaId = null, almacenId = null, excluirUserId = null } = {}) {
    const filas = await sequelize.query(
      `SELECT DISTINCT u.id
         FROM users u
        WHERE u.deleted_at IS NULL AND u.estado = 1
          AND (EXISTS (SELECT 1 FROM usuarios_roles ur JOIN rol_permisos rp ON rp.role_id = ur.role_id JOIN permisos p ON p.id = rp.permiso_id AND p.codigo = :codigo WHERE ur.user_id = u.id)
               OR EXISTS (SELECT 1 FROM usuario_permisos up JOIN permisos p ON p.id = up.permiso_id AND p.codigo = :codigo WHERE up.user_id = u.id))
          ${excluirUserId ? 'AND u.id <> :excluirUserId' : ''}
          ${
            fincaId
              ? `AND (NOT EXISTS (SELECT 1 FROM usuario_fincas uf WHERE uf.user_id = u.id)
                  OR EXISTS (SELECT 1 FROM usuario_fincas uf WHERE uf.user_id = u.id AND uf.finca_id = :fincaId))`
              : ''
          }
          ${
            // Mismo criterio que almacenScope.js: Administrador o sin almacenes asignados = todos.
            almacenId
              ? `AND (EXISTS (SELECT 1 FROM usuarios_roles ura JOIN roles ra ON ra.id = ura.role_id WHERE ura.user_id = u.id AND ra.nombre = 'Administrador')
                  OR NOT EXISTS (SELECT 1 FROM usuario_almacenes ua WHERE ua.user_id = u.id)
                  OR EXISTS (SELECT 1 FROM usuario_almacenes ua WHERE ua.user_id = u.id AND ua.almacen_id = :almacenId))`
              : ''
          }`,
      { replacements: { codigo, fincaId, almacenId, excluirUserId }, type: QueryTypes.SELECT },
    );
    return filas.map((f) => f.id);
  },

  async tokensDeUsuarios(userIds) {
    if (!userIds.length) return [];
    const filas = await sequelize.query('SELECT DISTINCT token FROM push_tokens WHERE activo = 1 AND user_id IN (:userIds)', {
      replacements: { userIds },
      type: QueryTypes.SELECT,
    });
    return filas.map((f) => f.token);
  },

  // Guarda el aviso en la bandeja de cada usuario (la web lo muestra en la campana).
  async guardarEnBandeja(userIds, { titulo, cuerpo, data }) {
    if (!userIds.length) return;
    const ahora = new Date();
    await sequelize.query(
      `INSERT INTO notificaciones (uuid, user_id, titulo, cuerpo, data, created_at) VALUES ${userIds.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
      {
        replacements: userIds.flatMap((id) => [
          crypto.randomUUID(),
          id,
          String(titulo).slice(0, 200),
          cuerpo ? String(cuerpo).slice(0, 500) : null,
          JSON.stringify(data || {}),
          ahora,
        ]),
      },
    );
    avisarCampana(userIds);
  },

  // No lanza errores: quien llama no espera ni falla si Expo no responde (solo queda en el log).
  async enviarAPermiso(codigo, aviso, opciones = {}) {
    try {
      return await this.enviarAUsuarios(await this.usuariosConPermiso(codigo, opciones), aviso);
    } catch (error) {
      logger.error('No se pudo enviar la notificación push', { message: error.message, codigo });
      return 0;
    }
  },

  // Campana de la web + push al celular de unos usuarios concretos. No lanza errores.
  async enviarAUsuarios(userIdsEntrada, { titulo, cuerpo, data = {} }) {
    const codigo = data?.tipo;
    try {
      const userIds = [...new Set((userIdsEntrada || []).filter(Boolean))];
      if (!userIds.length) return 0;
      await this.guardarEnBandeja(userIds, { titulo, cuerpo, data }).catch((error) =>
        logger.error('No se pudo guardar la notificación en la bandeja', { message: error.message, codigo }),
      );
      const tokens = await this.tokensDeUsuarios(userIds);
      for (let i = 0; i < tokens.length; i += 100) {
        const lote = tokens.slice(i, i + 100);
        const res = await fetch(URL_EXPO, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(lote.map((to) => ({ to, title: titulo, body: cuerpo, data, sound: 'default', channelId: 'default', priority: 'high' }))),
          signal: AbortSignal.timeout(15000),
        });
        const json = await res.json().catch(() => ({}));
        // Celulares que desinstalaron la app: se borra su token.
        const muertos = (json.data || []).map((t, j) => (t?.details?.error === 'DeviceNotRegistered' ? lote[j] : null)).filter(Boolean);
        if (muertos.length) await sequelize.query('DELETE FROM push_tokens WHERE token IN (:muertos)', { replacements: { muertos } });
      }
      return tokens.length;
    } catch (error) {
      logger.error('No se pudo enviar la notificación push', { message: error.message, codigo });
      return 0;
    }
  },

  // Bandeja de la web: últimas notificaciones del usuario y cuántas no ha leído.
  async bandeja(userId, limite = 30) {
    const items = await sequelize.query(
      'SELECT uuid, titulo, cuerpo, data, leida_at AS leidaAt, created_at AS createdAt FROM notificaciones WHERE user_id = :userId ORDER BY created_at DESC, id DESC LIMIT :limite',
      { replacements: { userId, limite }, type: QueryTypes.SELECT },
    );
    const [{ n }] = await sequelize.query('SELECT COUNT(*) AS n FROM notificaciones WHERE user_id = :userId AND leida_at IS NULL', {
      replacements: { userId },
      type: QueryTypes.SELECT,
    });
    return {
      items: items.map((i) => ({ ...i, data: typeof i.data === 'string' ? JSON.parse(i.data || '{}') : i.data || {}, leida: Boolean(i.leidaAt) })),
      noLeidas: Number(n) || 0,
    };
  },

  // Marca como leídas las indicadas (o todas si no se indica ninguna).
  async marcarLeidas(userId, uuids = null) {
    await sequelize.query(
      `UPDATE notificaciones SET leida_at = NOW() WHERE user_id = :userId AND leida_at IS NULL ${uuids?.length ? 'AND uuid IN (:uuids)' : ''}`,
      { replacements: { userId, uuids } },
    );
    return this.bandeja(userId);
  },
};

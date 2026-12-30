import { Server } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.js';
import { corsConfig } from '../config/cors.config.js';
import { logger } from '../utils/logger.js';

// Notificaciones en tiempo real para la web (Socket.IO). Cada usuario se une a su sala `u:<id>` con el mismo token de acceso
// del API; cuando cambia algo de su campana (notificación nueva, invitación a capacitación), se le avisa y la web recarga.
// Si no hay conexión, la web sigue revisando cada pocos minutos.
let io = null;

export function iniciarSocket(server) {
  io = new Server(server, {
    path: '/socket.io',
    cors: { origin: corsConfig.origin, credentials: true },
  });
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Sin token'));
      socket.data.userId = verifyAccessToken(token).id;
      return next();
    } catch {
      return next(new Error('Token inválido'));
    }
  });
  io.on('connection', (socket) => {
    socket.join(`u:${socket.data.userId}`);
  });
  logger.info('Notificaciones en tiempo real (Socket.IO) activas');
  return io;
}

// Avisa a esos usuarios que su campana cambió. No lanza errores.
export function avisarCampana(userIds, motivo = 'notificaciones') {
  if (!io) return;
  try {
    for (const id of new Set((userIds || []).filter(Boolean))) io.to(`u:${id}`).emit('campana', { motivo });
  } catch (error) {
    logger.error('No se pudo avisar por Socket.IO', { message: error.message });
  }
}

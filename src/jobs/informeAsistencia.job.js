import { asistenciaInformeService } from '../services/agricola/asistenciaInforme.service.js';
import { logger } from '../utils/logger.js';

// Informes de asistencia por correo: el semanal el lunes desde las 7:00 a. m. de Bogotá (semana anterior) y el mensual el día 1 (mes
// anterior; si el servidor estaba apagado, hasta el día 3). Revisa cada 30 minutos; lo enviado queda anotado y no se repite.
const INTERVALO_MS = 30 * 60 * 1000;

async function chequear() {
  try {
    const hechos = await asistenciaInformeService.enviarProgramados();
    for (const r of hechos) logger.info('Informe de asistencia enviado', { periodo: r.periodo, enviados: r.enviados, fallidos: r.fallidos });
  } catch (error) {
    logger.error('Informe de asistencia programado falló', { message: error.message, stack: error.stack });
  }
}

export function iniciarJobInformeAsistencia() {
  setInterval(chequear, INTERVALO_MS);
  setTimeout(chequear, 60 * 1000);
}

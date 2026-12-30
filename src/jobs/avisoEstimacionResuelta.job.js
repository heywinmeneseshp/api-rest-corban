import { avisarResoluciones } from '../services/agricola/estimacionFinca.service.js';

// Avisos de re-estimaciones aprobadas/rechazadas pendientes (por ejemplo, si el servidor se reinició antes de enviarlos).
const INTERVALO_MS = 60 * 1000;

export function iniciarJobAvisoEstimacionResuelta() {
  setInterval(avisarResoluciones, INTERVALO_MS);
  setTimeout(avisarResoluciones, 30 * 1000);
}

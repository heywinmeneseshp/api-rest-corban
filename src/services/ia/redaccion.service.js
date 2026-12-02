import { env } from '../../config/env.config.js';
import { ApiError } from '../../utils/ApiError.js';

// Mejora la redaccion de un texto (observaciones de la evaluacion de labores, etc.) con Nemotron de
// NVIDIA. Solo reescribe: corrige ortografia, gramatica y claridad, sin agregar ni quitar informacion.
// No consulta la base de datos.

export const MAX_CARACTERES = 2000;
const TIEMPO_MAX_MS = 30000;
const ESPERA_ENTRE_PETICIONES_MS = 1500;
const ultimaPeticion = new Map();

const CONTEXTOS = {
  'observacion-lote': 'una observacion de campo sobre un lote, en una evaluacion de labores culturales de una finca bananera',
  'observacion-visita': 'la observacion general de una visita de evaluacion de labores culturales en una finca bananera (puede incluir recomendaciones o plan de accion)',
  general: 'un texto de trabajo de una finca bananera',
};

function instrucciones(contexto) {
  return `Eres un asistente de redaccion para tecnicos agricolas de fincas bananeras en Colombia.
Vas a recibir ${CONTEXTOS[contexto] || CONTEXTOS.general}, escrito rapido en campo.

Reescribelo en espanol claro, profesional y conciso:
- Corrige ortografia, tildes, puntuacion, mayusculas y gramatica.
- Ordena las ideas y usa un tono tecnico pero sencillo; si hay varias ideas, puedes separarlas en frases o en una lista corta con guiones.
- Escribe frases completas y naturales (no estilo telegrafico ni con "Accion:").
- Conserva los matices y aproximaciones: si dice "como 20", "unos", "mucho", "poco", "regular", "atrasado", mantenlos (por ejemplo "aproximadamente 20").
- Conserva EXACTAMENTE todos los datos: numeros, cantidades, porcentajes, fechas, nombres de lotes, fincas, personas, productos y enfermedades (Moko, Fusarium, Sigatoka, etc.).
- No agregues informacion, causas, recomendaciones ni conclusiones que no esten en el texto original. No quites informacion.
- Usa la terminologia agricola correcta cuando sea evidente (deshoje, deshije, embolse, apuntalamiento, desmache, protección de racimo, etc.).
- Si el texto ya esta bien, devuelvelo casi igual.

Responde SOLO con el texto mejorado, sin comillas, sin titulos y sin explicaciones.`;
}

function validarRitmo(usuarioId) {
  const ahora = Date.now();
  for (const [clave, momento] of ultimaPeticion) {
    if (ahora - momento > 60000) ultimaPeticion.delete(clave);
  }
  const anterior = ultimaPeticion.get(usuarioId) || 0;
  if (ahora - anterior < ESPERA_ENTRE_PETICIONES_MS) {
    throw new ApiError(429, 'Espera un momento antes de volver a mejorar el texto.');
  }
  ultimaPeticion.set(usuarioId, ahora);
}

// Quita envolturas que a veces agrega el modelo ("Texto mejorado:", comillas...).
export function limpiarRespuesta(texto) {
  let t = String(texto || '').trim();
  t = t.replace(/^(texto mejorado|version mejorada|versión mejorada|respuesta)\s*:\s*/i, '');
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('“') && t.endsWith('”'))) t = t.slice(1, -1).trim();
  return t;
}

export const redaccionService = {
  disponible() {
    return Boolean(env.ia.nemotronApiKey);
  },

  async mejorar({ texto, contexto }, usuarioId) {
    if (!env.ia.nemotronApiKey) {
      throw new ApiError(503, 'La mejora con IA no esta configurada en el servidor.');
    }
    const original = String(texto || '').trim();
    if (original.length < 3) throw ApiError.badRequest('Escribe el texto que quieres mejorar.');
    if (original.length > MAX_CARACTERES) {
      throw ApiError.badRequest(`El texto es muy largo (maximo ${MAX_CARACTERES} caracteres).`);
    }
    validarRitmo(usuarioId || 'anonimo');

    const controlador = new AbortController();
    const corte = setTimeout(() => controlador.abort(), TIEMPO_MAX_MS);
    let respuesta;
    try {
      const res = await fetch(`${env.ia.nemotronBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.ia.nemotronApiKey}` },
        body: JSON.stringify({
          model: env.ia.nemotronModel,
          messages: [
            { role: 'system', content: instrucciones(contexto) },
            { role: 'user', content: original },
          ],
          temperature: 0.3,
          top_p: 0.9,
          max_tokens: 1200,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: controlador.signal,
      });
      if (res.status === 401) throw new ApiError(502, 'La clave de la IA no es valida.');
      if (res.status === 429) throw new ApiError(429, 'La IA esta saturada. Intenta de nuevo en un momento.');
      if (!res.ok) throw new ApiError(502, `El servicio de IA respondio con error ${res.status}.`);
      const json = await res.json();
      respuesta = limpiarRespuesta(json?.choices?.[0]?.message?.content);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error?.name === 'AbortError') throw new ApiError(504, 'La IA tardo demasiado en responder. Intenta de nuevo.');
      throw new ApiError(502, 'No fue posible contactar el servicio de IA.');
    } finally {
      clearTimeout(corte);
    }

    if (!respuesta) throw new ApiError(502, 'La IA no devolvio un texto.');
    return { original, mejorado: respuesta.slice(0, MAX_CARACTERES * 2) };
  },
};

export default redaccionService;

import { env } from '../../config/env.config.js';
import { ApiError } from '../../utils/ApiError.js';

// Cliente de Nemotron (NVIDIA, API compatible con OpenAI) para los servicios de IA. Maneja la clave, el tiempo máximo, el
// ritmo por usuario y los errores del servicio externo con mensajes en español.
const TIEMPO_MAX_MS = 45000;
const ESPERA_ENTRE_PETICIONES_MS = 1500;
const ultimaPeticion = new Map();

export const iaDisponible = () => Boolean(env.ia.nemotronApiKey);

export function validarRitmo(clave) {
  const ahora = Date.now();
  for (const [k, momento] of ultimaPeticion) if (ahora - momento > 60000) ultimaPeticion.delete(k);
  const anterior = ultimaPeticion.get(clave) || 0;
  if (ahora - anterior < ESPERA_ENTRE_PETICIONES_MS) throw new ApiError(429, 'Espera un momento antes de volver a usar la IA.');
  ultimaPeticion.set(clave, ahora);
}

// Envía los mensajes y devuelve el texto de la respuesta.
export async function chatNemotron(messages, { maxTokens = 1200, temperature = 0.3 } = {}) {
  if (!env.ia.nemotronApiKey) throw new ApiError(503, 'La IA no está configurada en el servidor.');
  const controlador = new AbortController();
  const corte = setTimeout(() => controlador.abort(), TIEMPO_MAX_MS);
  try {
    const res = await fetch(`${env.ia.nemotronBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.ia.nemotronApiKey}` },
      body: JSON.stringify({
        model: env.ia.nemotronModel,
        messages,
        temperature,
        top_p: 0.9,
        max_tokens: maxTokens,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: controlador.signal,
    });
    if (res.status === 401) throw new ApiError(502, 'La clave de la IA no es válida.');
    if (res.status === 429) throw new ApiError(429, 'La IA está saturada. Intenta de nuevo en un momento.');
    if (!res.ok) throw new ApiError(502, `El servicio de IA respondió con error ${res.status}.`);
    const json = await res.json();
    return String(json?.choices?.[0]?.message?.content || '').trim();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') throw new ApiError(504, 'La IA tardó demasiado en responder. Intenta de nuevo.');
    throw new ApiError(502, 'No fue posible contactar el servicio de IA.');
  } finally {
    clearTimeout(corte);
  }
}

import { ApiError } from '../../utils/ApiError.js';
import { chatNemotron, validarRitmo } from './nemotron.client.js';
import { RESOLUCION_MOKO } from './conocimientoMoko.js';
import { RESOLUCION_FUSARIUM } from './conocimientoFusarium.js';
import { REFERENCIA_LABORES } from './conocimientoLabores.js';

// IA sobre la evaluación de labores culturales (app móvil), con los datos que el evaluador cargó en la visita:
// - resumen: borrador de la observación general (situación, hallazgos, recomendaciones y conclusión) solo con esos datos;
// - revisión: inconsistencias antes de enviar (reglas fijas + revisión de la IA entre estados y observaciones).
// No consulta la base de datos; el evaluador revisa y decide.

const LABORES = [
  ['controlMaleza', 'Control de maleza'],
  ['drenajes', 'Drenajes'],
  ['desmache', 'Desmache'],
  ['programaFertilizacion', 'Programa de fertilización'],
  ['fitosaneo', 'Fitosanidad'],
  ['reduccionInoculo', 'Reducción temprana de inóculo'],
];
const nombreEstado = (e) => (String(e || '').toLowerCase().startsWith('en ejec') ? 'En ejecución' : e || 'Pendiente');

// Texto plano y ordenado con los datos de la visita, que es lo único que ve la IA.
function datosEnTexto(v) {
  const lineas = [`Finca: ${v.fincaNombre || 'sin nombre'}${v.fecha ? ` · Fecha: ${v.fecha}` : ''}${v.semana ? ` · Semana: ${v.semana}` : ''}`, ''];
  (v.lotes || []).forEach((l) => {
    lineas.push(`Lote ${l.nombre || '?'}:`);
    LABORES.forEach(([k, nombre]) => lineas.push(`  - ${nombre}: ${nombreEstado(l[k])}`));
    lineas.push(`  - Observación del lote: ${l.observacion?.trim() || '(sin observación)'}`);
  });
  lineas.push('');
  lineas.push(`Moko presente: ${v.moko?.presente ? `Sí (lotes: ${(v.moko.lotes || []).join(', ') || 'no indicados'})` : 'No'}`);
  lineas.push(`Fusarium (FOC R4) presente: ${v.fusarium?.presente ? `Sí (lotes: ${(v.fusarium.lotes || []).join(', ') || 'no indicados'})` : 'No'}`);
  lineas.push(`Cumple protocolo FOC-R4 (Ley 2081 de 2024): ${v.cumpleProtocoloFocR4 ? 'Sí' : 'No'}`);
  lineas.push(`Cumple protocolo Moko: ${v.cumpleProtocoloMoko ? 'Sí' : 'No'}`);
  if (v.observacionGeneral?.trim()) lineas.push('', `Observación general escrita por el evaluador: ${v.observacionGeneral.trim()}`);
  return lineas.join('\n');
}

function validarVisita(v) {
  if (!v || !Array.isArray(v.lotes) || !v.lotes.length) throw ApiError.badRequest('La visita no tiene lotes evaluados.');
  if (v.lotes.length > 80) throw ApiError.badRequest('La visita tiene demasiados lotes para la IA.');
}

const INSTRUCCIONES_RESUMEN = `Eres un asistente de técnicos agrícolas de fincas bananeras en Colombia. Vas a recibir los datos de una visita de evaluación de labores culturales.
Redacta la OBSERVACIÓN GENERAL de la visita en español claro, técnico y conciso, con estas partes (usa exactamente estos títulos):

Situación general:
(un párrafo corto: cuántos lotes se evaluaron, qué labores están al día y cuáles atrasadas, mencionando los lotes)

Hallazgos:
(Moko y Fusarium con sus lotes, y el cumplimiento de los protocolos de bioseguridad; si no hay hallazgos, dilo en una frase)

Recomendaciones:
(lista numerada, una por lote o por tema; SOLO sobre las labores en Pendiente o En ejecución, los hallazgos y lo que dicen las observaciones de los lotes)

Conclusión:
(un párrafo corto)

Reglas:
- Usa SOLO los datos recibidos. No inventes cifras, causas, productos, dosis, fechas ni lotes que no estén en los datos.
- Conserva exactamente los nombres de los lotes y los datos de las observaciones.
- Si el evaluador ya escribió una observación general, intégrala sin perder su contenido.
- SIN CITAS: no menciones resoluciones, normas, numerales, artículos, estudios ni fuentes en el texto (nada de
  «Res. ICA…», «num. 4.1», «art. 7» ni paréntesis con referencias). Usa el conocimiento de abajo como propio y escribe
  solo la acción concreta.
- MOKO: si hay Moko presente o alguna observación menciona síntomas de Moko, las recomendaciones deben apoyarse en las
  medidas CONCRETAS sobre Moko de abajo (por ejemplo «notificar el caso sospechoso al ICA», «delimitar la zona roja de 5 m
  y aislarla», «pediluvio con amonio cuaternario al 1 %»). Prioriza: notificación al ICA, delimitación de zona roja y
  amarilla, erradicación, desinfección de herramientas y calzado, suspensión del riego y prohibiciones. Si no hay Moko,
  menciona como mucho el monitoreo permanente y la desinfección de herramientas, solo si viene al caso.
- FUSARIUM (FOC R4T): si hay Fusarium presente o una observación menciona síntomas de marchitez, usa las medidas sobre
  Fusarium de abajo: primero NO intervenir la planta, señalarla, cercarla y notificar de inmediato al ICA; luego
  bioseguridad (pediluvio, herramientas exclusivas, «entre y salga limpio»). No mezcles medidas de Moko con las de Fusarium.
- LABORES ATRASADAS: cuando una labor esté pendiente o en ejecución explica en una frase por qué importa y qué debe quedar
  bien hecho, solo con lo que dice el conocimiento de abajo. No inventes frecuencias, dosis ni umbrales que no estén ahí.
- Incluye una recomendación por CADA labor en Pendiente o En ejecución de cada lote (no omitas ninguna).
- Redacción humana: escribe como un ingeniero agrónomo que le deja el informe al administrador de la finca, en tono
  cercano y profesional, con frases completas y bien conectadas. Varía los verbos (realizar, terminar, revisar, programar,
  priorizar, limpiar…) y la forma de empezar las frases; no repitas la misma plantilla en cada línea. Agrupa en una sola
  recomendación lo de un mismo lote cuando tenga sentido. Evita fórmulas rígidas, frases de relleno y palabras rebuscadas.
  Nunca pegues el estado a la frase («realizar el control de maleza en Pendiente» está MAL).
  Ejemplo del tono buscado: «En el lote 6 conviene hacer cuanto antes el control de maleza, que sigue pendiente: la
  gramínea en el plateo le quita nutrientes a la planta y puede hospedar plagas. Aprovechen también para terminar el
  desmache, que va en ejecución, cuidando de no dejar dobles ni rebrotes.»
- Formato: los títulos exactamente como arriba (Situación general:, Hallazgos:, Recomendaciones:, Conclusión:), no en
  mayúsculas. Las recomendaciones van numeradas (1., 2., 3.…), cada una en su propia línea.
- Antes de terminar, verifica que TODA labor en Pendiente o En ejecución de cada lote tenga su recomendación, y que la
  conclusión no diga que algo está hecho o avanzado si en los datos no es así.
- Respeta el estado EXACTO de cada labor según los datos (Pendiente = no se ha hecho; En ejecución = va a medias). No
  cambies un estado por otro.
- Un hallazgo de Moko o Fusarium marcado en campo es un CASO SOSPECHOSO: no uses «confirmado», «se confirma» ni «presencia confirmada»; escribe «caso sospechoso de Moko» (o de Fusarium). Solo el ICA lo confirma.
- Texto plano: sin negritas, sin asteriscos ni otro formato markdown.
- Responde solo con el texto, sin comillas ni explicaciones adicionales.

Resumen de la norma vigente sobre Moko:
${RESOLUCION_MOKO}

Resumen de la norma vigente sobre Fusarium R4T y bioseguridad:
${RESOLUCION_FUSARIUM}

${REFERENCIA_LABORES}`;

const INSTRUCCIONES_REVISION = `Eres un revisor de calidad de evaluaciones de labores culturales en fincas bananeras. Vas a recibir los datos de una visita.
Busca CONTRADICCIONES entre el estado marcado de una labor y lo que dice la observación del mismo lote. Ejemplos:
- Control de maleza "Hecho" pero la observación dice que hay maleza alta o enmalezado.
- Drenajes "Hecho" pero la observación dice que el drenaje está tapado o sin limpiar.
- La observación menciona Moko o Fusarium en un lote pero el hallazgo correspondiente está en "No" o no incluye ese lote.
No reportes nada que no sea una contradicción clara. No opines sobre la redacción.
Responde SOLO con un arreglo JSON (sin texto adicional), por ejemplo:
[{"lote":"5","mensaje":"Control de maleza está en Hecho pero la observación dice que hay maleza alta."}]
Si no hay contradicciones, responde exactamente: []`;

// Reglas fijas (sin IA): faltantes y datos incompletos.
function avisosFijos(v) {
  const avisos = [];
  if (v.moko?.presente && !(v.moko.lotes || []).length) avisos.push({ tipo: 'FALTA', mensaje: 'Marcaste Moko presente pero no indicaste en qué lotes.' });
  if (v.fusarium?.presente && !(v.fusarium.lotes || []).length) avisos.push({ tipo: 'FALTA', mensaje: 'Marcaste Fusarium presente pero no indicaste en qué lotes.' });
  (v.lotes || []).forEach((l) => {
    const atrasadas = LABORES.filter(([k]) => nombreEstado(l[k]) !== 'Hecho').map(([, n]) => n);
    if (atrasadas.length && !l.observacion?.trim()) {
      avisos.push({ tipo: 'FALTA', lote: l.nombre, mensaje: `Lote ${l.nombre}: tiene labores sin terminar (${atrasadas.join(', ')}) y no tiene observación.` });
    }
  });
  if (v.moko?.presente && !v.cumpleProtocoloMoko) avisos.push({ tipo: 'ATENCION', mensaje: 'Hay Moko presente y no se marcó el cumplimiento del protocolo Moko.' });
  if (v.fusarium?.presente && !v.cumpleProtocoloFocR4) avisos.push({ tipo: 'ATENCION', mensaje: 'Hay Fusarium presente y no se marcó el cumplimiento del protocolo FOC-R4.' });
  return avisos;
}

// Extrae el arreglo JSON de la respuesta (a veces viene con texto o bloque de código alrededor).
function leerArregloJson(texto) {
  const inicio = texto.indexOf('[');
  const fin = texto.lastIndexOf(']');
  if (inicio < 0 || fin < inicio) return [];
  try {
    const arr = JSON.parse(texto.slice(inicio, fin + 1));
    return Array.isArray(arr) ? arr.filter((a) => a && typeof a.mensaje === 'string' && a.mensaje.trim()) : [];
  } catch {
    return [];
  }
}

export const visitaIaService = {
  async resumen(visita, usuarioId) {
    validarVisita(visita);
    validarRitmo(`resumen:${usuarioId || 'anon'}`);
    const texto = await chatNemotron(
      [
        { role: 'system', content: INSTRUCCIONES_RESUMEN },
        { role: 'user', content: datosEnTexto(visita) },
      ],
      { maxTokens: 1500, temperature: 0.3 },
    );
    if (!texto) throw new ApiError(502, 'La IA no devolvió un texto.');
    // Texto plano para la app: sin comillas envolventes ni marcas de negrita/cursiva de markdown.
    // Por si el modelo igual menciona la referencia técnica de labores: se quita del texto.
    const sinReferencia = texto.replace(/\s*\((?:según )?(?:la )?referencia técnica[^)]*\)/gi, '').replace(/,?\s*según (?:la )?referencia técnica/gi, '');
    // Por si igual cita normas o numerales: se quitan los paréntesis con referencias y las menciones sueltas.
    const sinCitas = sinReferencia
      .replace(/\s*\((?:[^()]*?(?:Res\.|Resoluci[oó]n|num\.|numeral|art\.|art[ií]culo|ICA \d)[^()]*)\)/gi, '')
      .replace(/,?\s*(?:seg[uú]n|conforme a|de acuerdo con) (?:la )?(?:Res\.|Resoluci[oó]n) ICA [\d ]+de \d{4}(?:,? (?:num\.|numeral|art\.) [\d.]+)?/gi, '');
    // Un hallazgo de campo es siempre un caso sospechoso: si el modelo igual dice «confirmado», se corrige.
    const sinConfirmar = sinCitas
      .replace(/caso sospechoso confirmado/gi, 'caso sospechoso')
      .replace(/se confirm[óo] la presencia de (Moko|Fusarium)/gi, 'se reportó un caso sospechoso de $1')
      .replace(/se confirma la presencia de (Moko|Fusarium)/gi, 'se reporta un caso sospechoso de $1')
      .replace(/presencia confirmada de (Moko|Fusarium)/gi, 'caso sospechoso de $1')
      .replace(/(Moko|Fusarium) confirmado/gi, 'caso sospechoso de $1')
      .replace(/el cumplimiento del protocolo (Moko|FOC[- ]?R4T?) es No\b/gi, 'no se cumple el protocolo $1')
      .replace(/el cumplimiento del protocolo (Moko|FOC[- ]?R4T?) es S[ií]\b/gi, 'se cumple el protocolo $1');
    const limpio = sinConfirmar.replace(/^["“]|["”]$/g, '').replace(/\*\*|__/g, '').replace(/^#+\s*/gm, '').trim();
    return { observacion: limpio.slice(0, 5000) };
  },

  async revisar(visita, usuarioId) {
    validarVisita(visita);
    const avisos = avisosFijos(visita);
    let revisadaConIa = false;
    try {
      validarRitmo(`revision:${usuarioId || 'anon'}`);
      const texto = await chatNemotron(
        [
          { role: 'system', content: INSTRUCCIONES_REVISION },
          { role: 'user', content: datosEnTexto(visita) },
        ],
        { maxTokens: 800, temperature: 0.1 },
      );
      leerArregloJson(texto)
        .slice(0, 15)
        .forEach((a) => {
          const lote = a.lote ? String(a.lote).replace(/^lote\s*/i, '') : null;
          const mensaje = a.mensaje.trim();
          avisos.push({ tipo: 'CONTRADICCION', lote, mensaje: lote && !/^lote\s/i.test(mensaje) ? `Lote ${lote}: ${mensaje}` : mensaje });
        });
      revisadaConIa = true;
    } catch {
      // Sin IA (caída, saturada o sin clave): quedan solo las reglas fijas.
    }
    return { avisos, revisadaConIa };
  },
};

export default visitaIaService;

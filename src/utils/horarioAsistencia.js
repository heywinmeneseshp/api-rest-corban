// Horario de trabajo: horas por día de lunes (0) a domingo (6). Se guarda como JSON de 7 números.
// Prioridad: horario propio del colaborador → el de su finca o lugar habitual → predeterminado (lunes a sábado, 8 h).
export const HORARIO_PREDETERMINADO = [8, 8, 8, 8, 8, 8, 0];

export function parseHorario(valor) {
  if (!valor) return null;
  try {
    const h = typeof valor === 'string' ? JSON.parse(valor) : valor;
    if (!Array.isArray(h) || h.length !== 7) return null;
    const n = h.map((x) => Number(x));
    return n.every((x) => Number.isFinite(x) && x >= 0 && x <= 24) ? n.map((x) => Math.round(x * 100) / 100) : null;
  } catch {
    return null;
  }
}

// Valida lo que llega de la web: 7 números entre 0 y 24 (o null para quitar). Lanza si no sirve.
export function normalizarHorarioEntrada(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const h = parseHorario(valor);
  if (!h) throw new Error('El horario debe tener 7 días con horas entre 0 y 24');
  return JSON.stringify(h);
}

export const totalSemana = (h) => Math.round(h.reduce((t, x) => t + x, 0) * 100) / 100;

// Horario que aplica y de dónde sale: { horas, origen: 'COLABORADOR' | 'FINCA' | 'LUGAR' | 'PREDETERMINADO' }.
export function horarioEfectivo(colaborador, finca, lugar) {
  const propio = parseHorario(colaborador?.horario);
  if (propio) return { horas: propio, origen: 'COLABORADOR' };
  const deFinca = colaborador?.fincaId ? parseHorario(finca?.horarioAsistencia) : null;
  if (deFinca) return { horas: deFinca, origen: 'FINCA' };
  const deLugar = colaborador?.lugarId ? parseHorario(lugar?.horario) : null;
  if (deLugar) return { horas: deLugar, origen: 'LUGAR' };
  return { horas: HORARIO_PREDETERMINADO, origen: 'PREDETERMINADO' };
}

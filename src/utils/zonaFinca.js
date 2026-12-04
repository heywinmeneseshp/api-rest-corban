// Zona de una finca para el recorrido del evaluador: su perímetro (KML) si lo tiene, o su centro (latitud/longitud).
// Se considera que salió cuando está a más de 500 m por fuera del perímetro o, sin perímetro, a más de 2 km del centro.
export const MARGEN_PERIMETRO_M = 500;
export const RADIO_SIN_PERIMETRO_M = 2000;

export function perimetroDe(valor) {
  let datos = valor;
  if (typeof datos === 'string') {
    try {
      datos = JSON.parse(datos);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(datos)) return null;
  const puntos = datos.filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
  return puntos.length > 2 ? puntos.map(([lat, lng]) => [Number(lat), Number(lng)]) : null;
}

const rad = (g) => (g * Math.PI) / 180;
export function metrosEntre(lat1, lng1, lat2, lng2) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

function dentro(lat, lng, poligono) {
  let d = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i, i += 1) {
    const [yi, xi] = poligono[i];
    const [yj, xj] = poligono[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

// Metros desde el punto hasta el borde del polígono (0 si está dentro). Proyección plana local: suficiente para unos km.
export function metrosFueraDelPerimetro(lat, lng, poligono) {
  if (dentro(lat, lng, poligono)) return 0;
  const mLat = 111320;
  const mLng = 111320 * Math.cos(rad(lat));
  let min = Infinity;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i, i += 1) {
    const ax = (poligono[j][1] - lng) * mLng;
    const ay = (poligono[j][0] - lat) * mLat;
    const bx = (poligono[i][1] - lng) * mLng;
    const by = (poligono[i][0] - lat) * mLat;
    const dx = bx - ax;
    const dy = by - ay;
    const largo = dx * dx + dy * dy;
    const t = largo ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo)) : 0;
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

/** { perimetro: [[lat,lng]...] | null, centro: { lat, lng } | null } */
export function zonaDeFinca(finca) {
  const centro = finca?.latitud !== null && finca?.latitud !== undefined && finca?.longitud !== null && finca?.longitud !== undefined ? { lat: Number(finca.latitud), lng: Number(finca.longitud) } : null;
  return { perimetro: perimetroDe(finca?.perimetro), centro };
}

/** true si el punto está fuera de la zona de la finca (con margen). Sin perímetro ni centro no se puede saber: false. */
export function fueraDeZona(zona, lat, lng) {
  if (zona?.perimetro) return metrosFueraDelPerimetro(lat, lng, zona.perimetro) > MARGEN_PERIMETRO_M;
  if (zona?.centro) return metrosEntre(lat, lng, zona.centro.lat, zona.centro.lng) > RADIO_SIN_PERIMETRO_M;
  return false;
}

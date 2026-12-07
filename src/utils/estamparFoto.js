import sharp from 'sharp';

// Estampa una franja con texto (ubicación, fecha y hora…) en la parte de abajo de una foto. Respeta la orientación EXIF, reduce a
// 1600 px de ancho como máximo y devuelve JPEG. El texto queda dentro de la imagen: no se puede quitar después.
const escapar = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function estamparFoto(buffer, lineas) {
  const base = sharp(buffer, { failOn: 'none' }).rotate().resize({ width: 1600, withoutEnlargement: true });
  const { data, info } = await base.jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
  const ancho = info.width;
  const fuente = Math.max(16, Math.round(ancho / 38));
  const alto = Math.round(fuente * 1.45 * lineas.length + fuente);
  const textos = lineas
    .map((l, i) => `<text x="${Math.round(fuente * 0.7)}" y="${Math.round(fuente * 1.25 + i * fuente * 1.45)}">${escapar(l)}</text>`)
    .join('');
  const svg = Buffer.from(
    `<svg width="${ancho}" height="${alto}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)"/>
      <g font-family="DejaVu Sans, Arial, sans-serif" font-size="${fuente}" font-weight="bold" fill="#ffffff">${textos}</g>
    </svg>`,
  );
  return sharp(data)
    .composite([{ input: svg, gravity: 'south' }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

export default estamparFoto;

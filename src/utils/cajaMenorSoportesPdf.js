import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

// Anexa al PDF de la legalización los soportes de cada gasto, una página por soporte: un encabezado verde con el gasto
// (n.°, fecha, proveedor, factura, valor) y debajo la foto o cada página del PDF del soporte, escalada para caber.
// Imágenes que pdf-lib no lee (WEBP, HEIC) o archivos dañados quedan como una página con el aviso y el enlace a Drive.
const VERDE = rgb(22 / 255, 101 / 255, 52 / 255);
const CARTA = [612, 792];
const MARGEN = 18;
const ALTO_CAB = 40; // banda (34) + separación

const pesos = (n) => `$ ${Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
const fecha = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
// Helvetica estándar solo admite WinAnsi: se quitan caracteres que no puede dibujar.
const limpio = (t) => String(t || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

export async function anexarSoportesLegalizacion(pdfBase, gastosConSoportes) {
  const doc = await PDFDocument.load(pdfBase);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const normal = await doc.embedFont(StandardFonts.Helvetica);

  const pagina = (g, i, total, s, j, nSop, parte = '') => {
    const p = doc.addPage(CARTA);
    const [w, h] = CARTA;
    const ancho = w - MARGEN * 2;
    const tope = h - MARGEN;
    const blanco = rgb(1, 1, 1);
    const suave = rgb(0.82, 0.93, 0.85);
    // Banda verde: a la izquierda el gasto y el documento; a la derecha el valor y la página del soporte.
    p.drawRectangle({ x: MARGEN, y: tope - 34, width: ancho, height: 34, color: VERDE });
    const docTxt = g.tipoDocumento === 'CUENTA_COBRO' ? 'Cuenta de cobro' : g.tipoDocumento === 'RECIBO_CAJA' ? 'Recibo de caja menor' : 'Factura';
    const titulo = limpio(`Soporte del gasto ${i + 1} de ${total} · ${docTxt} ${g.numeroFactura || 's/n'}`);
    p.drawText(titulo, { x: MARGEN + 10, y: tope - 14, size: 11, font: negrita, color: blanco });
    const sub = limpio(`${fecha(g.fecha)}  ·  ${g.proveedor || 'Sin proveedor'}${g.nit ? `  ·  NIT ${g.nit}` : ''}`).slice(0, 95);
    p.drawText(sub, { x: MARGEN + 10, y: tope - 27, size: 8.5, font: normal, color: suave });
    const valor = limpio(pesos(g.valor));
    p.drawText(valor, { x: MARGEN + ancho - 10 - negrita.widthOfTextAtSize(valor, 13), y: tope - 15, size: 13, font: negrita, color: blanco });
    const pie = limpio([nSop > 1 ? `Archivo ${j + 1} de ${nSop}` : '', parte.replace(/^ · /, '')].filter(Boolean).join(' · '));
    if (pie) p.drawText(pie, { x: MARGEN + ancho - 10 - normal.widthOfTextAtSize(pie, 8), y: tope - 27, size: 8, font: normal, color: suave });
    p.drawText(limpio(s.nombre || '').slice(0, 110), { x: MARGEN, y: 6, size: 7, font: normal, color: rgb(0.45, 0.45, 0.45) });
    return { p, area: { x: MARGEN, y: MARGEN, w: w - MARGEN * 2, h: h - MARGEN * 2 - ALTO_CAB } };
  };

  const encajar = (ow, oh, area) => {
    const esc = Math.min(area.w / ow, area.h / oh, 1.5);
    const ww = ow * esc;
    const hh = oh * esc;
    return { x: area.x + (area.w - ww) / 2, y: area.y + (area.h - hh), width: ww, height: hh };
  };

  const total = gastosConSoportes.length;
  for (let i = 0; i < total; i++) {
    const g = gastosConSoportes[i];
    const archivos = g.archivos || [];
    for (let j = 0; j < archivos.length; j++) {
      const s = archivos[j];
      try {
        if (!s.buffer) throw new Error(s.error || 'no se pudo descargar');
        const mime = String(s.mime || '').toLowerCase();
        if (mime === 'application/pdf') {
          const origen = await PDFDocument.load(s.buffer, { ignoreEncryption: true });
          const n = origen.getPageCount();
          const embebidas = await doc.embedPdf(origen, [...Array(n).keys()]);
          embebidas.forEach((emb, k) => {
            const { p, area } = pagina(g, i, total, s, j, archivos.length, n > 1 ? ` · Página ${k + 1} de ${n}` : '');
            p.drawPage(emb, encajar(emb.width, emb.height, area));
          });
        } else if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png') {
          const img = mime === 'image/png' ? await doc.embedPng(s.buffer) : await doc.embedJpg(s.buffer);
          const { p, area } = pagina(g, i, total, s, j, archivos.length);
          p.drawImage(img, encajar(img.width, img.height, area));
        } else {
          throw new Error(`formato ${mime || 'desconocido'} no se puede incrustar en el PDF`);
        }
      } catch (err) {
        const { p, area } = pagina(g, i, total, s, j, archivos.length);
        p.drawText(limpio(`No se pudo incluir este soporte (${err.message}).`).slice(0, 110), { x: area.x, y: area.y + area.h - 20, size: 10, font: normal, color: rgb(0.7, 0.1, 0.1) });
        if (s.urlDrive) p.drawText(limpio(`Ver en Google Drive: ${s.urlDrive}`).slice(0, 120), { x: area.x, y: area.y + area.h - 36, size: 8, font: normal, color: rgb(0.2, 0.2, 0.2) });
      }
    }
  }
  return Buffer.from(await doc.save());
}

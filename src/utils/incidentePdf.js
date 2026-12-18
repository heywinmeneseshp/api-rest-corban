import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

// Informe de un incidente: reporte, investigación, acciones y fotos. Recibe el detalle ya filtrado para quien lo pide.
const VERDE = [22, 101, 52];
const fecha = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const fechaHora = (v) => (v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota', hourCycle: 'h23' }) : '');
// Helvetica estándar solo dibuja WinAnsi: se cambian las comillas y guiones tipográficos y se quita el resto.
const limpio = (t) =>
  String(t ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—•]/g, '-')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '');

export function generarIncidentePdf({ incidente: i, tipo, gravedad, estado, fotos = [] }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, ancho, 22, 'F');
  doc.setTextColor(255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`Informe de incidente N.° ${i.numero}`, 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(limpio(i.titulo).slice(0, 110), 14, 16);
  doc.setTextColor(0);

  const tabla = (head, body, columnStyles) =>
    autoTable(doc, {
      startY: doc.lastAutoTable ? doc.lastAutoTable.finalY + 5 : 28,
      head,
      body: body.map((f) => f.map(limpio)),
      theme: 'grid',
      headStyles: { fillColor: VERDE, fontSize: 9.5 },
      styles: { fontSize: 9, cellPadding: 1.8, valign: 'top' },
      columnStyles,
      margin: { left: 14, right: 14, bottom: 16 },
    });
  const campos = (titulo, filas) => {
    const con = filas.filter(([, v]) => v);
    if (con.length) tabla([[{ content: titulo, colSpan: 2 }]], con, { 0: { fontStyle: 'bold', cellWidth: 46 } });
  };

  campos('Datos del incidente', [
    ['Tipo', tipo],
    ['Gravedad', gravedad],
    ['Estado', estado],
    ['Fecha y hora', [fecha(i.fecha), i.hora].filter(Boolean).join(' ')],
    ['Finca', i.finca?.nombre],
    ['Lote', i.lote?.codigo],
    ['Lugar', i.lugar],
    ['Equipo', i.equipo ? [`${i.equipo.codigo} - ${i.equipo.nombre}`, i.equipoDetalle].filter(Boolean).join(' · ') : null],
    ['Reportado por', i.usuario ? `${i.usuario.nombre} (${fechaHora(i.creadoEn)})` : null],
    ['En copia', (i.copias || []).map((c) => c.nombre).join(', ')],
  ]);
  campos('Qué pasó', [
    ['Descripción', i.reservado ? 'Información reservada: hubo personas lesionadas.' : i.descripcion],
    ['Personas involucradas', i.personas],
    ['Lesionados', i.hayLesionados ? (i.lesionadosReservado ? 'Sí (detalle reservado)' : i.lesionados || 'Sí') : 'No se reportaron'],
    ['Daños', i.danos],
    ['Atención inmediata', i.atencionInmediata],
  ]);
  campos('Investigación', [
    ['Responsable', i.responsable?.nombre],
    ['Causa preliminar', i.causaPreliminar],
    ['Causa definitiva', i.causaDefinitiva || (i.reservado ? null : 'Pendiente de establecer')],
    ['Conclusión', i.conclusion],
    ['Orden de mantenimiento', i.orden?.numero],
    ['Cerrado', i.cerradoEn ? `${fechaHora(i.cerradoEn)} por ${i.cerradoPor || ''}` : null],
  ]);
  if (i.acciones.length) {
    tabla(
      [['#', 'Acción', 'Responsable', 'Fecha límite', 'Estado']],
      i.acciones.map((a, n) => [
        n + 1,
        a.observacion ? `${a.descripcion}\nNota: ${a.observacion}` : a.descripcion,
        a.responsable?.nombre || a.responsableExterno || '-',
        fecha(a.fechaLimite) || '-',
        a.estado === 'CUMPLIDA' ? 'Cumplida' : 'Pendiente',
      ]),
      { 0: { cellWidth: 8 }, 2: { cellWidth: 42 }, 3: { cellWidth: 24 }, 4: { cellWidth: 22 } },
    );
  }

  // Fotos: dos por página, conservando la proporción.
  fotos.forEach((f, n) => {
    if (n % 2 === 0) doc.addPage();
    const y = n % 2 === 0 ? 14 : alto / 2 + 4;
    doc.setFontSize(8);
    doc.setTextColor(90);
    doc.text(limpio(`Foto ${n + 1}: ${f.nombre || ''}`).slice(0, 110), 14, y);
    try {
      const datos = new Uint8Array(f.buffer);
      const p = doc.getImageProperties(datos);
      const esc = Math.min((ancho - 28) / p.width, (alto / 2 - 24) / p.height);
      doc.addImage(datos, p.fileType, (ancho - p.width * esc) / 2, y + 3, p.width * esc, p.height * esc);
    } catch {
      doc.text('No se pudo incluir esta foto.', 14, y + 8);
    }
  });

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Página ${p} de ${paginas}`, ancho - 14, alto - 7, { align: 'right' });
  }
  return Buffer.from(doc.output('arraybuffer'));
}

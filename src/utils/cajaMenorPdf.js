import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

// PDFs de caja menor: legalización (gastos presentados para reembolso, con firmas) y reporte de movimientos de un período.
const VERDE = [22, 101, 52];
const pesos = (n) => `$ ${Number(n || 0).toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const fecha = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const fechaHora = (v) =>
  v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota', hourCycle: 'h23' }) : '';

function encabezado(doc, titulo, subtitulo) {
  const ancho = doc.internal.pageSize.getWidth();
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, ancho, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(titulo, 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(subtitulo, 14, 16);
  doc.setTextColor(0, 0, 0);
}

function datosCaja(doc, caja, y, extra = []) {
  const filas = [
    ['Caja', caja.nombre, 'Responsable', caja.responsable?.nombre || '—'],
    ['Finca', caja.finca?.nombre || '—', 'Fondo', pesos(caja.montoFondo)],
    ...extra,
  ];
  autoTable(doc, {
    startY: y,
    body: filas,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.2 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 28 }, 2: { fontStyle: 'bold', cellWidth: 28 } },
    margin: { left: 14, right: 14 },
  });
  return doc.lastAutoTable.finalY + 4;
}

const filasGastos = (gastos) =>
  gastos.map((g, i) => [i + 1, fecha(g.fecha), g.concepto, [g.proveedor, g.nit ? `NIT ${g.nit}` : null].filter(Boolean).join(' · ') || '—', g.numeroFactura || '—', g.soportes?.length ? 'Sí' : 'No', pesos(g.valor)]);

export function generarLegalizacionCajaMenorPdf({ caja, legalizacion, gastos, firmas }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  encabezado(doc, `Legalización de caja menor N.° ${legalizacion.numero}`, `${caja.nombre} · ${fecha(legalizacion.fecha)}`);
  // El responsable que figura es el de la caja cuando se creó la legalización.
  let y = datosCaja(doc, { ...caja, responsable: { nombre: legalizacion.responsable || caja.responsable?.nombre } }, 28, [
    ['Estado', legalizacion.estado === 'REEMBOLSADA' ? 'Reembolsada' : 'Pendiente de reembolso', 'Elaborada por', legalizacion.creadoPor || '—'],
    ...(legalizacion.reembolsadoEn ? [['Reembolsada', fechaHora(legalizacion.reembolsadoEn), 'Por', legalizacion.reembolsadoPor || '—']] : []),
    ...(legalizacion.observacion ? [['Observación', legalizacion.observacion, '', '']] : []),
  ]);
  autoTable(doc, {
    startY: y,
    head: [['#', 'Fecha', 'Concepto', 'Proveedor', 'Factura', 'Soporte', 'Valor']],
    body: filasGastos(gastos),
    foot: [['', '', '', '', '', 'Total', pesos(legalizacion.total)]],
    theme: 'grid',
    headStyles: { fillColor: VERDE, fontSize: 8.5 },
    footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 1.5 },
    columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 20 }, 4: { cellWidth: 20 }, 5: { cellWidth: 15, halign: 'center' }, 6: { cellWidth: 26, halign: 'right' } },
    margin: { left: 14, right: 14 },
  });
  y = doc.lastAutoTable.finalY + 28;
  if (y > doc.internal.pageSize.getHeight() - 20) {
    doc.addPage();
    y = 40;
  }
  doc.setFontSize(9);
  for (const [x, rotulo, nombreFirma, imagen] of [
    [14, 'Elaboró (responsable de la caja)', legalizacion.responsable || caja.responsable?.nombre || '', firmas?.responsable],
    [114, 'Aprobó / reembolsó', legalizacion.reembolsadoPor || '', firmas?.reembolso],
  ]) {
    // Firma guardada del usuario encima de la línea, en una caja de 60 × 20 mm conservando su proporción.
    if (imagen) {
      try {
        const p = doc.getImageProperties(imagen);
        const esc = Math.min(60 / p.width, 20 / p.height);
        const w = p.width * esc;
        const h = p.height * esc;
        doc.addImage(imagen, p.fileType || 'PNG', x + (82 - w) / 2, y - h - 1, w, h);
      } catch {
        // imagen dañada: queda solo la línea
      }
    }
    doc.line(x, y, x + 82, y);
    doc.text(nombreFirma, x, y + 5);
    doc.setTextColor(100);
    doc.text(rotulo, x, y + 10);
    doc.setTextColor(0);
  }
  return doc;
}

export function generarReporteCajaMenorPdf({ caja, gastos, legalizaciones, desde, hasta }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const periodo = desde || hasta ? `${desde ? fecha(desde) : 'inicio'} a ${hasta ? fecha(hasta) : 'hoy'}` : 'Todos los movimientos';
  encabezado(doc, 'Reporte de caja menor', `${caja.nombre} · ${periodo}`);
  const totalPeriodo = gastos.reduce((s, g) => s + Number(g.valor), 0);
  let y = datosCaja(doc, caja, 28, [
    ['Saldo actual', pesos(caja.saldo), 'Sin legalizar', pesos(caja.sinLegalizar)],
    ['Por reembolsar', pesos(caja.porReembolsar), 'Gastos período', pesos(totalPeriodo)],
  ]);
  autoTable(doc, {
    startY: y,
    head: [['#', 'Fecha', 'Concepto', 'Proveedor', 'Factura', 'Soporte', 'Valor']],
    body: gastos.length ? filasGastos(gastos) : [['', '', 'Sin gastos en el período', '', '', '', '']],
    foot: [['', '', '', '', '', 'Total', pesos(totalPeriodo)]],
    theme: 'grid',
    headStyles: { fillColor: VERDE, fontSize: 8.5 },
    footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 1.5 },
    columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 20 }, 4: { cellWidth: 20 }, 5: { cellWidth: 15, halign: 'center' }, 6: { cellWidth: 26, halign: 'right' } },
    margin: { left: 14, right: 14 },
  });
  if (legalizaciones.length) {
    y = doc.lastAutoTable.finalY + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Legalizaciones del período', 14, y);
    doc.setFont('helvetica', 'normal');
    autoTable(doc, {
      startY: y + 2,
      head: [['N.°', 'Fecha', 'Estado', 'Reembolsada', 'Total']],
      body: legalizaciones.map((l) => [l.numero, fecha(l.fecha), l.estado === 'REEMBOLSADA' ? 'Reembolsada' : 'Pendiente', l.reembolsadoEn ? fechaHora(l.reembolsadoEn) : '—', pesos(l.total)]),
      theme: 'grid',
      headStyles: { fillColor: VERDE, fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 1.5 },
      columnStyles: { 4: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
  }
  return doc;
}

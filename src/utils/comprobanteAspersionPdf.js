// Copia del generador del PDF de la web (app-corbana/lib/comprobanteAspersionExport.js) para servir el PDF a la app móvil.
// Mantener ambos iguales al cambiar el diseño. Sin los mapas de los recorridos (se dibujan en el navegador).
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

// PDF del "Comprobante de aplicación" de una aspersión ejecutada (Sanidad
// Vegetal → Comprobante de aspersiones). Mismo lenguaje visual que el aviso
// de aspersión (ver aspersionExport.js): se genera acá con jsPDF/autoTable,
// el backend nunca genera PDFs.
//
// Muestra: mezcla, hectáreas aplicadas, avión o dron, piloto,
// y quién ejecutó la aspersión. Un BORRADOR lleva marca de
// agua para que no se confunda con un comprobante emitido.
const VERDE = [22, 101, 52];
const VERDE_CLARO = [240, 253, 244];
const GRIS_BORDE = [226, 232, 240];
const GRIS_TEXTO = [55, 65, 81];
const GRIS_SUAVE = [148, 163, 184];
const BLANCO = [255, 255, 255];

const MEDIO_LABEL = { AVION: "Avión", DRON: "Dron", TERRESTRE: "Terrestre" };

function bordeRedondeado(doc, x, y, width, height) {
  doc.setDrawColor(...GRIS_BORDE);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, width, height, 2, 2, "S");
}

// Banda de título con las esquinas superiores redondeadas (mismo recurso
// que el aviso: se pinta antes de la tabla y la tabla solo escribe encima).
function bandaTitulo(doc, x, y, width, height, color) {
  const r = 2;
  doc.setFillColor(...color);
  doc.roundedRect(x, y, width, height, r, r, "F");
  doc.rect(x, y + height - r, width, r, "F");
}

function fechaLarga(fechaIso) {
  if (!fechaIso) return "—";
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return "—";
  const texto = d.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function fechaHora(fechaIso) {
  if (!fechaIso) return "—";
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota", hourCycle: "h23" });
}

function nombreUsuario(u) {
  if (!u) return "—";
  return `${u.nombre || ""} ${u.apellido || ""}`.trim() || u.usuario || "—";
}

// Coordenada decimal a grados, minutos y segundos (10° 44' 13,70" N).
function gms(valor, positivo, negativo) {
  if (valor === null || valor === undefined || valor === "") return null;
  const v = Number(valor);
  const a = Math.abs(v);
  const g = Math.floor(a);
  const m = Math.floor((a - g) * 60);
  const s = ((a - g) * 60 - m) * 60;
  return `${g}° ${m}' ${s.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}" ${v >= 0 ? positivo : negativo}`;
}

function numero(valor, decimales = 2) {
  if (valor === null || valor === undefined || valor === "") return "—";
  return Number(valor).toLocaleString("es-CO", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

function marcaAgua(doc, texto, color) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const angulo = 35;
  doc.saveGraphicsState();
  doc.setGState(new doc.GState({ opacity: 0.12 }));
  doc.setTextColor(...color);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(80);
  const rad = (angulo * Math.PI) / 180;
  const ancho = doc.getTextWidth(texto);
  doc.text(texto, pageWidth / 2 - (ancho / 2) * Math.cos(rad), pageHeight / 2 + (ancho / 2) * Math.sin(rad), { angle: angulo });
  doc.restoreGraphicsState();
  doc.setTextColor(0, 0, 0);
}

// `mapas`: imágenes (data URL) de los recorridos de la aplicación, una por KML del comprobante ([{ imagen, nombre, subidoEn }]);
// cada una va en su propia hoja después de la primera.
export function generarComprobanteAspersionPdf(c, { mapas = [] } = {}) {
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const margin = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  const asp = c.aspersion || {};
  const medio = c.medio || asp.medio;
  const emitido = c.estado === "EMITIDO";
  const anulado = c.estado === "ANULADO";

  let y = margin;

  // ── Encabezado ──
  doc.setFillColor(...VERDE);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, "F");
  doc.setTextColor(...BLANCO);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("CORBANA ZOMAC S.A.S.", margin + 6, y + 7);
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text("COMPROBANTE DE APLICACIÓN DE ASPERSIÓN", margin + 6, y + 12.8);
  doc.setFontSize(7);
  doc.text(anulado ? "ANULADO" : emitido ? "EMITIDO" : "BORRADOR", pageWidth - margin - 6, y + 7, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(c.numero || "", pageWidth - margin - 6, y + 12.8, { align: "right" });
  doc.setTextColor(0, 0, 0);
  y += 16 + 3;

  const base = {
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.5, halign: "center", cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 }, textColor: GRIS_TEXTO },
    margin: { left: margin, right: margin },
  };
  const ALTO_BANDA = 7;
  const etiqueta = (t) => ({ content: t, styles: { fontStyle: "bold", valign: "middle", minCellHeight: ALTO_BANDA, textColor: VERDE, fontSize: 7 } });
  // Encabezado con fondo verde y letras blancas (Hectáreas aplicadas, Piloto, Observaciones).
  const etiquetaVerde = (t) => ({ content: t, styles: { fontStyle: "bold", valign: "middle", minCellHeight: ALTO_BANDA, textColor: BLANCO, fontSize: 7 } });

  // ── Tarjetas: encabezado (verde o verde claro) + cuerpo con el dato ──
  // Compacto: todo, incluida la firma, cabe en la primera hoja.
  const GAP = 2;
  const ALTO_ENC = 5.5;
  const tam = (it) => (it.size || 10.5) * 0.88;
  const fila = (items) => {
    if (!items.length) return;
    const total = items.reduce((a, it) => a + (it.ratio || 1), 0);
    // Columnas de igual ancho: un recuadro de N columnas también ocupa los N-1 espacios entre ellas (los bordes coinciden entre filas).
    const unidad = (contentWidth - GAP * (total - 1)) / total;
    const ancho = (it) => (it.ratio || 1) * unidad + ((it.ratio || 1) - 1) * GAP;
    // Alto del cuerpo: el mayor de los textos (envueltos) de la fila.
    const preparados = items.map((it) => {
      const w = ancho(it);
      doc.setFont("helvetica", it.normal ? "normal" : "bold");
      doc.setFontSize(tam(it));
      const lineas = doc.splitTextToSize(String(it.valor ?? "—"), w - 8);
      return { it, w, lineas, alto: Math.max(7.5, lineas.length * (tam(it) * 0.42) + 4) };
    });
    const altoCuerpo = Math.max(...preparados.map((p2) => p2.alto));
    // Si la fila no cabe en la hoja, sigue en una nueva.
    if (y + ALTO_ENC + altoCuerpo > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = margin;
    }
    let x = margin;
    for (const { it, w, lineas } of preparados) {
      const claro = Boolean(it.claro);
      // cuerpo + borde
      doc.setFillColor(...BLANCO);
      doc.roundedRect(x, y, w, ALTO_ENC + altoCuerpo, 2, 2, "F");
      // encabezado
      bandaTitulo(doc, x, y, w, ALTO_ENC, claro ? VERDE_CLARO : VERDE);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.2);
      doc.setTextColor(...(claro ? VERDE : BLANCO));
      doc.text(it.titulo, x + w / 2, y + ALTO_ENC / 2 + 1, { align: "center" });
      bordeRedondeado(doc, x, y, w, ALTO_ENC + altoCuerpo);
      // valor
      doc.setFont("helvetica", it.normal ? "normal" : "bold");
      doc.setFontSize(tam(it));
      doc.setTextColor(...GRIS_TEXTO);
      const alineado = it.izquierda ? "left" : "center";
      const tx = it.izquierda ? x + 4 : x + w / 2;
      const inicio = y + ALTO_ENC + (altoCuerpo - lineas.length * (tam(it) * 0.42)) / 2 + tam(it) * 0.3;
      doc.text(lineas, tx, inicio + 0.6, { align: alineado, lineHeightFactor: 1.15 });
      x += w + GAP;
    }
    doc.setTextColor(0, 0, 0);
    y += ALTO_ENC + altoCuerpo + GAP;
  };

  // Cuadrícula fija de 4 columnas: cada recuadro ocupa 1 o 2 columnas, así los bordes coinciden de una fila a otra.
  const vacio = (v) => v === null || v === undefined || v === "";
  const par = (a, b, fmt) => (vacio(a) && vacio(b) ? "—" : `${vacio(a) ? "—" : fmt(a)}  -  ${vacio(b) ? "—" : fmt(b)}`);
  const T = 9.5; // tamaño de los valores
  const lat = gms(asp.finca?.latitud, "N", "S");
  const lng = gms(asp.finca?.longitud, "E", "O");
  const principal = (c.insumos || []).find((i) => i.esPrincipal) || null;
  const unidadP = principal?.unidad?.simbolo || principal?.unidad?.nombre || "";
  const asistentes = (c.participantes || []).filter((p) => p.rol === "ASISTENTE").map((p) => p.colaborador?.nombre).filter(Boolean);
  const manipuladores = (c.manipuladores || []).filter((m) => m?.nombre);

  // Piloto, aeronave y condiciones: siempre en la misma tabla, una fila por equipo (dividida entre varios pilotos y drones) o una
  // sola fila con los datos del comprobante. Terrestre no tiene piloto ni aeronave.
  const equiposPdf = (c.equipos || []).length
    ? c.equipos
    : medio !== "TERRESTRE"
      ? [
          {
            orden: 1,
            pilotoVisible: { nombre: c.pilotoVisible?.nombre || c.pilotoColaborador?.nombre || c.piloto || "—" },
            aeronave: c.aeronave,
            hectareas: c.hectareasAplicadas,
            horaInicio: c.horaInicio,
            horaFinal: c.horaFinal,
            temperaturaInicial: c.temperaturaInicial,
            temperaturaFinal: c.temperaturaFinal,
            velocidadViento: c.velocidadViento,
            humedadRelativaFinal: c.humedadRelativaFinal,
            asistentes: asistentes.map((nombre) => ({ nombre })),
          },
        ]
      : [];
  // Con la tabla de aplicación, la aeronave y el horario ya van ahí (no se repiten en tarjetas).
  const conTabla = equiposPdf.length > 0;

  // ── Datos generales de la finca ──
  fila([
    { titulo: "FINCA", valor: asp.finca?.nombre || "—", claro: true, size: 10.5 },
    { titulo: "SEMANA", valor: asp.semana?.codigo || asp.semana?.numeroSemana || "—", claro: true, size: 10.5 },
    // La fecha en que estaba programada la aspersión (no el momento en que se registró la ejecución).
    { titulo: "FECHA DE EJECUCIÓN", valor: fechaLarga(asp.fecha ? `${String(asp.fecha).slice(0, 10)}T12:00:00-05:00` : c.ejecutadoEn), claro: true, size: 9 },
    { titulo: "CULTIVO", valor: "Banano", claro: true, size: 10.5 },
  ]);
  fila([
    { titulo: "COORDENADA GEOGRÁFICA", valor: lat && lng ? `Lat: ${lat}   Long: ${lng}` : "—", ratio: conTabla ? 4 : 2, claro: true, size: 9, normal: true },
    // Tipo (Dron o Avión) antes del nombre de la aeronave.
    // Terrestre: no hay aeronave, solo el medio.
    ...(conTabla ? [] : [medio === "TERRESTRE"
      ? { titulo: "MEDIO DE APLICACIÓN", valor: "Terrestre", ratio: 2, claro: true, size: T }
      : { titulo: "AERONAVE", valor: c.aeronave ? `${MEDIO_LABEL[medio] ? `${MEDIO_LABEL[medio]} ` : ""}${c.aeronave}` : MEDIO_LABEL[medio] || "—", ratio: 2, claro: true, size: T }]),
  ]);
  fila([{ titulo: "MEZCLA APLICADA", valor: asp.mezcla?.nombre || asp.mezcla?.codigo || "—", claro: true, size: 10.5 }]);

  // ── Producto aplicado: el principal y, si hay, los secundarios (misma información) ──
  // Concentración (g/L) y dosis: las configuradas en el insumo, no las calculadas con la mezcla.
  const filaProducto = (ins, secundario) =>
    fila([
      { titulo: secundario ? "PLAGUICIDA SECUNDARIO" : "PLAGUICIDA APLICADO", valor: ins?.nombre || "—", size: T },
      { titulo: "INGREDIENTE ACTIVO", valor: (ins?.ingredientesActivos || []).join(", ") || "—", size: T },
      {
        titulo: "CONCENTRACIÓN",
        valor: !vacio(ins?.concentracionIa) ? String(ins.concentracionIa) : !secundario && !vacio(c.concentracionIa) ? numero(c.concentracionIa, 0) : "—",
        size: T,
      },
      {
        titulo: `DOSIS (${ins?.dosisUnidad?.simbolo || ins?.dosisUnidad?.nombre || ins?.unidad?.simbolo || unidadP || "L"}/ha)`,
        valor: ins?.dosisPorHectarea !== null && ins?.dosisPorHectarea !== undefined ? numero(ins.dosisPorHectarea, 2) : "—",
        size: T,
      },
    ]);
  // Los insumos configurados «no mostrar» en la mezcla no salen.
  if (principal && principal.mostrarEnComprobante !== false) filaProducto(principal, false);
  for (const sec of (c.insumos || []).filter((i) => i.esSecundario && i.mostrarEnComprobante !== false)) filaProducto(sec, true);
  fila([
    { titulo: "HECTÁREAS APLICADAS", valor: numero(c.hectareasAplicadas), size: 11, ratio: conTabla ? 2 : 1 },
    { titulo: "VOLUMEN POR HECTÁREA", valor: vacio(c.volumenAplicacionHa) ? "—" : `${numero(c.volumenAplicacionHa)} gal/ha`, size: 11, ratio: conTabla ? 2 : 1 },
    ...(conTabla ? [] : [{ titulo: "HORA INICIO - FINAL", valor: par(c.horaInicio, c.horaFinal, (v) => v), ratio: 2, size: T }]),
  ]);

  // ── Equipo y operación ──
  // Terrestre: sin piloto.
  if (equiposPdf.length) {
    const conDron = medio === "DRON";
    const sub = (t) => ({ content: t, styles: { fillColor: VERDE_CLARO, textColor: VERDE, fontStyle: "bold", fontSize: 6.5, halign: "center" } });
    const body = [];
    const filasAsistentes = new Set();
    for (const e of equiposPdf) {
      body.push([
        { content: String(e.orden), styles: { fontStyle: "bold" } },
        { content: e.pilotoVisible?.nombre || e.piloto?.nombre || "—", styles: { fontStyle: "bold", halign: "left" } },
        e.aeronave || "—",
        { content: numero(e.hectareas), styles: { fontStyle: "bold" } },
        par(e.horaInicio, e.horaFinal, (v) => v),
        par(e.temperaturaInicial, e.temperaturaFinal, (v) => numero(v, 1)),
        vacio(e.velocidadViento) ? "—" : `${numero(e.velocidadViento, 1)} km/h`,
        vacio(e.humedadRelativaFinal) ? "—" : `${numero(e.humedadRelativaFinal, 1)} %`,
      ]);
      if (!(e.asistentes || []).length) continue;
      filasAsistentes.add(body.length);
      body.push([
        "",
        { content: `Asistentes: ${e.asistentes.map((x) => x.nombre).join(", ")}`, colSpan: 7, styles: { halign: "left", fontSize: 7.5, textColor: GRIS_TEXTO } },
      ]);
    }
    // Mismo estilo de las tarjetas: banda verde con esquinas redondeadas arriba y borde redondeado alrededor; adentro solo
    // las líneas que separan filas y columnas (sin el borde cuadrado de la tabla).
    const y0 = y;
    const altoBanda = ALTO_ENC + 0.5;
    bandaTitulo(doc, margin, y0, contentWidth, altoBanda, VERDE);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(...BLANCO);
    doc.text(equiposPdf.length > 1 ? `EQUIPOS DE APLICACIÓN (PILOTO, ${conDron ? "DRON" : "AERONAVE"} Y CONDICIONES DE CADA VUELO)` : `APLICACIÓN (PILOTO, ${conDron ? "DRON" : "AERONAVE"} Y CONDICIONES)`, margin + contentWidth / 2, y0 + altoBanda / 2 + 1, { align: "center" });
    doc.setTextColor(0, 0, 0);
    const filasBody = body.length;
    autoTable(doc, {
      ...base,
      startY: y0 + altoBanda,
      styles: { ...base.styles, fontSize: 8.5, lineColor: GRIS_BORDE, lineWidth: 0, valign: "middle" },
      head: [[sub("EQ."), sub(conDron ? "PILOTO DEL DRON" : "PILOTO DEL AVIÓN"), sub(conDron ? "DRON" : "AERONAVE"), sub("HA"), sub("HORA"), sub("TEMP. °C"), sub("VIENTO"), sub("HR FINAL")]],
      body,
      columnStyles: { 0: { cellWidth: 9 }, 2: { cellWidth: 20 }, 3: { cellWidth: 15 }, 4: { cellWidth: 25 }, 5: { cellWidth: 22 }, 6: { cellWidth: 19 }, 7: { cellWidth: 17 } },
      didParseCell: (data) => {
        const ultimaFila = data.section === "body" && data.row.index === filasBody - 1;
        data.cell.styles.lineWidth = { top: 0, right: 0, bottom: ultimaFila ? 0 : 0.2, left: data.column.index > 0 && !(data.section === "body" && filasAsistentes.has(data.row.index)) ? 0.2 : 0 };
      },
    });
    const yFin = doc.lastAutoTable.finalY;
    bordeRedondeado(doc, margin, y0, contentWidth, yFin - y0);
    y = yFin + GAP;
  }

  // La pista solo aplica a las aspersiones con avión.
  const conAvion = medio !== "DRON" && medio !== "TERRESTRE";
  const conEquipos = conTabla;
  const terrestre = medio === "TERRESTRE";
  fila([
    ...(conAvion ? [{ titulo: "PISTA", valor: asp.pista?.nombre || "—", size: T }] : []),
    // Si se escribió solo el número, se agrega la unidad (m).
    // Terrestre: sin altura de vuelo.
    ...(terrestre ? [] : [{ titulo: "ALTURA DE VUELO", valor: c.alturaVuelo ? (/^\s*\d+([.,]\d+)?\s*$/.test(c.alturaVuelo) ? `${String(c.alturaVuelo).trim()} m` : c.alturaVuelo) : "—", size: T }]),
    { titulo: "ANCHO DE DEPOSICIÓN", valor: vacio(c.anchoDeposicion) ? "—" : `${numero(c.anchoDeposicion, 1)} m`, size: T },
    // Dividida en equipos: la temperatura, el viento y la humedad van en la tabla de equipos.
    ...(conEquipos ? [] : [{ titulo: "TEMPERATURA INICIAL - FINAL", valor: par(c.temperaturaInicial, c.temperaturaFinal, (v) => `${numero(v, 1)} °C`), ratio: conAvion ? 1 : terrestre ? 3 : 2, size: T }]),
    // Con la tabla de aplicación caben los cuatro en una sola fila.
    ...(conEquipos ? [
      { titulo: "TIEMPO DE REENTRADA", valor: vacio(c.tiempoReentrada) ? "—" : `${numero(c.tiempoReentrada, 0)} h`, size: T },
      { titulo: "TIEMPO DE CARENCIA", valor: vacio(c.tiempoCarencia) ? "—" : `${numero(c.tiempoCarencia, 0)} h`, size: T },
    ] : []),
  ]);

  // ── Condiciones y seguridad ──
  fila([
    ...(conEquipos ? [] : [{ titulo: "VELOCIDAD DEL VIENTO", valor: vacio(c.velocidadViento) ? "—" : `${numero(c.velocidadViento, 1)} km/h`, size: T }]),
    ...(conEquipos ? [] : [{ titulo: "HUMEDAD RELATIVA FINAL", valor: vacio(c.humedadRelativaFinal) ? "—" : `${numero(c.humedadRelativaFinal, 1)} %`, size: T }]),
    ...(conEquipos ? [] : [
      { titulo: "TIEMPO DE REENTRADA", valor: vacio(c.tiempoReentrada) ? "—" : `${numero(c.tiempoReentrada, 0)} h`, size: T },
      { titulo: "TIEMPO DE CARENCIA", valor: vacio(c.tiempoCarencia) ? "—" : `${numero(c.tiempoCarencia, 0)} h`, size: T },
    ]),
  ]);
  fila([
    // Quien aprueba (emite) el comprobante; mientras sea borrador, queda pendiente.
    { titulo: "PERSONA QUE AUTORIZA", valor: c.emitidoPor ? nombreUsuario(c.emitidoPor) : "Pendiente de aprobación", ratio: 2, size: T },
    {
      titulo: "MANIPULADORES DE PLAGUICIDAS",
      valor: manipuladores.length ? manipuladores.map((m) => `${m.nombre}${m.documento ? ` (CC ${m.documento})` : ""}`).join(", ") : "—",
      ratio: 2,
      normal: true,
      size: 9,
    },
  ]);

  // ── Aspersiones parciales ──
  if ((c.partes || []).length > 1) {
    c.partes.forEach((p, i) => {
      fila([
        { titulo: `PARTE ${i + 1}`, valor: p.aspersion || "—", ratio: 1, size: 9 },
        { titulo: "FECHA", valor: p.fecha, ratio: 1, size: 9 },
        { titulo: "HECTÁREAS", valor: numero(p.hectareas), ratio: 1, size: 9 },
        { titulo: "OBSERVACIONES", valor: p.observaciones || "—", normal: true, izquierda: true, ratio: 3, size: 8.5 },
      ]);
    });
  }

  // ── Observaciones ──
  if (c.observaciones) {
    fila([{ titulo: "OBSERVACIONES", valor: c.observaciones, normal: true, izquierda: true, size: 9 }]);
  }

  // ── Anulación (el documento anulado se conserva para auditoría) ──
  if (anulado) {
    fila([
      {
        titulo: "COMPROBANTE ANULADO",
        valor: `Motivo: ${c.motivoAnulacion || "—"} · ${fechaHora(c.anuladoEn)} · ${nombreUsuario(c.anuladoPor)}`,
        normal: true,
        izquierda: true,
        size: 9,
      },
    ]);
  }
  y += 1;

  // ── Quién ejecutó (y quién emitió) ──
  const firma = (titulo, usuario, fecha) => [
    {
      content: nombreUsuario(usuario),
      styles: { halign: "center", valign: "middle", minCellHeight: 10, fontStyle: "bold", cellPadding: { top: 1.5, right: 3, bottom: 4, left: 3 } },
    },
    { titulo, usuario, fecha },
  ];
  const columnas = [firma("EJECUTÓ LA ASPERSIÓN", c.ejecutadoPor, c.ejecutadoEn)];
  if (emitido) columnas.push(firma("EMITIÓ EL COMPROBANTE", c.emitidoPor, c.emitidoEn));
  if (anulado) columnas.push(firma("ANULÓ EL COMPROBANTE", c.anuladoPor, c.anuladoEn));
  autoTable(doc, {
    ...base,
    startY: y,
    styles: { ...base.styles, lineColor: GRIS_BORDE },
    body: [
      columnas.map((col) => col[0]),
      columnas.map((col) => ({ content: col[1].titulo, styles: { fontStyle: "bold", halign: "center", fontSize: 7.5, fillColor: VERDE_CLARO, textColor: VERDE } })),
    ],
    didDrawCell: (data) => {
      if (data.row.index !== 0) return;
      const col = columnas[data.column.index];
      if (!col) return;
      const { usuario, fecha } = col[1];
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...GRIS_SUAVE);
      const linea = [usuario?.cargo, fechaHora(fecha)].filter(Boolean).join(" · ");
      doc.text(linea, data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height - 2.5, { align: "center" });
      doc.setTextColor(0, 0, 0);
    },
  });
  y = doc.lastAutoTable.finalY + 6;

  // ── Pie ──
  doc.setDrawColor(...GRIS_BORDE);
  doc.setLineWidth(0.2);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRIS_SUAVE);
  doc.text(`Aspersión ${asp.numero || ""} · Generado automáticamente por Corbana — ${new Date().toLocaleDateString("es-CO")}`, margin, y + 4);
  doc.setTextColor(0, 0, 0);

  // ── Una hoja por recorrido (KML) ──
  mapas.forEach(({ imagen: mapa, nombre: nombreKml, subidoEn }, iMapa) => {
    doc.addPage();
    let y2 = margin;
    doc.setFillColor(...VERDE);
    doc.roundedRect(margin, y2, contentWidth, 12, 2, 2, "F");
    doc.setTextColor(...BLANCO);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(mapas.length > 1 ? `RECORRIDO DE LA APLICACIÓN (${iMapa + 1} DE ${mapas.length})` : "RECORRIDO DE LA APLICACIÓN", margin + 5, y2 + 7.8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`${c.numero || ""} · ${asp.finca?.nombre || ""}`, pageWidth - margin - 5, y2 + 7.8, { align: "right" });
    doc.setTextColor(0, 0, 0);
    y2 += 16;
    // Imagen 16:11 a lo ancho de la hoja.
    const altoImg = contentWidth * (1100 / 1600);
    doc.addImage(mapa, "JPEG", margin, y2, contentWidth, altoImg);
    doc.setDrawColor(...GRIS_BORDE);
    doc.rect(margin, y2, contentWidth, altoImg);
    y2 += altoImg + 6;
    // Leyenda.
    doc.setFontSize(8);
    doc.setTextColor(...GRIS_TEXTO);
    doc.setFillColor(239, 68, 68);
    doc.rect(margin, y2 - 2.5, 6, 1.6, "F");
    doc.text("Recorrido del KML", margin + 8, y2);
    doc.setDrawColor(100, 116, 139);
    doc.setLineDashPattern([1.5, 1], 0);
    doc.line(margin + 50, y2 - 1.7, margin + 56, y2 - 1.7);
    doc.setLineDashPattern([], 0);
    doc.text("Perímetro de la finca", margin + 58, y2);
    doc.setFillColor(250, 204, 21);
    doc.rect(margin + 100, y2 - 3, 6, 3, "F");
    doc.text("Área (polígonos del KML)", margin + 108, y2);
    y2 += 5;
    doc.setTextColor(...GRIS_SUAVE);
    doc.setFontSize(7);
    doc.text(`Archivo: ${nombreKml || "—"}${subidoEn ? ` · subido ${fechaHora(subidoEn)}` : ""}`, margin, y2);
    doc.setTextColor(0, 0, 0);
  });

  // Marca de agua en todas las hojas.
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    if (anulado) marcaAgua(doc, "ANULADO", [185, 28, 28]);
    else if (!emitido) marcaAgua(doc, "BORRADOR", [180, 83, 9]);
  }

  return doc;
}

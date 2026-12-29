import nodemailer from 'nodemailer';
import { configuracionService } from './configuracion.service.js';

const {
  SMTP_HOST,
  SMTP_PORT = '587',
  SMTP_USER,
  SMTP_PASS,
  SMTP_FROM = 'noreply@corbana.com',
  APP_URL = 'http://localhost:3003',
} = process.env;

// "2026-09-18" -> "18 de septiembre de 2026" — mismo criterio de fecha
// legible en español que ya usa el aviso en PDF (aspersionExport.js), para
// que el correo de cancelación no muestre la fecha en crudo (ISO).
function formatearFechaLarga(fechaIso) {
  if (!fechaIso) return '—';
  const [anio, mes, dia] = String(fechaIso).split('-').map(Number);
  if (!anio || !mes || !dia) return fechaIso;
  const fecha = new Date(anio, mes - 1, dia);
  return fecha.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
}

function escaparHtml(texto) {
  return String(texto || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// El nombre del sistema que va en el encabezado, el remitente y el asunto
// de todos los correos sale de Configuración → Marca (no está hardcodeado
// como "CORBANA"). Si nunca se configuró, cae a "Corbana". Nunca revienta:
// getMarcaApp() ya devuelve el default ante cualquier error.
async function obtenerMarca() {
  const { nombreApp } = await configuracionService.getMarcaApp();
  const nombre = nombreApp || 'Corbana';
  return { nombre, nombreHtml: escaparHtml(nombre), from: `${nombre} <${SMTP_FROM}>` };
}

const isConfigured = !!(SMTP_HOST && SMTP_USER && SMTP_PASS);

let transporter = null;

if (isConfigured) {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: parseInt(SMTP_PORT, 10),
    secure: SMTP_PORT === '465',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
}

// El mensaje de un Comunicado es texto plano escrito a mano en un
// textarea — se escapa antes de insertarlo en el HTML del correo (nunca se
// confía en texto libre de un formulario) y los saltos de línea se
// convierten a <br> para que se vea igual que se escribió.
function escaparYFormatearMensaje(texto) {
  const escapado = String(texto || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  return escapado.replace(/\n/g, '<br>');
}

export const mailService = {
  async sendPasswordReset(usuario, newPassword) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Gestión y Control del Cultivo de Banano</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Hola <strong style="color: #166534;">${usuario.nombre} ${usuario.apellido}</strong>,</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">Se han restablecido tus credenciales de acceso al sistema. A continuación tus nuevos datos de ingreso:</p>
          <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
            <table style="border-collapse: collapse; width: 100%;">
              <tr><td style="padding: 6px 12px 6px 0; color: #166534; font-weight: 600; font-size: 13px; white-space: nowrap; vertical-align: top;">Usuario</td><td style="padding: 6px 0; color: #374151; font-size: 14px; word-break: break-all;">${usuario.usuario}</td></tr>
              <tr><td style="padding: 6px 12px 6px 0; color: #166534; font-weight: 600; font-size: 13px; white-space: nowrap; vertical-align: top;">Correo</td><td style="padding: 6px 0; color: #374151; font-size: 14px; word-break: break-all;">${usuario.email}</td></tr>
              <tr><td style="padding: 6px 12px 6px 0; color: #166534; font-weight: 600; font-size: 13px; white-space: nowrap; vertical-align: top;">Contraseña</td><td style="padding: 6px 0;"><code style="background: #dcfce7; color: #166534; padding: 4px 10px; border-radius: 4px; font-size: 14px; font-weight: 600; letter-spacing: .5px;">${newPassword}</code></td></tr>
            </table>
          </div>
          <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px;">
            <p style="margin: 0; color: #b91c1c; font-size: 13px; font-weight: 600;">⚠ Por seguridad, cambia tu contraseña lo antes posible después de iniciar sesión.</p>
          </div>
          <table role="presentation" style="width: 100%;"><tr><td align="center">
            <a href="${APP_URL}/login" style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ingresar al sistema</a>
          </td></tr></table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado)');
      console.log(`To:       ${usuario.email}`);
      console.log(`Subject:  ${marca} — Credenciales restablecidas`);
      console.log(`Usuario:  ${usuario.usuario}`);
      console.log(`Password: ${newPassword}`);
      console.log(`Link:     ${APP_URL}/login`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: usuario.email,
      subject: `${marca} — Credenciales restablecidas`,
      html,
    });
  },

  // Aviso de que se cargó una nueva evaluación de Sanidad Vegetal — se
  // manda al rol revisor configurado (ver
  // laborCultural.service.js#obtenerDestinatariosRevisores), pidiéndole que
  // ingrese a revisarla. `destinatarios`/`cc` son arreglos de emails; si no
  // hay ningún revisor que coincida pero SÍ hay CC configurado, el CC pasa
  // a ser el destinatario principal (así el aviso igual llega a alguien en
  // vez de perderse en silencio). Si ninguno de los dos tiene nada, no se
  // manda nada.
  async sendAvisoCargueLabor({ destinatarios, cc, fincaNombre, semanaCodigo, fecha, visitaUuid = null }) {
    const usaCcComoPrincipal = !destinatarios?.length && !!cc?.length;
    const destinatariosFinales = destinatarios?.length ? destinatarios : cc;
    if (!destinatariosFinales?.length) return;

    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Evaluación de Labores</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Hola,</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            Se ha cargado una nueva evaluación de labores para la finca <strong style="color: #166534;">${fincaNombre}</strong>,
            semana <strong>${semanaCodigo}</strong>, fecha <strong>${fecha}</strong>.
          </p>
          <p style="margin: 0 0 24px; color: #374151; font-size: 14px; line-height: 1.5;">
            Por favor ingresa al sistema y revísala, marcando la revisión correspondiente.
          </p>
          <table role="presentation" style="width: 100%;"><tr><td align="center">
            <a href="${APP_URL}/sanidad-vegetal/labores${visitaUuid ? `?visita=${encodeURIComponent(visitaUuid)}` : ''}" style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ver evaluación</a>
          </td></tr></table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — aviso de cargue de labor');
      console.log(`To:  ${destinatariosFinales.join(', ')}`);
      console.log(`Cc:  ${usaCcComoPrincipal ? '' : (cc || []).join(', ')}`);
      console.log(`Finca/Semana/Fecha: ${fincaNombre} / ${semanaCodigo} / ${fecha}`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatariosFinales,
      cc: !usaCcComoPrincipal && cc?.length ? cc : undefined,
      subject: `${marca} — Nueva evaluación de labores: ${fincaNombre} (semana ${semanaCodigo})`,
      html,
    });
  },

  // Aviso de que una evaluación ya fue revisada — se manda a los mismos
  // destinatarios (rol revisor + CC configurados), con el PDF del
  // documento adjunto (generado en el navegador, ver
  // lib/visitaLaborExport.js#generarVisitaLaborPdfBlob — el backend no
  // genera PDFs, por eso llega ya armado desde el panel).
  async sendAvisoRevisionLabor({ destinatarios, cc, fincaNombre, semanaCodigo, fecha, revisadoPorNombre, pdfBuffer, pdfNombre }) {
    // Mismo criterio que sendAvisoCargueLabor: sin revisor que coincida
    // pero con CC configurado, el CC pasa a ser destinatario principal.
    const usaCcComoPrincipal = !destinatarios?.length && !!cc?.length;
    const destinatariosFinales = destinatarios?.length ? destinatarios : cc;
    if (!destinatariosFinales?.length) return;

    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Evaluación de Labores</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Hola,</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            La evaluación de labores de la finca <strong style="color: #166534;">${fincaNombre}</strong>,
            semana <strong>${semanaCodigo}</strong>, fecha <strong>${fecha}</strong>,
            fue revisada por <strong style="color: #166534;">${revisadoPorNombre}</strong>.
          </p>
          <p style="margin: 0 0 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Adjunto encontrarás el documento en PDF.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — aviso de revisión de labor');
      console.log(`To:  ${destinatariosFinales.join(', ')}`);
      console.log(`Cc:  ${usaCcComoPrincipal ? '' : (cc || []).join(', ')}`);
      console.log(`Revisado por: ${revisadoPorNombre}`);
      console.log(`Adjunto: ${pdfNombre} (${pdfBuffer?.length ?? 0} bytes)`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatariosFinales,
      cc: !usaCcComoPrincipal && cc?.length ? cc : undefined,
      subject: `${marca} — Evaluación de labores revisada: ${fincaNombre} (semana ${semanaCodigo})`,
      html,
      attachments: pdfBuffer ? [{ filename: pdfNombre || 'visita.pdf', content: pdfBuffer, contentType: 'application/pdf' }] : [],
    });
  },

  // Resumen semanal de fincas en alerta (YLI bajo / Índice de Infección
  // alto) — se manda automáticamente al iniciar cada semana (cron) y
  // también puede dispararse a mano desde el botón "Enviar ahora" del panel.
  // `destinatarios` ya viene resuelto a emails reales (roles/usuarios ya
  // expandidos — ver evaluacion.service.js#resolverDestinatariosAlertas).
  async sendAlertasSemana({ destinatarios, semana, alertas, alertasFrac = [] }) {
    if (!destinatarios?.length) return;

    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();

    const filas = alertas
      .map(
        (a) => `
          <tr>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #374151; font-size: 13px; font-weight: 600;">${a.fincaNombre}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #374151; font-size: 13px;">${a.promedioYli ?? '—'}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #374151; font-size: 13px;">${a.promedioIndice !== null ? `${a.promedioIndice}%` : '—'}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #b91c1c; font-size: 13px;">${a.motivos.map((m) => m.mensaje).join('<br/>')}</td>
          </tr>`,
      )
      .join('');

    const bloqueSanidad = alertas.length
      ? `
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            ${alertas.length} finca(s) superaron los umbrales de alerta (YLI por debajo de 8, Índice de
            Infección por encima de 33%, o Suma Bruta por Hoja por encima del umbral configurado) en la semana
            <strong>${semana.codigo}</strong> (${semana.fechaInicio} — ${semana.fechaFin}).
          </p>
          <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
            <thead>
              <tr style="background: #f9fafb;">
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Finca</th>
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">YLI</th>
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Índice</th>
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Motivo</th>
              </tr>
            </thead>
            <tbody>${filas}</tbody>
          </table>`
      : '';

    const filasFrac = alertasFrac
      .map(
        (a) => `
          <tr>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #374151; font-size: 13px; font-weight: 600;">${a.fincaNombre}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #374151; font-size: 13px;">FRAC ${a.fracCodigo}${a.ingredientes ? ` — ${a.ingredientes}` : ''}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #f1f5f9; color: #b91c1c; font-size: 13px;">${a.regla}: ${a.detalle}</td>
          </tr>`,
      )
      .join('');
    const bloqueFrac = alertasFrac.length
      ? `
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            ${alertasFrac.length} caso(s) donde una finca superó el <strong>límite de aplicaciones de un grupo FRAC</strong>
            en los últimos 12 meses (riesgo de resistencia).
          </p>
          <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
            <thead>
              <tr style="background: #f9fafb;">
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Finca</th>
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Grupo FRAC</th>
                <th style="padding: 8px 12px; text-align: left; color: #6b7280; font-size: 11px; text-transform: uppercase;">Regla incumplida (12 meses)</th>
              </tr>
            </thead>
            <tbody>${filasFrac}</tbody>
          </table>`
      : '';

    const subtitulo = semana ? `Alertas de Sanidad Vegetal — Semana ${semana.codigo}` : 'Alertas de Sanidad Vegetal';

    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 720px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #b45309 0%, #dc2626 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.9); margin: 4px 0 0; font-size: 13px;">${subtitulo}</p>
        </div>
        <div style="padding: 32px;">
          ${bloqueSanidad}
          ${bloqueFrac}
          <table role="presentation" style="width: 100%;"><tr><td align="center">
            <a href="${APP_URL}/sanidad-vegetal/alertas" style="background: linear-gradient(135deg, #b45309 0%, #dc2626 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ver alertas en el sistema</a>
          </td></tr></table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — alertas de sanidad vegetal');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Semana: ${semana?.codigo || '—'} — ${alertas.length} finca(s) en alerta, ${alertasFrac.length} alerta(s) FRAC`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Alertas de Sanidad Vegetal: ${[alertas.length ? `${alertas.length} finca(s)${semana ? ` — semana ${semana.codigo}` : ''}` : null, alertasFrac.length ? `${alertasFrac.length} por límite FRAC` : null].filter(Boolean).join(' · ')} (enviado ${new Date().toISOString().slice(0, 10)})`,
      html,
    });
  },

  // Alerta diaria cuando la Estación Meteorológica lleva más de 24 horas
  // sin enviar datos (ver estacionMeteorologica.service.js#enviarAlertaSinDatos).
  async sendAlertaEstacionSinDatos({ destinatarios, estacionNombre, ultimoDatoTexto, horasSinDatos, detalle }) {
    if (!destinatarios?.length) return;

    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const resumen = ultimoDatoTexto
      ? `Último dato recibido: <strong>${escaparHtml(ultimoDatoTexto)}</strong>${horasSinDatos !== null ? ` (hace ${Math.floor(horasSinDatos)} horas)` : ''}.`
      : 'No se pudo obtener ningún dato reciente de la estación.';

    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #b45309 0%, #dc2626 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.9); margin: 4px 0 0; font-size: 13px;">Alerta — Estación Meteorológica sin datos</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.6;">
            La estación meteorológica${estacionNombre ? ` <strong>${escaparHtml(estacionNombre)}</strong>` : ''} <strong>no ha enviado información en más de 24 horas</strong>.
            Por favor revisen si está conectada.
          </p>
          <p style="margin: 0 0 16px; color: #374151; font-size: 14px; line-height: 1.6;">${resumen}</p>
          ${detalle ? `<p style="margin: 0 0 16px; color: #6b7280; font-size: 12px;">Detalle técnico: ${escaparHtml(detalle)}</p>` : ''}
          <table role="presentation" style="width: 100%;"><tr><td align="center">
            <a href="${APP_URL}/estacion-meteorologica" style="background: linear-gradient(135deg, #b45309 0%, #dc2626 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ver Estación Meteorológica</a>
          </td></tr></table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente (revisión diaria a las 6:00 a.m.), por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — estación meteorológica sin datos');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Alerta: la estación meteorológica lleva más de 24 horas sin datos`,
      html,
    });
  },

  // Comunicado manual (Configuración → Comunicados) — un correo por
  // destinatario (no en copia entre ellos), personalizado con su nombre
  // cuando se conoce (llegó por rol/usuario, no por correo suelto).
  async sendComunicado({ email, nombre, cc = [] }, { asunto, mensaje, attachments = [] }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const saludo = nombre ? `Hola <strong style="color: #166534;">${nombre}</strong>,` : 'Hola,';
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Comunicado</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">${saludo}</p>
          <p style="margin: 0 0 4px; color: #166534; font-weight: 700; font-size: 15px;">${escaparYFormatearMensaje(asunto)}</p>
          <div style="color: #374151; font-size: 14px; line-height: 1.6; white-space: normal;">
            ${escaparYFormatearMensaje(mensaje)}
          </div>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — comunicado');
      console.log(`To:      ${email}`);
      console.log(`Asunto:  ${asunto}`);
      console.log(`Mensaje: ${mensaje}`);
      if (attachments.length) console.log(`Adjuntos: ${attachments.map((a) => a.filename).join(', ')}`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: email,
      ...(cc.length ? { cc } : {}),
      subject: `${marca} — ${asunto}`,
      html,
      attachments,
    });
  },

  // Aviso de aspersión (Sanidad Vegetal → Programación de Aspersiones) con
  // el PDF de aviso adjunto (mismo formato físico "AVISO DE ASPERSIÓN PARA
  // CONTROL..." que se le entrega a la finca) — el PDF se arma en el
  // navegador (jsPDF, ver app-corbana/lib/aspersionExport.js), acá solo se
  // adjunta y despacha, mismo patrón que sendAvisoRevisionLabor.
  // Con `pistaNombre` es el aviso para la pista (sus correos): el texto menciona la pista y las hectáreas a asperjar.
  async sendAvisoAspersion({ destinatarios, cc, fincaNombre, fecha, semanaCodigo, tipo, mezclaNombre, pdfBuffer, pdfNombre, pistaNombre = null, hectareas = null }) {
    if (!destinatarios?.length) return;

    const TIPO_LABEL = { SIGATOKA_NEGRA: 'Sigatoka Negra', DEFOLIADOR: 'Defoliador', FERTILIZACION: 'Fertilización' };
    // `tipo` es un array (una aspersión puede marcar varios controles a la
    // vez, ej. Sigatoka Negra + Defoliador).
    const tipoLabel = (Array.isArray(tipo) ? tipo : [tipo]).map((t) => TIPO_LABEL[t] || t).join(' + ');
    const fechaLegible = formatearFechaLarga(fecha);
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Aviso de Aspersión</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            Le informamos que en la finca <strong style="color: #166534;">${escaparHtml(fincaNombre)}</strong>
            (semana <strong>${escaparHtml(semanaCodigo)}</strong>) se realizará, el
            <strong>${fechaLegible}</strong>, el ciclo de aspersión para el control de
            <strong>${tipoLabel}</strong>${pistaNombre ? '' : ` mediante la mezcla <strong>${escaparHtml(mezclaNombre)}</strong>`}.
          </p>
          ${
            pistaNombre
              ? `<p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">Sale de la pista <strong style="color: #166534;">${escaparHtml(pistaNombre)}</strong>${
                  hectareas ? `, con <strong>${escaparHtml(String(Number(hectareas)))} hectáreas</strong> a asperjar` : ''
                }.</p>`
              : ''
          }
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Adjunto encontrará el aviso completo en formato PDF, con ${pistaNombre ? '' : 'las instrucciones y '}las condiciones
            climáticas requeridas para la aspersión.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — aviso de aspersión');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Cc:  ${(cc || []).join(', ')}`);
      console.log(`Finca: ${fincaNombre} — ${tipoLabel} — ${fechaLegible}`);
      console.log(`Adjunto: ${pdfNombre} (${pdfBuffer?.length ?? 0} bytes)`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      cc: cc?.length ? cc : undefined,
      subject: `${marca} — Aviso de aspersión${pistaNombre ? ` · Pista ${pistaNombre}` : ''}: ${fincaNombre} (${fecha})`,
      html,
      attachments: pdfBuffer ? [{ filename: pdfNombre || 'aviso-aspersion.pdf', content: pdfBuffer, contentType: 'application/pdf' }] : [],
    });
  },

  // Estimaciones de fincas. `tipo`: REESTIMACION (cambio pendiente de aprobación), TARDIA (enviada después del límite), APROBADA o RECHAZADA.
  // `filas`: [{ finca, semana, anterior, nueva }]. `solicitante`: quien estimó; `detalle`: texto extra (límite, motivo de rechazo…).
  async sendEstimacionAviso({ destinatario, cc = [], tipo, solicitante, filas, detalle = '' }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const titulos = {
      REESTIMACION: ['Estimación pendiente de aprobación', 'Se volvió a estimar una finca en la misma semana. El cambio queda pendiente hasta que lo apruebe un usuario con permiso; mientras tanto sigue vigente la estimación anterior.'],
      TARDIA: ['Estimación enviada fuera de plazo', 'La estimación se envió después del límite establecido para la semana.'],
      APROBADA: ['Estimación aprobada', 'La nueva estimación fue aprobada y ya está vigente.'],
      RECHAZADA: ['Estimación rechazada', 'La nueva estimación fue rechazada y sigue vigente la anterior.'],
    };
    const [titulo, intro] = titulos[tipo] || titulos.REESTIMACION;
    const fincasUnicas = [...new Set(filas.map((f) => f.finca).filter(Boolean))];
    const fechaHoraTexto = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });
    const celda = 'padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: left;';
    const mostrar = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-CO'));
    const cuerpo = filas
      .map((f) => `<tr><td style="${celda}"><strong>${escaparHtml(f.finca)}</strong></td><td style="${celda}">${escaparHtml(f.semana)}</td><td style="${celda}">${mostrar(f.anterior)}</td><td style="${celda}"><strong>${mostrar(f.nueva)}</strong></td></tr>`)
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Estimaciones — ${escaparHtml(titulo)}</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 12px;">${escaparHtml(intro)}</p>
          <p style="margin: 0 0 4px;">Finca${fincasUnicas.length === 1 ? '' : 's'}: <strong>${escaparHtml(fincasUnicas.join(', '))}</strong></p>
          <p style="margin: 0 0 4px;">Fecha y hora: <strong>${escaparHtml(fechaHoraTexto)}</strong> (hora de Bogotá)</p>
          <p style="margin: 0 0 12px;">${tipo === 'APROBADA' || tipo === 'RECHAZADA' ? 'Solicitó' : 'Estimó'}: <strong>${escaparHtml(solicitante)}</strong></p>
          ${detalle ? `<p style="margin: 0 0 12px;">${escaparHtml(detalle)}</p>` : ''}
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead><tr><th style="${celda}">Finca</th><th style="${celda}">Semana estimada</th><th style="${celda}">Anterior (cajas)</th><th style="${celda}">Nueva (cajas)</th></tr></thead>
            <tbody>${cuerpo}</tbody>
          </table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — estimación ${tipo}: ${destinatario} ${filas.map((f) => `${f.finca} ${f.semana}`).join(' | ')}`);
      return;
    }
    await transporter.sendMail({ from, to: destinatario, cc: cc.length ? cc : undefined, subject: `${marca} — ${titulo}: ${fincasUnicas.join(', ')} (${fechaHoraTexto})`, html });
  },

  // Venció el límite de envío de estimaciones de la semana: lista las fincas que aún no enviaron.
  async sendEstimacionLimiteVencido({ destinatarios, semana, limite, faltan, total }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const fechaHoraTexto = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });
    const lista = faltan.map((f) => `<li style="margin-bottom: 4px;">${escaparHtml(f)}</li>`).join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Estimaciones — Venció el límite de envío</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 12px;">Ya pasó la hora límite para enviar las estimaciones de la semana <strong>${escaparHtml(semana)}</strong> (${escaparHtml(limite)}, hora de Bogotá).</p>
          <p style="margin: 0 0 12px;">Fecha y hora de este aviso: <strong>${escaparHtml(fechaHoraTexto)}</strong></p>
          ${
            faltan.length
              ? `<p style="margin: 0 0 8px;">Fincas que todavía no han enviado su estimación (${faltan.length} de ${total}):</p><ul style="margin: 0; padding-left: 20px;">${lista}</ul>`
              : `<p style="margin: 0;">Las ${total} fincas ya enviaron su estimación.</p>`
          }
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`MAIL SERVICE (no configurado) — venció el límite de estimaciones ${semana}: ${destinatarios.join(', ')} faltan ${faltan.length}`);
      return;
    }
    const [para, ...copias] = destinatarios;
    await transporter.sendMail({ from, to: para, cc: copias.length ? copias : undefined, subject: `${marca} — Venció el límite de estimaciones ${semana} (${fechaHoraTexto})`, html });
  },

  // Domingo en la noche: fincas que no cumplieron los objetivos de evaluación de la semana. `fincas`: [{ finca, faltantes: [{ tipo, ambito, meta, realizadas, faltan }] }].
  // Aviso de mantenimiento por kilometraje / horas: `avisos` = [{ plan, estadoLectura, lecturaActual, proximaLectura, faltan, unidad }].
  async sendMantenimientoLectura({ destinatarios, equipo, avisos }) {
    if (!destinatarios?.length || !avisos?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const vencido = avisos.some((a) => a.estadoLectura === 'VENCIDO');
    const filas = avisos
      .map((a) => {
        const texto = a.estadoLectura === 'VENCIDO' ? `Vencido hace ${Math.abs(a.faltan)} ${a.unidad}` : `Faltan ${a.faltan} ${a.unidad}`;
        return `<tr><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;">${escaparHtml(a.plan)}</td><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;">${a.lecturaActual} ${a.unidad}</td><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;">${a.proximaLectura} ${a.unidad}</td><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;"><strong style="color:${a.estadoLectura === 'VENCIDO' ? '#dc2626' : '#b45309'}">${escaparHtml(texto)}</strong></td></tr>`;
      })
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: linear-gradient(135deg, ${vencido ? '#b91c1c' : '#b45309'} 0%, ${vencido ? '#dc2626' : '#d97706'} 100%); padding: 24px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 21px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.9); margin: 4px 0 0; font-size: 13px;">Mantenimiento ${vencido ? 'vencido' : 'próximo'} — ${escaparHtml(equipo.codigo)} · ${escaparHtml(equipo.nombre)}</p>
        </div>
        <div style="padding: 28px 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 12px;">Según las lecturas registradas, este equipo ${vencido ? 'ya debe pasar por mantenimiento' : 'está por cumplir su mantenimiento'}:</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead><tr><th style="padding:6px 8px;border-bottom:2px solid #e5e7eb;text-align:left;">Plan</th><th style="padding:6px 8px;border-bottom:2px solid #e5e7eb;text-align:left;">Lectura actual</th><th style="padding:6px 8px;border-bottom:2px solid #e5e7eb;text-align:left;">Toca a los</th><th style="padding:6px 8px;border-bottom:2px solid #e5e7eb;text-align:left;">Estado</th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
          <p style="margin: 14px 0 0; color: #6b7280; font-size: 12px;">Se creó una programación de mantenimiento para este equipo en Inventarios → Programaciones.</p>
        </div>
        <div style="background: #f9fafb; padding: 14px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`MAIL SERVICE (no configurado) — mantenimiento ${vencido ? 'vencido' : 'próximo'} ${equipo.codigo}: ${destinatarios.join(', ')}`);
      return;
    }
    const [para, ...copias] = destinatarios;
    await transporter.sendMail({ from, to: para, cc: copias.length ? copias : undefined, subject: `${marca} — Mantenimiento ${vencido ? 'vencido' : 'próximo'}: ${equipo.codigo} ${equipo.nombre}`, html });
  },

  // Aviso de un mantenimiento programado próximo o vencido (por fecha). `estado`: PROXIMO | VENCIDO; `dias`: días que faltan (negativo si ya pasó).
  async sendMantenimientoProgramado({ destinatarios, equipo, plan, fecha, estado, dias }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const vencido = estado === 'VENCIDO';
    const texto = vencido ? `Vencido hace ${Math.abs(dias)} día(s)` : dias === 0 ? 'Es hoy' : `Faltan ${dias} día(s)`;
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: ${vencido ? '#b91c1c' : '#b45309'}; padding: 24px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 21px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.9); margin: 4px 0 0; font-size: 13px;">Mantenimiento ${vencido ? 'vencido' : 'próximo'} — ${escaparHtml(equipo.codigo)} · ${escaparHtml(equipo.nombre)}</p>
        </div>
        <div style="padding: 28px 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 8px;"><strong>${escaparHtml(plan)}</strong></p>
          <p style="margin: 0 0 8px;">Fecha programada: <strong>${escaparHtml(fecha)}</strong></p>
          <p style="margin: 0;"><strong style="color:${vencido ? '#dc2626' : '#b45309'}">${escaparHtml(texto)}</strong></p>
          <p style="margin: 14px 0 0; color: #6b7280; font-size: 12px;">Puedes ejecutarlo desde Inventarios → Órdenes de mantenimiento.</p>
        </div>
        <div style="background: #f9fafb; padding: 14px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`MAIL SERVICE (no configurado) — mantenimiento programado ${estado} ${equipo.codigo}: ${destinatarios.join(', ')}`);
      return;
    }
    const [para, ...copias] = destinatarios;
    await transporter.sendMail({ from, to: para, cc: copias.length ? copias : undefined, subject: `${marca} — Mantenimiento ${vencido ? 'vencido' : 'próximo'}: ${equipo.codigo} ${equipo.nombre}`, html });
  },

  async sendObjetivosIncumplidos({ destinatarios, semana, fincas, cumplieron, total }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const fechaHoraTexto = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });
    const celda = 'padding: 6px 8px; border-bottom: 1px solid #e5e7eb; text-align: left;';
    const bloques = fincas
      .map(
        (f) => `
          <p style="margin: 16px 0 6px; font-weight: 700;">${escaparHtml(f.finca)}</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead><tr><th style="${celda}">Evaluación</th><th style="${celda}">Ámbito</th><th style="${celda}">Meta</th><th style="${celda}">Hechas</th><th style="${celda}">Faltan</th></tr></thead>
            <tbody>${f.faltantes
              .map((x) => `<tr><td style="${celda}">${escaparHtml(x.tipo)}</td><td style="${celda}">${escaparHtml(x.ambito)}</td><td style="${celda}">${x.meta}</td><td style="${celda}">${x.realizadas}</td><td style="${celda}"><strong>${x.faltan}</strong></td></tr>`)
              .join('')}</tbody>
          </table>`,
      )
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Objetivos de evaluación de la semana ${escaparHtml(semana)}</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 8px;">Fecha y hora: <strong>${escaparHtml(fechaHoraTexto)}</strong> (hora de Bogotá)</p>
          ${
            fincas.length
              ? `<p style="margin: 0 0 4px;"><strong>${fincas.length}</strong> de ${total} fincas con objetivos <strong>no cumplieron</strong> las metas de evaluaciones de la semana (${cumplieron} sí cumplieron).</p>${bloques}`
              : `<p style="margin: 0;">Las ${total} fincas con objetivos cumplieron las metas de evaluaciones de la semana.</p>`
          }
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`MAIL SERVICE (no configurado) — objetivos ${semana}: ${destinatarios.join(', ')} incumplieron ${fincas.length}/${total}`);
      return;
    }
    const [para, ...copias] = destinatarios;
    await transporter.sendMail({ from, to: para, cc: copias.length ? copias : undefined, subject: `${marca} — Objetivos de evaluación sin cumplir, semana ${semana}: ${fincas.length} finca(s)`, html });
  },

  // Aviso al colaborador: su jornada del día quedó incompleta. `tramos`: [{ lugar, detalle }].
  async sendJornadaIncompleta({ destinatario, cc = [], nombre, fecha, tramos }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const fechaLegible = formatearFechaLarga(fecha);
    const filas = tramos
      .map((t) => `<li style="margin-bottom: 6px;"><strong>${escaparHtml(t.lugar)}</strong>: ${escaparHtml(t.detalle)}</li>`)
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Asistencia — Jornada incompleta</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 12px;">La jornada de <strong>${escaparHtml(nombre)}</strong> del <strong>${fechaLegible}</strong> quedó incompleta:</p>
          <ul style="margin: 0 0 16px; padding-left: 20px;">${filas}</ul>
          <p style="margin: 0;">Si es un error, puedes corregirla desde Asistencia y jornadas.</p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — jornada incompleta: ${destinatario} ${fecha} ${tramos.map((t) => t.detalle).join(' | ')}`);
      return;
    }

    await transporter.sendMail({ from, to: destinatario, cc: cc.length ? cc : undefined, subject: `${marca} — Jornada incompleta de ${nombre}: ${fechaLegible}`, html });
  },

  // Aviso de ausencia: el colaborador debía trabajar ese día, no marcó y no tiene novedad registrada.
  async sendAusenciaAsistencia({ destinatario, cc = [], nombre, fecha, sitio }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const fechaLegible = formatearFechaLarga(fecha);
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Asistencia — Ausencia</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 12px;"><strong>${escaparHtml(nombre)}</strong>${sitio ? ` (${escaparHtml(sitio)})` : ''} no registró asistencia el <strong>${fechaLegible}</strong>, que era día laboral, y no tiene novedad registrada.</p>
          <p style="margin: 0;">Si faltó por una novedad (incapacidad, permiso, vacaciones...), regístrala en Asistencia → Novedades.</p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — ausencia: ${destinatario} ${fecha} ${nombre}`);
      return;
    }

    await transporter.sendMail({ from, to: destinatario, cc: cc.length ? cc : undefined, subject: `${marca} — Ausencia de ${nombre}: ${fechaLegible}`, html });
  },

  // Resumen al superior: colaboradores con jornada incompleta. `filas`: [{ colaborador, lugar, detalle }].
  // Informe semanal o mensual de asistencia (resumen, ausentismo sin justificar, jornadas incompletas y por sitio).
  async sendInformeAsistencia({ destinatario, nombre, periodo, anteriorEtiqueta, resumen, anterior, sitios, alertas, incompletas }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const n = (v, d = 1) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-CO', { maximumFractionDigits: d }));
    // Fechas AAAA-MM-DD → texto legible agrupando días seguidos: «lun 21 a jue 24 dic, sáb 26 dic».
    const DIAS_TXT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
    const MESES_TXT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const fc = (fechas) => {
      const d = (f) => new Date(`${f}T12:00:00Z`);
      const txt = (f, mes) => `${DIAS_TXT[d(f).getUTCDay()]} ${Number(f.slice(8, 10))}${mes ? ` ${MESES_TXT[Number(f.slice(5, 7)) - 1]}` : ""}`;
      const grupos = [];
      for (const f of [...fechas].sort()) {
        const g = grupos[grupos.length - 1];
        if (g && (d(f) - d(g.hasta)) / 86400000 === 1) g.hasta = f;
        else grupos.push({ desde: f, hasta: f });
      }
      return grupos.map((g) => (g.desde === g.hasta ? txt(g.desde, true) : `${txt(g.desde, g.desde.slice(5, 7) !== g.hasta.slice(5, 7))} a ${txt(g.hasta, true)}`)).join(", ");
    };
    const celda = 'padding: 6px 8px; border-bottom: 1px solid #e5e7eb; text-align: left; vertical-align: top;';
    const cab = 'padding: 6px 8px; border-bottom: 2px solid #d1d5db; text-align: left; background: #f3f4f6; font-size: 12px;';
    const delta = (a, b, inverso, suf = '') => {
      if (a === null || a === undefined || b === null || b === undefined) return '';
      const d = Math.round((a - b) * 10) / 10;
      if (!d) return '<div style="font-size: 11px; color: #6b7280;">igual que antes</div>';
      const bueno = inverso ? d < 0 : d > 0;
      return `<div style="font-size: 11px; color: ${bueno ? '#15803d' : '#b91c1c'};">${d > 0 ? '+' : ''}${n(d)}${suf} vs. ${escaparHtml(anteriorEtiqueta || 'anterior')}</div>`;
    };
    const tarjeta = (titulo, valor, extra = '', color = '#111827') =>
      `<td style="width: 33%; padding: 6px;"><div style="border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px;"><div style="font-size: 12px; color: #6b7280;">${titulo}</div><div style="font-size: 20px; font-weight: 700; color: ${color};">${valor}</div>${extra}</div></td>`;
    const a = anterior || {};
    const tarjetas = `
      <table style="width: 100%; border-collapse: collapse;"><tr>
        ${tarjeta('% de asistencia', `${n(resumen.pctAsistencia)} %`, delta(resumen.pctAsistencia, a.pctAsistencia, false, ' pts'), '#166534')}
        ${tarjeta('% ausentismo sin justificar', `${n(resumen.pctAusentismo)} %`, delta(resumen.pctAusentismo, a.pctAusentismo, true, ' pts'), resumen.pctAusentismo > 5 ? '#b91c1c' : '#111827')}
        ${tarjeta('Horas laboradas', n(resumen.horas, 0), delta(resumen.horas, a.horas, false, ' h'))}
      </tr><tr>
        ${tarjeta('Días sin justificar', resumen.injustificados, delta(resumen.injustificados, a.injustificados, true))}
        ${tarjeta('Jornadas incompletas', resumen.incompletas, delta(resumen.incompletas, a.incompletas, true), resumen.incompletas ? '#b45309' : '#111827')}
        ${tarjeta('Horas extra estimadas', n(resumen.horasExtra, 0), '<div style="font-size: 11px; color: #6b7280;">más de 8 h en el día</div>')}
      </tr></table>`;
    const MAX = 40;
    const filasAlertas = alertas
      .slice(0, MAX)
      .map((i) => `<tr><td style="${celda}"><strong>${escaparHtml(i.colaborador.nombre)}</strong><br><span style="color:#6b7280;font-size:11px;">${escaparHtml(i.sitio || '')}</span></td><td style="${celda} text-align:center;">${i.injustificados}</td><td style="${celda} text-align:center;">${i.rachaMaxima}</td><td style="${celda} font-size:11px;">${fc(i.fechasInjustificadas)}</td></tr>`)
      .join('');
    const filasInc = incompletas
      .slice(0, MAX)
      .map((i) => `<tr><td style="${celda}"><strong>${escaparHtml(i.colaborador.nombre)}</strong><br><span style="color:#6b7280;font-size:11px;">${escaparHtml(i.sitio || '')}</span></td><td style="${celda} text-align:center;">${i.incompletas}</td><td style="${celda} font-size:11px;">${fc(i.fechasIncompletas)}</td></tr>`)
      .join('');
    const filasSitio = sitios
      .map((x) => `<tr><td style="${celda}">${escaparHtml(x.sitio)}</td><td style="${celda} text-align:center;">${x.colaboradores}</td><td style="${celda} text-align:center;">${n(x.horas, 0)}</td><td style="${celda} text-align:center;">${n(x.pctAsistencia)} %</td><td style="${celda} text-align:center;">${x.injustificados}</td><td style="${celda} text-align:center;">${x.incompletas}</td></tr>`)
      .join('');
    const mas = (lista) => (lista.length > MAX ? `<p style="font-size:12px;color:#6b7280;">… y ${lista.length - MAX} más. Míralos completos en el sistema.</p>` : '');
    const titulo = periodo.tipo === 'mes' ? `Informe mensual de asistencia — ${periodo.etiqueta}` : `Informe semanal de asistencia — semana ${periodo.etiqueta}`;
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 720px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 24px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.9); margin: 4px 0 0; font-size: 14px;">${escaparHtml(titulo)}</p>
        </div>
        <div style="padding: 24px 28px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 8px;">Hola, ${escaparHtml(nombre)}:</p>
          <p style="margin: 0 0 12px;">Este es el informe de asistencia del <strong>${formatearFechaLarga(periodo.desde)}</strong> al <strong>${formatearFechaLarga(periodo.hasta)}</strong> de los colaboradores de tus fincas y oficinas (${resumen.colaboradores} colaboradores; ${resumen.asistieron} asistieron).</p>
          ${tarjetas}
          <h3 style="font-size: 15px; margin: 20px 0 6px; color: #b91c1c;">Ausentismo sin justificar (${alertas.length})</h3>
          <p style="margin: 0 0 6px; font-size: 12px; color: #6b7280;">Colaboradores con 2 o más días seguidos o 3 o más días que debían trabajar, sin marcar y sin novedad registrada.</p>
          ${alertas.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr><th style="${cab}">Colaborador</th><th style="${cab} text-align:center;">Días</th><th style="${cab} text-align:center;">Seguidos</th><th style="${cab}">Fechas</th></tr></thead><tbody>${filasAlertas}</tbody></table>${mas(alertas)}` : '<p style="font-size:13px;color:#15803d;">Ninguno. 👍</p>'}
          <h3 style="font-size: 15px; margin: 20px 0 6px; color: #b45309;">Jornadas incompletas (${resumen.incompletas})</h3>
          ${incompletas.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr><th style="${cab}">Colaborador</th><th style="${cab} text-align:center;">Incompletas</th><th style="${cab}">Fechas</th></tr></thead><tbody>${filasInc}</tbody></table>${mas(incompletas)}` : '<p style="font-size:13px;color:#15803d;">Ninguna.</p>'}
          <h3 style="font-size: 15px; margin: 20px 0 6px;">Por finca u oficina</h3>
          <table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr><th style="${cab}">Sitio</th><th style="${cab} text-align:center;">Colab.</th><th style="${cab} text-align:center;">Horas</th><th style="${cab} text-align:center;">Asistencia</th><th style="${cab} text-align:center;">Sin justificar</th><th style="${cab} text-align:center;">Incompletas</th></tr></thead><tbody>${filasSitio}</tbody></table>
          <p style="margin: 20px 0 0; text-align: center;"><a href="${APP_URL}/asistencia" style="background:#166534;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:13px;">Ver el informe completo</a></p>
          <p style="margin: 12px 0 0; font-size: 11px; color: #6b7280;">Una ausencia sin justificar es un día que el colaborador debía trabajar (según sus días laborales, sin festivos) en que no marcó y no tiene novedad (vacaciones, incapacidad, permiso…). Si alguien no usa la asistencia con rostro, márcalo como «No marca asistencia» en Asistencia → Informes → Días laborales.</p>
        </div>
        <div style="background: #f9fafb; padding: 14px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    const asunto = `${marca} — ${titulo}`;
    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — ${asunto} → ${destinatario}: ${resumen.colaboradores} colab., ${alertas.length} alertas, ${incompletas.length} con incompletas`);
      return;
    }
    await transporter.sendMail({ from, to: destinatario, subject: asunto, html });
  },

  async sendResumenJornadasIncompletas({ destinatario, nombre, fecha, filas }) {
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const celda = 'padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: left;';
    const cuerpo = filas
      .map((f) => `<tr><td style="${celda}"><strong>${escaparHtml(f.colaborador)}</strong></td><td style="${celda}">${escaparHtml(f.lugar)}</td><td style="${celda}">${escaparHtml(f.detalle)}</td></tr>`)
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Asistencia — Jornadas incompletas</p>
        </div>
        <div style="padding: 32px; color: #374151; font-size: 14px; line-height: 1.5;">
          <p style="margin: 0 0 16px; font-size: 15px;">Hola, ${escaparHtml(nombre)}:</p>
          <p style="margin: 0 0 12px;">Estos colaboradores dejaron incompleta su jornada del <strong>${formatearFechaLarga(fecha)}</strong>:</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead><tr><th style="${celda}">Colaborador</th><th style="${celda}">Lugar predeterminado</th><th style="${celda}">Qué falta</th></tr></thead>
            <tbody>${cuerpo}</tbody>
          </table>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — resumen jornadas: ${destinatario} ${fecha} ${filas.length} filas: ${filas.map((f) => f.colaborador).join(', ')}`);
      return;
    }

    await transporter.sendMail({ from, to: destinatario, subject: `${marca} — Jornadas incompletas del ${fecha} (${filas.length})`, html });
  },

  // Comprobante de aplicación de aspersión (ya emitido): PDF (con el mapa del recorrido en la segunda hoja si hay KML) y, si hay,
  // el KMZ del recorrido.
  // PDF de una legalización de caja menor (con sus soportes) para reembolso.
  // Aviso de PQRS (nueva, respuesta o cambio de estado) con enlace que abre la PQRS en el sistema.
  async sendAvisoPqr({ destinatarios, titulo, intro, numero, tipo, asunto, mensaje, estado, pqrUuid }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const enlace = `${APP_URL}/pqr?abrir=${encodeURIComponent(pqrUuid)}`;
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">PQRS — Peticiones, quejas, reclamos y sugerencias</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">${escaparHtml(intro)}</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #374151; margin-bottom: 20px;">
            <tr><td style="padding: 6px 0; color: #6b7280;">PQRS</td><td style="padding: 6px 0; text-align: right;"><strong>N.° ${escaparHtml(String(numero))} · ${escaparHtml(tipo)}</strong></td></tr>
            <tr><td style="padding: 6px 0; color: #6b7280; border-top: 1px solid #e5e7eb;">Asunto</td><td style="padding: 6px 0; text-align: right; border-top: 1px solid #e5e7eb;">${escaparHtml(asunto)}</td></tr>
            <tr><td style="padding: 6px 0; color: #6b7280; border-top: 1px solid #e5e7eb;">Estado</td><td style="padding: 6px 0; text-align: right; border-top: 1px solid #e5e7eb; color: #166534;"><strong>${escaparHtml(estado)}</strong></td></tr>
          </table>
          ${mensaje ? `<div style="background: #f0fdf4; border-left: 3px solid #166534; padding: 12px 16px; margin-bottom: 24px; color: #374151; font-size: 14px; line-height: 1.5; white-space: pre-wrap;">${escaparHtml(mensaje)}</div>` : ''}
          <div style="text-align: center;">
            <a href="${enlace}" style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ver la PQRS</a>
          </div>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo; responde desde el sistema.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — ${titulo} → ${destinatarios.join(', ')}`);
      return;
    }
    await transporter.sendMail({ from, to: destinatarios, subject: `${marca} — ${titulo}: ${asunto}`, html });
  },

  // Aviso de un incidente (nuevo, asignación o cierre) con enlace que lo abre. No lleva datos de lesionados.
  async sendAvisoIncidente({ destinatarios, titulo, intro, numero, tipo, gravedad, asunto, fecha, estado, incidenteUuid }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const enlace = `${APP_URL}/incidentes?abrir=${encodeURIComponent(incidenteUuid)}`;
    const filas = [['Incidente', `N.° ${numero} · ${tipo}`], ['Asunto', asunto], ['Fecha', fecha], ['Gravedad', gravedad], ['Estado', estado]]
      .map(([k, val]) => `<tr><td style="padding: 6px 0; color: #6b7280; border-top: 1px solid #e5e7eb;">${k}</td><td style="padding: 6px 0; text-align: right; border-top: 1px solid #e5e7eb;"><strong>${escaparHtml(String(val))}</strong></td></tr>`)
      .join('');
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Incidentes y accidentes</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">${escaparHtml(intro)}</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #374151; margin-bottom: 24px;">${filas}</table>
          <div style="text-align: center;">
            <a href="${enlace}" style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); color: #fff; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600; display: inline-block;">Ver el incidente</a>
          </div>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    if (!isConfigured || !transporter) {
      console.log(`📧  MAIL SERVICE (no configurado) — ${titulo} → ${destinatarios.join(', ')}`);
      return;
    }
    await transporter.sendMail({ from, to: destinatarios, subject: `${marca} — ${titulo}: ${asunto}`, html });
  },

  async sendLegalizacionCajaMenor({ destinatarios, cc, cajaNombre, numero, fecha, total, cantidadGastos, responsable, enviadoPor, pdfBuffer, pdfNombre }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const valor = `$ ${Number(total || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Caja menor — Legalización para reembolso</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            Le compartimos la legalización <strong style="color: #166534;">N.° ${escaparHtml(String(numero))}</strong> de la caja menor
            <strong style="color: #166534;">${escaparHtml(cajaNombre)}</strong>${fecha ? `, del <strong>${formatearFechaLarga(String(fecha).slice(0, 10))}</strong>` : ''}.
          </p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #374151; margin-bottom: 20px;">
            <tr><td style="padding: 6px 0; color: #6b7280;">Responsable de la caja</td><td style="padding: 6px 0; text-align: right;"><strong>${escaparHtml(responsable || '—')}</strong></td></tr>
            <tr><td style="padding: 6px 0; color: #6b7280; border-top: 1px solid #e5e7eb;">Gastos incluidos</td><td style="padding: 6px 0; text-align: right; border-top: 1px solid #e5e7eb;">${escaparHtml(String(cantidadGastos))}</td></tr>
            <tr><td style="padding: 6px 0; color: #6b7280; border-top: 1px solid #e5e7eb;">Total a reembolsar</td><td style="padding: 6px 0; text-align: right; border-top: 1px solid #e5e7eb; color: #166534; font-size: 16px;"><strong>${escaparHtml(valor)}</strong></td></tr>
          </table>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">Adjunto encontrará el PDF de la legalización con los soportes de cada factura.${enviadoPor ? ` Enviado por ${escaparHtml(enviadoPor)}.` : ''}</p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    const attachments = [{ filename: pdfNombre || `Legalizacion-${numero}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }];
    if (!isConfigured || !transporter) {
      console.log('📧  MAIL SERVICE (no configurado) — legalización de caja menor');
      console.log(`To:  ${destinatarios.join(', ')}  CC: ${(cc || []).join(', ')}`);
      console.log(`Adjunto: ${attachments[0].filename} (${pdfBuffer?.length ?? 0} bytes)`);
      return;
    }
    await transporter.sendMail({
      from,
      to: destinatarios,
      cc: cc?.length ? cc : undefined,
      subject: `${marca} — Legalización de caja menor N.° ${numero}: ${cajaNombre}`,
      html,
      attachments,
    });
  },

  async sendComprobanteAspersion({ destinatarios, cc, numero, fincaNombre, fechaEjecucion, mezclaNombre, hectareas, pdfBuffer, pdfNombre, kmzBuffer = null, kmzNombre = null }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Comprobante de aplicación</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
            Le compartimos el comprobante <strong style="color: #166534;">${escaparHtml(numero)}</strong> de la aspersión realizada en la finca
            <strong style="color: #166534;">${escaparHtml(fincaNombre)}</strong>${fechaEjecucion ? `, con fecha de aplicación <strong>${formatearFechaLarga(fechaEjecucion)}</strong>` : ''},
            con la mezcla <strong>${escaparHtml(mezclaNombre)}</strong>${hectareas ? ` en <strong>${escaparHtml(String(Number(hectareas)))} hectáreas</strong>` : ''}.
          </p>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Adjunto encontrará el comprobante en PDF${kmzBuffer ? ' (con el mapa del recorrido en la segunda hoja) y el archivo KMZ del recorrido, que se abre en Google Earth' : ''}.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;
    const attachments = [
      { filename: pdfNombre || `${numero}.pdf`, content: pdfBuffer, contentType: 'application/pdf' },
      ...(kmzBuffer ? [{ filename: kmzNombre || `${numero}.kmz`, content: kmzBuffer, contentType: 'application/vnd.google-earth.kmz' }] : []),
    ];
    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — comprobante de aspersión');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Adjuntos: ${attachments.map((a) => `${a.filename} (${a.content?.length ?? 0} bytes)`).join(', ')}`);
      console.log('═══════════════════════════════════════════════');
      return;
    }
    await transporter.sendMail({
      from,
      to: destinatarios,
      cc: cc?.length ? cc : undefined,
      subject: `${marca} — Comprobante de aspersión ${numero}: ${fincaNombre}`,
      html,
      attachments,
    });
  },

  // Notifica que una aspersión ya programada/avisada fue cancelada — sin
  // PDF adjunto (no hay un aviso nuevo que enviar, solo dar de baja el
  // anterior). Destinatarios: los mismos que Configuración → Programación
  // de Aspersiones tenga configurados para esta finca (ver
  // aspersionProgramacion.service.js#resolverDestinatariosConfigurados).
  // Anuncia que una aspersión cambió de fecha.
  async sendReprogramacionAspersion({ destinatarios, fincaNombre, fechaAnterior, fecha, semanaCodigo, tipo, mezclaNombre, numero, motivo = null, adjuntos = [] }) {
    if (!destinatarios?.length) return;

    const TIPO_LABEL = { SIGATOKA_NEGRA: 'Sigatoka Negra', DEFOLIADOR: 'Defoliador', FERTILIZACION: 'Fertilización' };
    const tipoLabel = (Array.isArray(tipo) ? tipo : [tipo]).map((t) => TIPO_LABEL[t] || t).join(' + ');
    const anteriorLegible = formatearFechaLarga(fechaAnterior);
    const fechaLegible = formatearFechaLarga(fecha);
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #b45309 0%, #d97706 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Reprogramación de Aspersión</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Le informamos que la aspersión <strong>${escaparHtml(numero)}</strong> de la finca
            <strong style="color: #b45309;">${escaparHtml(fincaNombre)}</strong>, para el control de
            <strong>${tipoLabel}</strong> con la mezcla <strong>${escaparHtml(mezclaNombre)}</strong>,
            prevista para el <strong>${anteriorLegible}</strong>, <strong>fue reprogramada para el ${fechaLegible}</strong>
            (semana <strong>${escaparHtml(semanaCodigo)}</strong>).
          </p>
          ${motivo ? `<p style="margin: 16px 0 0; color: #374151; font-size: 14px; line-height: 1.5;"><strong>Motivo:</strong> ${escaparHtml(motivo)}</p>` : ''}
          <p style="margin: 16px 0 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Agradecemos tener en cuenta esta novedad para la planificación de las labores en la finca.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('📧  MAIL SERVICE (no configurado) — reprogramación de aspersión');
      console.log(`To:  ${destinatarios.join(', ')} · ${fincaNombre} · ${anteriorLegible} -> ${fechaLegible}`);
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Reprogramación de aspersión: ${fincaNombre} (${fechaLegible})`,
      html,
      attachments: adjuntos,
    });
  },

  async sendCancelacionAspersion({ destinatarios, fincaNombre, fecha, semanaCodigo, tipo, mezclaNombre }) {
    if (!destinatarios?.length) return;

    const TIPO_LABEL = { SIGATOKA_NEGRA: 'Sigatoka Negra', DEFOLIADOR: 'Defoliador', FERTILIZACION: 'Fertilización' };
    const tipoLabel = (Array.isArray(tipo) ? tipo : [tipo]).map((t) => TIPO_LABEL[t] || t).join(' + ');
    const fechaLegible = formatearFechaLarga(fecha);
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #b91c1c 0%, #dc2626 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Cancelación de Aspersión</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Le informamos que el ciclo de aspersión programado en la finca
            <strong style="color: #b91c1c;">${escaparHtml(fincaNombre)}</strong> (semana
            <strong>${escaparHtml(semanaCodigo)}</strong>), previsto para el
            <strong>${fechaLegible}</strong> con el fin de realizar el control de
            <strong>${tipoLabel}</strong> mediante la mezcla <strong>${escaparHtml(mezclaNombre)}</strong>,
            <strong>ha sido cancelado</strong>.
          </p>
          <p style="margin: 16px 0 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Agradecemos tener en cuenta esta novedad para la planificación de las labores en la finca.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — cancelación de aspersión');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Finca: ${fincaNombre} — ${tipoLabel} — ${fechaLegible}`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Cancelación de aspersión: ${fincaNombre} (${fechaLegible})`,
      html,
    });
  },

  // Resumen semanal de Programación de Aspersiones — el mismo Excel
  // descargable del Calendario (todas las fincas con aspersiones programadas
  // esa semana), adjunto y enviado a los destinatarios configurados en
  // Configuración → Programación de Aspersiones → Resumen semanal. Se
  // dispara desde el botón "Enviar semana" del Calendario (ver
  // aspersionProgramacion.service.js#enviarResumenSemanal).
  async sendResumenSemanalAspersiones({ destinatarios, semanaCodigo, excelBuffer, excelNombre }) {
    if (!destinatarios?.length) return;

    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #166534 0%, #22a35e 100%); padding: 28px 32px; text-align: center;">
          <h1 style="color: #fff; margin: 0; font-size: 22px; font-weight: 700;">${marcaHtml}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">Sanidad Vegetal — Resumen Semanal de Aspersiones</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.5;">Estimado(a),</p>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.5;">
            Adjunto encontrará el resumen completo, en formato Excel, de la Programación de Aspersiones
            correspondiente a la semana <strong>${escaparHtml(semanaCodigo)}</strong>.
          </p>
        </div>
        <div style="background: #f9fafb; padding: 16px 32px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó automáticamente, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — resumen semanal de aspersiones');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Semana: ${semanaCodigo}`);
      console.log(`Adjunto: ${excelNombre} (${excelBuffer?.length ?? 0} bytes)`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Resumen semanal de aspersiones (${semanaCodigo})`,
      html,
      attachments: excelBuffer
        ? [
            {
              filename: excelNombre || 'Resumen-Aspersiones.xlsx',
              content: excelBuffer,
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            },
          ]
        : [],
    });
  },

  // Informe semanal de producción de una finca (Reportes → Resumen semanal): el cuerpo trae la misma presentación de la página
  // (`contenidoHtml`, ver informeSemanalHtml.js) y el PDF del informe adjunto. Se envía solo cuando alguien pulsa «Enviar».
  async sendInformeSemanal({ destinatarios, fincaNombre, semanaCodigo, contenidoHtml, pdfBuffer, pdfNombre, enviadoPor }) {
    if (!destinatarios?.length) return;
    const { nombre: marca, nombreHtml: marcaHtml, from } = await obtenerMarca();
    const html = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 980px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,.08);">
        <div style="background: linear-gradient(135deg, #14532d 0%, #16a34a 100%); padding: 22px 28px;">
          <h1 style="color: #fff; margin: 0; font-size: 20px; font-weight: 700;">${marcaHtml} · Informe semanal ${escaparHtml(semanaCodigo)}</h1>
          <p style="color: rgba(255,255,255,.85); margin: 4px 0 0; font-size: 13px;">${escaparHtml(fincaNombre)} — producción, cortes, cinta barrida y saldos</p>
        </div>
        <div style="padding: 22px 28px;">
          ${contenidoHtml}
          <p style="margin:20px 0 0;color:#6b7280;font-size:12px;">El informe completo va adjunto en PDF.${enviadoPor ? ` Enviado por ${escaparHtml(enviadoPor)}.` : ''}</p>
        </div>
        <div style="background: #f9fafb; padding: 14px 28px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0; color: #9ca3af; font-size: 11px;">Este mensaje se generó desde el sistema, por favor no respondas a este correo.</p>
        </div>
      </div>
    `;

    if (!isConfigured || !transporter) {
      console.log('═══════════════════════════════════════════════');
      console.log('📧  MAIL SERVICE (no configurado) — informe semanal');
      console.log(`To:  ${destinatarios.join(', ')}`);
      console.log(`Finca: ${fincaNombre} · Semana: ${semanaCodigo}`);
      console.log(`Adjunto: ${pdfNombre} (${pdfBuffer?.length ?? 0} bytes)`);
      console.log('═══════════════════════════════════════════════');
      return;
    }

    await transporter.sendMail({
      from,
      to: destinatarios,
      subject: `${marca} — Informe semanal ${semanaCodigo} · ${fincaNombre}`,
      html,
      attachments: pdfBuffer ? [{ filename: pdfNombre || `Informe-${semanaCodigo}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }] : [],
    });
  },
};

export default mailService;

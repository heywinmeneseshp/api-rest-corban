// Indicadores de productividad del área de Sanidad Vegetal (Indicadores → Productividad). Todos usan el periodo del filtro: las semanas
// del año hasta la semana elegida (o hasta hoy). Filtros: finca (todo) y evaluador (solo la sección de evaluaciones).
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { UnidadMedida } from '../../database/associations.js';
import { getFincaIdsPermitidas } from '../../utils/fincaScope.js';
import { resolverFactorConversion } from '../../utils/unidadConversion.js';
import { semanasDelPeriodo, filtrosIndicadores } from './evaluacion.service.js';
import { objetivoEvaluacionService } from './objetivoEvaluacion.service.js';

const r1 = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? null : Math.round(Number(n) * 10) / 10);
const r2 = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? null : Math.round(Number(n) * 100) / 100);
const q = (sql, replacements = {}) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// Horas entre «HH:MM» de inicio y fin; si el fin es menor, cruzó la medianoche.
function horasEntre(inicio, fin) {
  const m = (h) => {
    const x = /^(\d{1,2}):(\d{2})/.exec(String(h || ''));
    return x ? Number(x[1]) * 60 + Number(x[2]) : null;
  };
  const a = m(inicio);
  const b = m(fin);
  if (a === null || b === null) return null;
  const min = b >= a ? b - a : b + 1440 - a;
  return min > 0 ? min / 60 : null;
}

const nombrePropio = (n) =>
  String(n || '')
    .trim()
    .toLocaleLowerCase('es-CO')
    .replace(/(^|\s)(\p{L})/gu, (_, esp, l) => esp + l.toLocaleUpperCase('es-CO'));

export const productividadSanidadService = {
  async resumen(query, user) {
    const anio = Number(query.anio) || new Date().getFullYear();
    const { fincaId, usuarioId, hasta } = await filtrosIndicadores(query);
    const todas = await semanasDelPeriodo({}, anio, hasta);
    // Con `mes` (1-12) el periodo es solo ese mes: las semanas cuyo jueves cae en el mes.
    const mesTxt = query.mes ? `${anio}-${String(Number(query.mes)).padStart(2, '0')}` : null;
    const semanas = mesTxt ? todas.filter((s) => s.mes === mesTxt) : todas;
    if (!semanas.length) return null;
    const semanaIds = semanas.map((s) => s.id);
    const permitidas = getFincaIdsPermitidas(user);
    const conFinca = (col) => `${permitidas === null ? '' : permitidas.length ? `AND ${col} IN (:permitidas)` : 'AND 1 = 0'} ${fincaId ? `AND ${col} = :fincaId` : ''}`;
    const base = { semanaIds, permitidas, fincaId, usuarioId };

    // ── 1. Evaluaciones por evaluador y oportunidad ──
    const evaluadores = await q(
      `SELECT u.uuid, CONCAT(u.nombre, ' ', COALESCE(u.apellido, '')) AS nombre, COUNT(*) AS evaluaciones, COUNT(DISTINCT e.planta_id) AS plantas,
              COUNT(DISTINCT e.semana_id) AS semanas, COUNT(DISTINCT l.finca_id) AS fincas,
              AVG(DATEDIFF(e.fecha, s.fecha_inicio)) AS diaPromedio,
              SUM(e.capturado_en IS NOT NULL AND DATE(e.capturado_en) > s.fecha_fin) AS tardias
         FROM evaluaciones e
         JOIN semanas s ON s.id = e.semana_id
         JOIN plantas p ON p.id = e.planta_id
         JOIN lotes l ON l.id = p.lote_id
         JOIN users u ON u.id = e.usuario_id
        WHERE e.estado = 1 AND e.semana_id IN (:semanaIds) ${conFinca('l.finca_id')} ${usuarioId ? 'AND e.usuario_id = :usuarioId' : ''}
        GROUP BY u.id
        ORDER BY evaluaciones DESC`,
      base,
    );

    // Histórico semanal de cada analista (evaluaciones por semana del periodo), para el gráfico al hacer clic en su fila.
    const evalSemana = await q(
      `SELECT u.uuid, e.semana_id AS semanaId, COUNT(*) AS n
         FROM evaluaciones e
         JOIN plantas p ON p.id = e.planta_id
         JOIN lotes l ON l.id = p.lote_id
         JOIN users u ON u.id = e.usuario_id
        WHERE e.estado = 1 AND e.semana_id IN (:semanaIds) ${conFinca('l.finca_id')} ${usuarioId ? 'AND e.usuario_id = :usuarioId' : ''}
        GROUP BY u.id, e.semana_id`,
      base,
    );

    // ── 2. Cumplimiento de objetivos (últimas 8 semanas del periodo) ──
    const fincasVisibles = (id) => (permitidas === null || permitidas.includes(id)) && (!fincaId || id === fincaId);
    // Se calcula para todas las semanas del periodo (histórico del gráfico); la tabla muestra las últimas 8.
    const cumplimientoTodas = [];
    const cumpleFinca = {}; // { finca: [% por semana] }
    const fincaSemana = []; // [semana] → Map(fincaId → { objetivos, cumplidos })
    for (const [j, s] of semanas.entries()) {
      const { todas } = await objetivoEvaluacionService.cumplimientoSemana({ id: s.id, codigo: s.codigo, fechaFin: s.fechaFin });
      fincaSemana[j] = new Map(todas.filter((f) => f.objetivos).map((f) => [f.fincaId, { objetivos: f.objetivos, cumplidos: f.objetivos - f.faltantes.length }]));
      const propias = todas.filter((f) => fincasVisibles(f.fincaId));
      const objetivos = propias.reduce((a, f) => a + (f.objetivos || 0), 0);
      const faltan = propias.reduce((a, f) => a + f.faltantes.length, 0);
      for (const f of propias) {
        if (!f.objetivos) continue;
        cumpleFinca[f.finca] ??= semanas.map(() => null);
        cumpleFinca[f.finca][j] = r1(((f.objetivos - f.faltantes.length) / f.objetivos) * 100);
      }
      cumplimientoTodas.push({
        semanaCodigo: s.codigo,
        numeroSemana: s.numeroSemana,
        fincas: propias.length,
        fincasCumplen: propias.filter((f) => !f.faltantes.length).length,
        objetivos,
        cumplidos: objetivos - faltan,
        pct: objetivos ? r1(((objetivos - faltan) / objetivos) * 100) : null,
        incumplidas: propias.filter((f) => f.faltantes.length).map((f) => f.finca),
      });
    }
    const cumplimiento = cumplimientoTodas.slice(-8);

    // Cumplimiento por analista: objetivos cumplidos / objetivos de las fincas que tenía asignadas al cierre de cada semana (histórico de
    // asignaciones), con los objetivos vigentes en esa semana. Solo analistas con fincas asignadas.
    const asignaciones = await q(
      `SELECT u.uuid, h.finca_id AS fincaId, h.asignada, DATE_FORMAT(h.desde, '%Y-%m-%d %H:%i:%s') AS desde FROM usuario_fincas_historial h JOIN users u ON u.id = h.user_id
        WHERE u.uuid IN (:uuids) ORDER BY h.desde, h.id`,
      { uuids: evaluadores.length ? evaluadores.map((e) => e.uuid) : [''] },
    );
    const cumplimientoAnalista = {};
    for (const e of evaluadores) {
      const propias = asignaciones.filter((a) => a.uuid === e.uuid);
      if (!propias.length) continue;
      cumplimientoAnalista[e.uuid] = semanas.map((s, j) => {
        const corte = `${s.fechaFin instanceof Date ? s.fechaFin.toISOString().slice(0, 10) : String(s.fechaFin).slice(0, 10)} 23:59:59`;
        const fincas = new Set();
        for (const a of propias) {
          if (String(a.desde) > corte) break;
          if (Number(a.asignada)) fincas.add(a.fincaId);
          else fincas.delete(a.fincaId);
        }
        let obj = 0, ok = 0;
        for (const id of fincas) {
          const x = fincaSemana[j].get(id);
          if (x) {
            obj += x.objetivos;
            ok += x.cumplidos;
          }
        }
        return obj ? r1((ok / obj) * 100) : null;
      });
    }

    // ── 3. Fincas con objetivos sin evaluar 2 o más semanas seguidas (hasta la última semana del periodo) ──
    const conObjetivo = await q(
      `SELECT DISTINCT f.id, f.nombre FROM objetivos_evaluacion o LEFT JOIN lotes lo ON lo.id = o.lote_id
         JOIN fincas f ON f.id = COALESCE(o.finca_id, lo.finca_id)
        WHERE o.deleted_at IS NULL AND o.estado = 1 AND f.deleted_at IS NULL AND f.estado = 1 ${conFinca('f.id')}`,
      base,
    );
    const evaluadasPorSemana = await q(
      `SELECT DISTINCT e.semana_id AS semanaId, l.finca_id AS fincaId FROM evaluaciones e
         JOIN plantas p ON p.id = e.planta_id JOIN lotes l ON l.id = p.lote_id
        WHERE e.estado = 1 AND e.semana_id IN (:semanaIds)`,
      base,
    );
    const evaluada = new Set(evaluadasPorSemana.map((x) => `${x.semanaId}-${x.fincaId}`));
    const sinEvaluarSeguidas = conObjetivo
      .map((f) => {
        let racha = 0;
        for (let i = semanas.length - 1; i >= 0 && !evaluada.has(`${semanas[i].id}-${f.id}`); i--) racha++;
        const ultima = [...semanas].reverse().find((s) => evaluada.has(`${s.id}-${f.id}`));
        return { finca: f.nombre, semanas: racha, ultimaEvaluada: ultima?.codigo || null };
      })
      .filter((f) => f.semanas >= 2)
      .sort((a, b) => b.semanas - a.semanas || a.finca.localeCompare(b.finca, 'es'));

    // ── 4. Aspersión: hectáreas por hora (por medio y por piloto) y volumen aplicado contra el configurado ──
    const comprobantes = await q(
      `SELECT c.id, c.medio, c.piloto, c.hora_inicio AS horaInicio, c.hora_final AS horaFinal, c.hectareas_aplicadas AS ha,
              c.volumen_aplicacion_ha AS volumen, c.estado, c.ejecutado_en AS ejecutadoEn, c.emitido_en AS emitidoEn, c.correo_enviado_en AS correoEn,
              DATE_FORMAT(GREATEST(a.fecha, COALESCE((SELECT MAX(ap.fecha) FROM comprobante_aspersion_partes cp JOIN aspersion_programaciones ap ON ap.id = cp.aspersion_programacion_id WHERE cp.comprobante_id = c.id), a.fecha)), '%Y-%m-%d') AS ultimaProgramada,
              a.semana_id AS semanaId, f.nombre AS finca, m.dosis_por_hectarea AS dosis, COALESCE(m.dosis_por_hectarea_unidad_id, m.unidad_rendimiento_id) AS dosisUnidadId,
              TRIM(CONCAT(COALESCE(col.nombre, ''), ' ', COALESCE(col.apellido, ''))) AS pilotoColaborador
         FROM comprobantes_aspersion c
         JOIN aspersion_programaciones a ON a.id = c.aspersion_programacion_id
         JOIN fincas f ON f.id = a.finca_id
         LEFT JOIN mezclas m ON m.id = a.mezcla_id
         LEFT JOIN colaboradores col ON col.id = c.piloto_colaborador_id
        WHERE c.deleted_at IS NULL AND c.estado <> 'ANULADO'
          AND EXISTS (SELECT 1 FROM semanas s WHERE s.id IN (:semanaIds) AND a.fecha BETWEEN s.fecha_inicio AND s.fecha_fin)
          ${conFinca('a.finca_id')}`,
      base,
    );
    // Pilotos que volaron realmente: los participantes con rol PILOTO del comprobante (no el piloto escrito en el comprobante).
    const pilotosReales = new Map(); // comprobanteId -> [{ nombre, ha }]
    if (comprobantes.length) {
      const filas = await q(
        `SELECT pa.comprobante_id AS id, TRIM(CONCAT(col.nombre, ' ', COALESCE(col.apellido, ''))) AS nombre, pa.hectareas AS ha
           FROM comprobante_aspersion_participantes pa
           JOIN colaboradores col ON col.id = pa.colaborador_id
          WHERE pa.rol = 'PILOTO' AND pa.comprobante_id IN (:ids)`,
        { ids: comprobantes.map((c) => c.id) },
      );
      for (const f of filas) pilotosReales.set(f.id, [...(pilotosReales.get(f.id) || []), f]);
    }
    // Días para ejecutar: de la fecha programada de cada aspersión a su fecha de ejecución (solo las ejecutadas, sin anuladas).
    const ejecSemana = await q(
      `SELECT a.semana_id AS semanaId, SUM(DATEDIFF(a.fecha_ejecucion, a.fecha)) AS suma, COUNT(*) AS n, SUM(DATEDIFF(a.fecha_ejecucion, a.fecha) > 0) AS tarde
         FROM aspersion_programaciones a
        WHERE a.deleted_at IS NULL AND a.fecha_ejecucion IS NOT NULL
          AND EXISTS (SELECT 1 FROM semanas s WHERE s.id IN (:semanaIds) AND a.fecha BETWEEN s.fecha_inicio AND s.fecha_fin)
          ${conFinca('a.finca_id')}
        GROUP BY a.semana_id`,
      base,
    );
    const ejec = ejecSemana.reduce((t, x) => ({ suma: t.suma + Number(x.suma), n: t.n + Number(x.n), tarde: t.tarde + Number(x.tarde) }), { suma: 0, n: 0, tarde: 0 });
    ejec.prom = ejec.n ? ejec.suma / ejec.n : null;
    // Días de la programación a la subida del KML (dron y avión; terrestre no lleva KML): de la fecha programada de la última
    // aspersión del comprobante (inicio del día, hora de Bogotá) al primer KML.
    const kmlFilas = comprobantes.length
      ? await q(
          `SELECT c.id, c.ejecutado_en AS ejecutadoEn, COALESCE((SELECT MIN(k.subido_en) FROM comprobante_aspersion_kmls k WHERE k.comprobante_id = c.id), c.kml_subido_en) AS kmlEn
             FROM comprobantes_aspersion c
            WHERE c.id IN (:ids) AND c.medio IN ('DRON', 'AVION')`,
          { ids: comprobantes.map((c) => c.id) },
        )
      : [];
    const programada = new Map(comprobantes.map((c) => [c.id, c.ultimaProgramada]));
    const semanaDe = new Map(comprobantes.map((c) => [c.id, c.semanaId]));
    const kmlConDias = kmlFilas.filter((k) => k.kmlEn && programada.get(k.id)).map((k) => ({ semanaId: semanaDe.get(k.id), d: Math.max(0, (new Date(k.kmlEn) - new Date(`${programada.get(k.id)}T00:00:00-05:00`)) / 86400000) }));
    const diasKml = kmlConDias.map((k) => k.d);
    // Horas de vuelo del dron: suma del «Flight Time» (ms) de cada vuelo de sus KML. Las horas que se escriben a mano en el
    // comprobante no son confiables (suelen ir hasta el cierre del registro). Si el mismo vuelo está en varios comprobantes
    // (se subió el mismo KML), su tiempo se reparte según las hectáreas de cada uno.
    const horasKml = new Map(); // comprobanteId -> horas
    const idsDron = comprobantes.filter((c) => c.medio === 'DRON').map((c) => c.id);
    if (idsDron.length) {
      const kmls = await q(
        `SELECT k.comprobante_id AS id, k.kml FROM comprobante_aspersion_kmls k WHERE k.comprobante_id IN (:ids)`,
        { ids: idsDron },
      );
      const vuelos = new Map(); // nombre del vuelo -> { ms, ids: Set }
      for (const k of kmls) {
        for (const m of String(k.kml).matchAll(/<Placemark[ >][\s\S]*?<\/Placemark>/g)) {
          const ft = m[0].match(/name="Flight Time">\s*<value>(\d+)/);
          if (!ft) continue;
          const nombre = m[0].match(/<name>([^<]*)<\/name>/)?.[1] || `${k.id}-${m.index}`;
          const v = vuelos.get(nombre) || { ms: Number(ft[1]), ids: new Set() };
          v.ids.add(k.id);
          vuelos.set(nombre, v);
        }
      }
      const haDe = new Map(comprobantes.map((c) => [c.id, Number(c.ha) || 0]));
      for (const v of vuelos.values()) {
        const haTotal = [...v.ids].reduce((t, id) => t + haDe.get(id), 0);
        for (const id of v.ids) {
          const parte = haTotal > 0 ? haDe.get(id) / haTotal : 1 / v.ids.size;
          horasKml.set(id, (horasKml.get(id) || 0) + (v.ms / 3600000) * parte);
        }
      }
    }
    // Dron con KML: horas de vuelo. Lo demás: hora inicio a final del comprobante, descartando jornadas de más de 12 horas.
    const horasDe = (c) => {
      if (c.medio === 'DRON' && horasKml.get(c.id) > 0) return horasKml.get(c.id);
      const h = horasEntre(c.horaInicio, c.horaFinal);
      return h && h <= 12 ? h : 0;
    };
    const MEDIOS = { AVION: 'Avión', DRON: 'Dron', TERRESTRE: 'Terrestre' };
    const porMedio = new Map();
    const porPiloto = new Map();
    for (const c of comprobantes) {
      const horas = horasDe(c);
      const ha = Number(c.ha) || 0;
      const medio = MEDIOS[c.medio] || 'Sin medio';
      const m = porMedio.get(medio) || { medio, comprobantes: 0, hectareas: 0, horas: 0, haConHoras: 0 };
      m.comprobantes++;
      m.hectareas += ha;
      if (horas) {
        m.horas += horas;
        m.haConHoras += ha;
      }
      porMedio.set(medio, m);
      if (c.medio !== 'DRON') continue;
      // Varios pilotos en un comprobante: cada uno con sus hectáreas (o partes iguales) y las horas en proporción.
      const pilotos = pilotosReales.get(c.id) || [{ nombre: 'Sin piloto registrado', ha: null }];
      for (const pr of pilotos) {
        const haP = pr.ha != null ? Number(pr.ha) : ha / pilotos.length;
        const nombre = pr.nombre === 'Sin piloto registrado' ? pr.nombre : nombrePropio(pr.nombre);
        const p = porPiloto.get(nombre) || { piloto: nombre, medio, comprobantes: 0, hectareas: 0, horas: 0, haConHoras: 0, semanas: new Set() };
        p.comprobantes++;
        p.hectareas += haP;
        p.semanas.add(c.semanaId);
        if (horas && ha) {
          p.horas += horas * (haP / ha);
          p.haConHoras += haP;
        }
        porPiloto.set(nombre, p);
      }
    }
    const haHora = (x) => (x.horas > 0 ? r1(x.haConHoras / x.horas) : null);

    // Hectáreas de cada persona con dron (piloto y asistentes), de los participantes del comprobante.
    const personasDron = comprobantes.length
      ? await q(
          `SELECT TRIM(CONCAT(col.nombre, ' ', COALESCE(col.apellido, ''))) AS nombre, pa.rol, SUM(COALESCE(pa.hectareas, c.hectareas_aplicadas)) AS ha,
                  COUNT(DISTINCT pa.comprobante_id) AS comprobantes
             FROM comprobante_aspersion_participantes pa
             JOIN comprobantes_aspersion c ON c.id = pa.comprobante_id
             JOIN colaboradores col ON col.id = pa.colaborador_id
            WHERE pa.comprobante_id IN (:ids)
            GROUP BY col.id, pa.rol
            ORDER BY ha DESC`,
          { ids: comprobantes.map((c) => c.id) },
        )
      : [];

    // Volumen configurado de cada mezcla en gal/ha (la dosis llevada a galones).
    const galon = await UnidadMedida.findOne({ where: { nombre: 'Galón' } });
    const factores = new Map();
    const configurado = async (c) => {
      if (!(Number(c.dosis) > 0) || !c.dosisUnidadId || !galon) return null;
      if (!factores.has(c.dosisUnidadId)) factores.set(c.dosisUnidadId, await resolverFactorConversion(c.dosisUnidadId, galon.id));
      const f = factores.get(c.dosisUnidadId);
      return f === null ? null : Number(c.dosis) * f;
    };
    const volPorMedio = new Map();
    for (const c of comprobantes) {
      const conf = await configurado(c);
      const apl = Number(c.volumen);
      if (!(conf > 0) || !(apl > 0)) continue;
      const medio = MEDIOS[c.medio] || 'Sin medio';
      const v = volPorMedio.get(medio) || { medio, comprobantes: 0, aplicado: 0, configurado: 0, fuera: 0 };
      v.comprobantes++;
      v.aplicado += apl;
      v.configurado += conf;
      if (Math.abs(apl / conf - 1) > 0.1) v.fuera++;
      volPorMedio.set(medio, v);
    }

    // ── 5. Gestión: cierre de comprobantes y revisión de visitas de labores ──
    const dias = (a, b) => (a && b ? (new Date(b) - new Date(a)) / 86400000 : null);
    const emitidos = comprobantes.filter((c) => c.estado === 'EMITIDO');
    const borradores = comprobantes.filter((c) => c.estado === 'BORRADOR');
    const prom = (lista) => (lista.length ? r1(lista.reduce((a, n) => a + n, 0) / lista.length) : null);
    // Desde la fecha programada de la última aspersión del comprobante (inicio del día, hora de Bogotá) hasta su emisión.
    const cierre = emitidos.map((c) => dias(c.ultimaProgramada && `${c.ultimaProgramada}T00:00:00-05:00`, c.emitidoEn)).filter((n) => n !== null && n >= 0);
    const visitas = await q(
      `SELECT visita_uuid AS uuid, MIN(created_at) AS creada, MAX(revisado_en) AS revisada, MAX(revisado_por_uuid) AS revisorUuid, MAX(revisado_por_nombre) AS revisor
         FROM labores_culturales lc
        WHERE visita_uuid IS NOT NULL AND EXISTS (SELECT 1 FROM semanas s WHERE s.id IN (:semanaIds) AND lc.fecha BETWEEN s.fecha_inicio AND s.fecha_fin)
          ${fincaId ? 'AND lc.finca_uuid = (SELECT uuid FROM fincas WHERE id = :fincaId)' : ''}
        GROUP BY visita_uuid`,
      base,
    );
    const revisadas = visitas.filter((v) => v.revisada);
    const porRevisor = new Map();
    for (const v of revisadas) {
      const nombre = nombrePropio(v.revisor) || 'Sin nombre';
      const x = porRevisor.get(nombre) || { revisor: nombre, visitas: 0, dias: [] };
      x.visitas++;
      const d = dias(v.creada, v.revisada);
      if (d !== null && d >= 0) x.dias.push(d);
      porRevisor.set(nombre, x);
    }
    const ahora = new Date();

    // Histórico semanal (alineado con `semanas`) para las gráficas de línea de cada indicador, medio y piloto.
    const promSemana = (items) => semanas.map((s) => prom(items.filter((x) => x.semanaId === s.id).map((x) => x.d)));
    const rendimiento = (filtro, haDe) =>
      semanas.map((s) => {
        let haT = 0, haH = 0, h = 0;
        for (const c of comprobantes) {
          if (c.semanaId !== s.id || !filtro(c)) continue;
          const ha = haDe(c);
          if (!ha) continue;
          haT += ha.ha;
          if (ha.horas) {
            h += ha.horas;
            haH += ha.ha;
          }
        }
        return { hectareas: r2(haT), haPorHora: h > 0 ? r1(haH / h) : null };
      });
    const haComprobante = (c) => ({ ha: Number(c.ha) || 0, horas: horasDe(c) });
    const haPiloto = (nombre) => (c) => {
      const pilotos = pilotosReales.get(c.id) || [{ nombre: 'Sin piloto registrado', ha: null }];
      const pr = pilotos.find((x) => (x.nombre === 'Sin piloto registrado' ? x.nombre : nombrePropio(x.nombre)) === nombre);
      if (!pr) return null;
      const ha = Number(c.ha) || 0;
      const haP = pr.ha != null ? Number(pr.ha) : ha / pilotos.length;
      const horas = horasDe(c);
      return { ha: haP, horas: horas && ha ? horas * (haP / ha) : 0 };
    };
    // Semana vigente (la de hoy): la "última semana" de los indicadores es la anterior a esta.
    const vigente = (await sequelize.query('SELECT codigo FROM semanas WHERE deleted_at IS NULL AND CURDATE() BETWEEN fecha_inicio AND fecha_fin LIMIT 1', { type: QueryTypes.SELECT }))[0]?.codigo || null;
    const historico = {
      semanas: semanas.map((s) => s.codigo),
      meses: semanas.map((s) => s.mes), // 'YYYY-MM' de cada semana (para agrupar por mes)
      semanaVigente: vigente,
      cumplimiento: { total: cumplimientoTodas.map((c) => c.pct), fincas: cumpleFinca, analistas: cumplimientoAnalista },
      evaluador: Object.fromEntries(
        evaluadores.map((e) => [e.uuid, semanas.map((s) => Number(evalSemana.find((x) => x.uuid === e.uuid && x.semanaId === s.id)?.n || 0))]),
      ),
      gestion: {
        diasEjecucion: semanas.map((s) => {
          const x = ejecSemana.find((y) => y.semanaId === s.id);
          return x && Number(x.n) ? r1(Number(x.suma) / Number(x.n)) : null;
        }),
        diasKml: promSemana(kmlConDias),
        diasCierre: promSemana(emitidos.map((c) => ({ semanaId: c.semanaId, d: dias(c.ultimaProgramada && `${c.ultimaProgramada}T00:00:00-05:00`, c.emitidoEn) })).filter((x) => x.d !== null && x.d >= 0)),
        borradores: semanas.map((s) => borradores.filter((c) => c.semanaId === s.id).length),
        pctEnviados: semanas.map((s) => {
          const em = emitidos.filter((c) => c.semanaId === s.id);
          return em.length ? r1((em.filter((c) => c.correoEn).length / em.length) * 100) : null;
        }),
      },
      medio: Object.fromEntries([...porMedio.keys()].map((m) => [m, rendimiento((c) => (MEDIOS[c.medio] || 'Sin medio') === m, haComprobante)])),
      piloto: Object.fromEntries([...porPiloto.keys()].map((p) => [p, rendimiento((c) => c.medio === 'DRON', haPiloto(p))])),
    };

    return {
      periodo: { desde: semanas[0].codigo, hasta: semanas.at(-1).codigo, semanas: semanas.length },
      evaluadores: evaluadores.map((e) => ({
        uuid: e.uuid,
        nombre: nombrePropio(e.nombre),
        evaluaciones: Number(e.evaluaciones),
        plantas: Number(e.plantas),
        semanasActivas: Number(e.semanas),
        porSemana: r1(Number(e.evaluaciones) / semanas.length),
        porSemanaActiva: r1(Number(e.evaluaciones) / Number(e.semanas)),
        fincas: Number(e.fincas),
        // Oportunidad: día de la semana en que evalúa en promedio (1 = lunes) y % registradas después de cerrar la semana.
        diaPromedio: e.diaPromedio === null ? null : r1(Number(e.diaPromedio) + 1),
        pctTardias: r1((Number(e.tardias) / Number(e.evaluaciones)) * 100),
      })),
      cumplimiento,
      sinEvaluarSeguidas,
      historico,
      aspersion: {
        porMedio: [...porMedio.values()].map((m) => ({ medio: m.medio, comprobantes: m.comprobantes, hectareas: r2(m.hectareas), horas: r1(m.horas), haPorHora: haHora(m) })),
        porPiloto: [...porPiloto.values()]
          .map((p) => ({
            piloto: p.piloto,
            medio: p.medio,
            comprobantes: p.comprobantes,
            hectareas: r2(p.hectareas),
            horas: r1(p.horas),
            haPorHora: haHora(p),
            haPorSemanaActiva: r1(p.hectareas / p.semanas.size),
          }))
          .sort((a, b) => b.hectareas - a.hectareas),
        personasDron: personasDron.map((x) => ({ nombre: nombrePropio(x.nombre), rol: x.rol === 'PILOTO' ? 'Piloto' : 'Asistente', hectareas: r2(x.ha), comprobantes: Number(x.comprobantes) })),
        volumen: [...volPorMedio.values()].map((v) => ({
          medio: v.medio,
          comprobantes: v.comprobantes,
          aplicadoProm: r2(v.aplicado / v.comprobantes),
          configuradoProm: r2(v.configurado / v.comprobantes),
          desviacionPct: r1((v.aplicado / v.configurado - 1) * 100),
          pctFuera: r1((v.fuera / v.comprobantes) * 100),
        })),
      },
      gestion: {
        comprobantes: comprobantes.length,
        emitidos: emitidos.length,
        diasCierrePromedio: prom(cierre),
        diasKmlPromedio: diasKml.length ? r1(diasKml.reduce((a, n) => a + n, 0) / diasKml.length) : null,
        conKml: diasKml.length,
        sinKml: kmlFilas.length - diasKml.length,
        diasEjecucionPromedio: ejec.prom == null ? null : r1(ejec.prom),
        aspersionesEjecutadas: Number(ejec?.n || 0),
        aspersionesTarde: Number(ejec?.tarde || 0),
        borradores: borradores.length,
        borradorMasAntiguoDias: borradores.length ? r1(Math.max(...borradores.map((c) => dias(c.ejecutadoEn, ahora) || 0))) : null,
        enviadosCorreo: emitidos.filter((c) => c.correoEn).length,
        pctEnviados: emitidos.length ? r1((emitidos.filter((c) => c.correoEn).length / emitidos.length) * 100) : null,
        visitas: visitas.length,
        visitasRevisadas: revisadas.length,
        visitasPendientes: visitas.length - revisadas.length,
        diasRevisionPromedio: prom(revisadas.map((v) => dias(v.creada, v.revisada)).filter((n) => n !== null && n >= 0)),
        porRevisor: [...porRevisor.values()].map((x) => ({ revisor: x.revisor, visitas: x.visitas, diasPromedio: prom(x.dias) })).sort((a, b) => b.visitas - a.visitas),
      },
    };
  },
};

export default productividadSanidadService;

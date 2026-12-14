import { Op, QueryTypes, fn, col } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Finca, ProduccionSemanal, RacimoMovimiento, Semana } from '../../database/associations.js';
import { semanaRepository } from '../../repositories/agricola/semana.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { getFincaIdsPermitidas, expandirFincaIds } from '../../utils/fincaScope.js';

// `fincaIds` vacío/undefined = sin filtro (ve todo). `fincaIds: []` con
// `restringido: true` = el usuario está scoped a un conjunto vacío de
// fincas (ninguna asignada) y por lo tanto no debe ver ningún dato — se
// fuerza un id imposible en vez de omitir el filtro.
function fincaWhere(fincaIds, restringido = false) {
  if (!fincaIds || fincaIds.length === 0) {
    return restringido ? { fincaId: -1 } : {};
  }
  return { fincaId: { [Op.in]: fincaIds } };
}

// El ratio (cajas / racimos cosechados) solo debe contar racimos con edad
// entre 8 y 12 semanas al momento del corte (pedido explícito del negocio)
// — ni por debajo de 8 (muy verdes) ni de 13 en adelante (se excluyen, no
// se "topan" a 12). Edad = semanas entre la semana de embolse (cohorte de
// origen) y la semana de registro del corte, contando la semana de embolse
// como 1 — mismo cálculo que ya usa racimoMovimiento.service.js para el
// bloqueo de corte antes de las 8 semanas.
const EDAD_MINIMA_RATIO = 8;
const EDAD_MAXIMA_RATIO = 12;

function calcularEdadSemanas(fechaInicioEmbolse, fechaInicioRegistro) {
  if (!fechaInicioEmbolse || !fechaInicioRegistro) return null;
  const diffMs = new Date(fechaInicioRegistro) - new Date(fechaInicioEmbolse);
  return Math.round(diffMs / (7 * 86400000)) + 1;
}

// Suma `cantidad` de filas RECUSE/PROCESADO (ya traídas sin agrupar, con
// semanaEmbolseId y semanaRegistroId) que caigan en el rango de edad del
// ratio, opcionalmente agrupadas por una clave (ej. fincaId o
// semanaRegistroId) — devuelve un Map(clave -> total) o, sin `claveDe`, un
// solo número.
function sumarRacimosParaRatio(filas, fechaInicioPorSemanaId, claveDe) {
  if (!claveDe) {
    let total = 0;
    for (const f of filas) {
      const edad = calcularEdadSemanas(fechaInicioPorSemanaId.get(f.semanaEmbolseId), fechaInicioPorSemanaId.get(f.semanaRegistroId));
      if (edad !== null && edad >= EDAD_MINIMA_RATIO && edad <= EDAD_MAXIMA_RATIO) total += Number(f.cantidad);
    }
    return total;
  }
  const totales = new Map();
  for (const f of filas) {
    const edad = calcularEdadSemanas(fechaInicioPorSemanaId.get(f.semanaEmbolseId), fechaInicioPorSemanaId.get(f.semanaRegistroId));
    if (edad === null || edad < EDAD_MINIMA_RATIO || edad > EDAD_MAXIMA_RATIO) continue;
    const clave = claveDe(f);
    totales.set(clave, (totales.get(clave) || 0) + Number(f.cantidad));
  }
  return totales;
}

// Hectáreas EN PRODUCCIÓN por semana: suma, por lote de las fincas dadas (incluye lotes ocultos: su historial cuenta en las semanas en que tuvieron área), del área vigente en cada semana (el último
// registro de lote_area_produccion cuya semana no sea posterior; sin semana, por fecha de registro). Mismo criterio de
// "área vigente" que lote.service.js / loteAreaProduccion.repository.js (areaVigenteEnSemana), pero para todas las semanas
// de una vez. `semanas`: [{ id, fechaInicio, fechaFin }] del año, en cualquier orden.
// Igual que hectareasPorSemana pero separado por finca: Map<fincaId, Map<semanaId, hectáreas>>, con UNA sola consulta.
export async function hectareasPorFincaYSemana(fincaIds, semanas) {
  const resultado = new Map();
  if (!fincaIds || fincaIds.length === 0 || semanas.length === 0) return resultado;
  const filas = await sequelize.query(
    `SELECT l.finca_id AS fincaId, ap.lote_id AS loteId, ap.area AS area, ap.id AS id,
            COALESCE(s.fecha_inicio, ap.fecha_registro) AS fecha
       FROM lote_area_produccion ap
       JOIN lotes l ON l.id = ap.lote_id AND l.deleted_at IS NULL
       LEFT JOIN semanas s ON s.id = ap.semana_id
      WHERE l.finca_id IN (:fincaIds)
      ORDER BY ap.lote_id, fecha, ap.id`,
    { replacements: { fincaIds }, type: QueryTypes.SELECT },
  );
  const porFinca = new Map();
  for (const f of filas) {
    if (!porFinca.has(f.fincaId)) porFinca.set(f.fincaId, new Map());
    const lotes = porFinca.get(f.fincaId);
    if (!lotes.has(f.loteId)) lotes.set(f.loteId, []);
    lotes.get(f.loteId).push({ fecha: String(f.fecha).slice(0, 10), area: Number(f.area) });
  }
  for (const [fincaId, lotes] of porFinca) {
    const mapa = new Map();
    for (const semana of semanas) {
      const limite = String(semana.fechaInicio).slice(0, 10);
      let total = 0;
      for (const registros of lotes.values()) {
        let vigente = null;
        for (const r of registros) {
          if (r.fecha <= limite) vigente = r.area;
          else break;
        }
        if (vigente !== null) total += vigente;
      }
      mapa.set(semana.id, Math.round(total * 100) / 100);
    }
    resultado.set(fincaId, mapa);
  }
  return resultado;
}

async function hectareasPorSemana(fincaIds, semanas) {
  const mapa = new Map(semanas.map((s) => [s.id, 0]));
  if (!fincaIds || fincaIds.length === 0 || semanas.length === 0) return mapa;
  const filas = await sequelize.query(
    `SELECT ap.lote_id AS loteId, ap.area AS area, ap.id AS id,
            COALESCE(s.fecha_inicio, ap.fecha_registro) AS fecha
       FROM lote_area_produccion ap
       JOIN lotes l ON l.id = ap.lote_id AND l.deleted_at IS NULL
       LEFT JOIN semanas s ON s.id = ap.semana_id
      WHERE l.finca_id IN (:fincaIds)
      ORDER BY ap.lote_id, fecha, ap.id`,
    { replacements: { fincaIds }, type: QueryTypes.SELECT },
  );
  const porLote = new Map();
  for (const f of filas) {
    if (!porLote.has(f.loteId)) porLote.set(f.loteId, []);
    porLote.get(f.loteId).push({ fecha: String(f.fecha).slice(0, 10), area: Number(f.area) });
  }
  for (const semana of semanas) {
    const limite = String(semana.fechaInicio).slice(0, 10);
    let total = 0;
    for (const registros of porLote.values()) {
      let vigente = null;
      for (const r of registros) {
        if (r.fecha <= limite) vigente = r.area;
        else break;
      }
      if (vigente !== null) total += vigente;
    }
    mapa.set(semana.id, Math.round(total * 100) / 100);
  }
  return mapa;
}

export const dashboardService = {
  async getResumen(query, user) {
    const cantidadSemanas = Number(query.cantidadSemanas) || 14;
    // Se expande cada finca elegida a su Grupo de Finca (ver
    // utils/fincaScope.js) antes de intersectar con lo que el usuario puede
    // ver, así elegir una finca agrupada trae también la de su hermana.
    const fincaIdsElegidas = query.fincas
      ? await expandirFincaIds(query.fincas.split(',').map(Number).filter((id) => id > 0))
      : [];

    // El usuario puede elegir qué fincas mostrar en el dashboard (selector
    // de "fincas activas"), pero esa elección nunca puede exceder las
    // fincas que tiene asignadas. Sin restricción (Administrador) o sin
    // elección puntual, se usa el scope completo del usuario tal cual.
    const fincaIdsPermitidas = getFincaIdsPermitidas(user);
    let fincaIds;
    if (fincaIdsPermitidas === null) {
      fincaIds = fincaIdsElegidas;
    } else if (fincaIdsElegidas.length > 0) {
      fincaIds = fincaIdsElegidas.filter((id) => fincaIdsPermitidas.includes(id));
    } else {
      fincaIds = fincaIdsPermitidas;
    }
    // Fincas externas (esExterna=true, ver finca.model.js): exportan cajas
    // con nosotros (Programación de Corte) pero NUNCA tienen seguimiento de
    // racimos — mezclarlas en el ratio/gráficos infla el numerador (cajas)
    // contra un denominador (racimos) que estructuralmente nunca las puede
    // tener. Se excluyen de TODOS los cálculos de acá para abajo; su total
    // de cajas se muestra aparte (`cajasExternas`) para no perder el dato,
    // y siguen apareciendo en `fincasActivas` (con `esExterna: true`) para
    // que se puedan ver/filtrar puntualmente.
    const fincasEnAlcance = await Finca.findAll({
      where: {
        estado: true,
        ...(fincaIdsPermitidas !== null ? { id: { [Op.in]: fincaIdsPermitidas.length ? fincaIdsPermitidas : [-1] } } : {}),
      },
      attributes: ['id', 'codigo', 'nombre', 'esExterna'],
      raw: true,
    });
    const idsInternasEnAlcance = fincasEnAlcance.filter((f) => !f.esExterna).map((f) => f.id);
    const idsExternasEnAlcance = fincasEnAlcance.filter((f) => f.esExterna).map((f) => f.id);

    const fincaIdsInternasFiltradas = fincaIdsElegidas.length > 0
      ? idsInternasEnAlcance.filter((id) => fincaIdsElegidas.includes(id))
      : idsInternasEnAlcance;
    const fw = fincaWhere(fincaIdsInternasFiltradas, true);

    // `semanaUuid` (opcional): el usuario puede elegir una semana puntual
    // desde el selector de Inicio en vez de ver siempre la última con
    // datos. Se usa como ancla tanto para las tarjetas de arriba como para
    // el rango de la tabla de cohortes (ver más abajo, reemplaza también a
    // `semanaActual`) — "ver el dashboard como si esa fuera la semana
    // vigente", no solo cambiar un número suelto.
    let ultimaSemana;
    if (query.semanaUuid) {
      ultimaSemana = await Semana.findOne({ where: { uuid: query.semanaUuid } });
      if (!ultimaSemana) throw ApiError.notFound('Semana no encontrada');
    } else {
      // Ordenar por `semanaId` (el id interno de la tabla semanas) NO es
      // confiable: ese id solo refleja el orden en que se CREÓ cada fila de
      // semana, no el orden cronológico real — una carga histórica tardía
      // (ej. producción de 2023 subida recién ahora) puede terminar con un id
      // más alto que semanas más recientes. Hay que ordenar por año y número
      // de semana de verdad.
      const ultimaProduccion = await ProduccionSemanal.findOne({
        include: [{ model: Semana, as: 'semana', attributes: [] }],
        order: [
          [{ model: Semana, as: 'semana' }, 'anio', 'DESC'],
          [{ model: Semana, as: 'semana' }, 'numeroSemana', 'DESC'],
        ],
        attributes: ['semanaId'],
      });

      if (!ultimaProduccion) {
        throw ApiError.notFound('No hay registros de producción semanal');
      }

      ultimaSemana = await Semana.findByPk(ultimaProduccion.semanaId);
      if (!ultimaSemana) {
        throw ApiError.notFound('Semana no encontrada');
      }
    }

    // Tabla de semanas es chica (cientos de filas) — se trae una sola vez
    // acá y se reusa en todos los cálculos de ratio de esta función para no
    // repetir el join/lookup de fechaInicio por cada suma filtrada por edad.
    const fechaInicioPorSemanaId = new Map(
      (await Semana.findAll({ attributes: ['id', 'fechaInicio'], raw: true })).map((s) => [s.id, s.fechaInicio]),
    );

    const [cajasRow] = await ProduccionSemanal.findAll({
      where: { semanaId: ultimaSemana.id, ...fw },
      attributes: [[fn('SUM', col('cajas_20kg')), 'total']],
      raw: true,
    });
    const cajasProducidas = Number(cajasRow?.total || 0);

    // Cajas de fincas externas de esa misma semana — se muestran aparte,
    // NO se suman a `cajasProducidas` ni entran en ningún otro cálculo.
    const [cajasExternasRow] = idsExternasEnAlcance.length > 0 ? await ProduccionSemanal.findAll({
      where: { semanaId: ultimaSemana.id, fincaId: { [Op.in]: idsExternasEnAlcance } },
      attributes: [[fn('SUM', col('cajas_20kg')), 'total']],
      raw: true,
    }) : [{ total: 0 }];
    const cajasExternas = Number(cajasExternasRow?.total || 0);

    const cortesRows = await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaRegistroId: ultimaSemana.id, ...fw },
      attributes: ['semanaEmbolseId', 'semanaRegistroId', 'cantidad'],
      raw: true,
    });
    const racimosCortados = sumarRacimosParaRatio(cortesRows, fechaInicioPorSemanaId);
    const ratio = racimosCortados > 0 ? Math.round((cajasProducidas / racimosCortados) * 100) / 100 : 0;

    const semanaActual = query.semanaUuid
      ? ultimaSemana
      : await semanaRepository.findByFecha(new Date().toISOString().slice(0, 10));
    const semanasEmbolse = semanaActual ? await semanaRepository.findUltimasN(semanaActual.id, cantidadSemanas) : [];
    semanasEmbolse.reverse();
    const semanaEmbolseIds = semanasEmbolse.map((s) => s.id);

    const movimientos = semanaEmbolseIds.length > 0 ? await RacimoMovimiento.findAll({
      where: { semanaEmbolseId: { [Op.in]: semanaEmbolseIds }, ...fw },
      attributes: ['semanaEmbolseId', 'semanaRegistroId', 'tipo', 'cantidad'],
    }) : [];

    const cajasPorSemana = semanaEmbolseIds.length > 0 ? await ProduccionSemanal.findAll({
      where: { semanaId: { [Op.in]: semanaEmbolseIds }, ...fw },
      attributes: ['semanaId', [fn('SUM', col('cajas_20kg')), 'total']],
      group: ['semanaId'],
      raw: true,
    }) : [];
    const cajasMap = new Map(cajasPorSemana.map((r) => [r.semanaId, Number(r.total)]));

    const porCohorte = Object.fromEntries(
      semanaEmbolseIds.map((id) => [id, { totalEmbolsado: 0, totalRepicado: 0, totalRecusado: 0, totalProcesado: 0, cortadosParaRatio: 0 }]),
    );

    for (const m of movimientos) {
      const c = porCohorte[m.semanaEmbolseId];
      if (!c) continue;
      if (m.tipo === 'EMBOLSE') c.totalEmbolsado += m.cantidad;
      else if (m.tipo === 'REPIQUE') c.totalRepicado += m.cantidad;
      else if (m.tipo === 'RECUSE') c.totalRecusado += m.cantidad;
      else if (m.tipo === 'PROCESADO') c.totalProcesado += m.cantidad;
      // `cortadosParaRatio`: solo RECUSE/PROCESADO dentro del rango de edad
      // del ratio (8-12 semanas) — totalRecusado/totalProcesado de arriba
      // quedan SIN filtrar porque también alimentan saldo/recobrosPct/
      // aprovechamientoPct de esta misma cohorte, que no deben cambiar.
      if (m.tipo === 'RECUSE' || m.tipo === 'PROCESADO') {
        const edad = calcularEdadSemanas(fechaInicioPorSemanaId.get(m.semanaEmbolseId), fechaInicioPorSemanaId.get(m.semanaRegistroId));
        if (edad !== null && edad >= EDAD_MINIMA_RATIO && edad <= EDAD_MAXIMA_RATIO) c.cortadosParaRatio += m.cantidad;
      }
    }

    const cohortes = semanasEmbolse.map((semana) => {
      const c = porCohorte[semana.id] || { totalEmbolsado: 0, totalRepicado: 0, totalRecusado: 0, totalProcesado: 0, cortadosParaRatio: 0 };
      const diffMs = semanaActual ? new Date(semanaActual.fechaInicio) - new Date(semana.fechaInicio) : 0;
      const edadSemanas = Math.round(diffMs / (7 * 86400000)) + 1;
      const saldo = c.totalEmbolsado - c.totalRepicado - c.totalRecusado - c.totalProcesado;
      const racimosCortadosCohorte = c.cortadosParaRatio;
      const cajas = cajasMap.get(semana.id) || 0;
      return {
        semanaUuid: semana.uuid,
        semanaCodigo: semana.codigo,
        anio: semana.anio,
        numeroSemana: semana.numeroSemana,
        color: semana.color,
        edadSemanas,
        totalEmbolsado: c.totalEmbolsado,
        totalRepicado: c.totalRepicado,
        totalRecusado: c.totalRecusado,
        totalProcesado: c.totalProcesado,
        cajas,
        saldo,
        ratio: racimosCortadosCohorte > 0 ? Math.round((cajas / racimosCortadosCohorte) * 100) / 100 : 0,
        recobrosPct: c.totalEmbolsado > 0 ? Math.round((c.totalRecusado / c.totalEmbolsado) * 10000) / 100 : 0,
        aprovechamientoPct: c.totalEmbolsado > 0 ? Math.round(((c.totalRepicado + c.totalRecusado + c.totalProcesado) / c.totalEmbolsado) * 10000) / 100 : 0,
      };
    });

    const semanasRegistroIds = semanasEmbolse.map((s) => s.id);
    const cajasPorRegistro = semanasRegistroIds.length > 0 ? await ProduccionSemanal.findAll({
      where: { semanaId: { [Op.in]: semanasRegistroIds }, ...fw },
      attributes: ['semanaId', [fn('SUM', col('cajas_20kg')), 'total']],
      group: ['semanaId'],
      raw: true,
    }) : [];
    const cajasRegMap = new Map(cajasPorRegistro.map((r) => [r.semanaId, Number(r.total)]));

    const cortesPorRegistroRows = semanasRegistroIds.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaRegistroId: { [Op.in]: semanasRegistroIds }, ...fw },
      attributes: ['semanaEmbolseId', 'semanaRegistroId', 'cantidad'],
      raw: true,
    }) : [];
    const cortesRegMap = sumarRacimosParaRatio(cortesPorRegistroRows, fechaInicioPorSemanaId, (r) => r.semanaRegistroId);

    const semanasRegistro = semanasEmbolse.map((semana) => {
      const cajasSem = cajasRegMap.get(semana.id) || 0;
      const cortesSem = cortesRegMap.get(semana.id) || 0;
      return {
        semanaUuid: semana.uuid,
        semanaCodigo: semana.codigo,
        anio: semana.anio,
        numeroSemana: semana.numeroSemana,
        cajas: cajasSem,
        racimosCortados: cortesSem,
        ratio: cortesSem > 0 ? Math.round((cajasSem / cortesSem) * 100) / 100 : 0,
      };
    });

    // Los 3 gráficos anuales (Ratio, Cajas Producidas, Embolses) van por año
    // seleccionable — antes quedaban fijos al año calendario actual, así
    // que una carga histórica (ej. producción desde 2023) nunca se veía
    // reflejada ahí. `anio` es opcional; sin elegir, cae al año actual.
    const anioActual = query.anio ? Number(query.anio) : new Date().getFullYear();
    const semanasAnio = await semanaRepository.findAllByAnio(anioActual);
    const aniosDisponibles = await semanaRepository.findAniosDistintos();
    const todasSemanaIds = semanasAnio.map((s) => s.id);

    const primeraEmbolse = todasSemanaIds.length > 0 ? await RacimoMovimiento.findOne({
      where: { tipo: 'EMBOLSE', semanaEmbolseId: { [Op.in]: todasSemanaIds }, ...fw },
      order: [['semanaEmbolseId', 'ASC']],
      attributes: ['semanaEmbolseId'],
      raw: true,
    }) : null;
    const primeraSemanaEmbolse = primeraEmbolse
      ? semanasAnio.find((s) => s.id === primeraEmbolse.semanaEmbolseId) : null;

    // Se agrupa por finca+semana para dos cosas distintas:
    // - El TOTAL de cajas de la gráfica "Cajas Producidas" es el total real,
    //   sin condición (misma cifra que la tarjeta `cajasProducidas` de
    //   arriba) — no depende de si esa finca también tiene racimos
    //   registrados esa semana.
    // - El RATIO (cajas/racimo) sí necesita cruzar ambos datos por finca:
    //   una finca que esa semana solo tenga cajas (sin cosecha registrada) o
    //   solo cosecha (sin cajas registradas) se excluye del cálculo del
    //   ratio, para no distorsionarlo con datos de un solo lado. Son dos
    //   módulos independientes que no siempre se cargan juntos.
    const cajasAnualPorFinca = todasSemanaIds.length > 0 ? await ProduccionSemanal.findAll({
      where: { semanaId: { [Op.in]: todasSemanaIds }, ...fw },
      attributes: ['semanaId', 'fincaId', [fn('SUM', col('cajas_20kg')), 'total']],
      group: ['semanaId', 'fincaId'],
      raw: true,
    }) : [];

    // Cajas de las fincas externas por semana (aparte: no entran en el ratio ni en "cajas"), para la gráfica de Cajas producidas.
    const idsExternasFiltradas = fincaIdsElegidas.length > 0
      ? idsExternasEnAlcance.filter((id) => fincaIdsElegidas.includes(id))
      : idsExternasEnAlcance;
    const cajasExternasPorSemana = new Map(
      (todasSemanaIds.length > 0 && idsExternasFiltradas.length > 0
        ? await ProduccionSemanal.findAll({
            where: { semanaId: { [Op.in]: todasSemanaIds }, fincaId: { [Op.in]: idsExternasFiltradas } },
            attributes: ['semanaId', [fn('SUM', col('cajas_20kg')), 'total']],
            group: ['semanaId'],
            raw: true,
          })
        : []
      ).map((x) => [x.semanaId, Number(x.total)]),
    );

    // Sin agrupar en SQL (a diferencia de cajasAnualPorFinca) porque hace
    // falta `semanaEmbolseId` por fila para calcular la edad y filtrar por
    // el rango del ratio (8-12 semanas) antes de sumar.
    const cortesAnualPorFincaRows = todasSemanaIds.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaRegistroId: { [Op.in]: todasSemanaIds }, ...fw },
      attributes: ['semanaEmbolseId', 'semanaRegistroId', 'fincaId', 'cantidad'],
      raw: true,
    }) : [];

    // Mapas anidados semanaId -> fincaId -> total, para poder cruzar cuáles
    // fincas tienen AMBOS datos esa semana antes de sumar el ratio.
    const cajasPorSemanaYFinca = new Map();
    for (const r of cajasAnualPorFinca) {
      if (!cajasPorSemanaYFinca.has(r.semanaId)) cajasPorSemanaYFinca.set(r.semanaId, new Map());
      cajasPorSemanaYFinca.get(r.semanaId).set(r.fincaId, Number(r.total));
    }
    const cortesPorSemanaYFinca = new Map();
    for (const r of cortesAnualPorFincaRows) {
      const edad = calcularEdadSemanas(fechaInicioPorSemanaId.get(r.semanaEmbolseId), fechaInicioPorSemanaId.get(r.semanaRegistroId));
      if (edad === null || edad < EDAD_MINIMA_RATIO || edad > EDAD_MAXIMA_RATIO) continue;
      if (!cortesPorSemanaYFinca.has(r.semanaRegistroId)) cortesPorSemanaYFinca.set(r.semanaRegistroId, new Map());
      const porFinca = cortesPorSemanaYFinca.get(r.semanaRegistroId);
      porFinca.set(r.fincaId, (porFinca.get(r.fincaId) || 0) + Number(r.cantidad));
    }

    // Total real de cajas por semana, sin cruzar con racimos — es lo que se
    // muestra en la gráfica "Cajas Producidas".
    const cajasAnualMap = new Map();
    for (const [semanaId, fincasMap] of cajasPorSemanaYFinca) {
      let total = 0;
      for (const cantidad of fincasMap.values()) total += cantidad;
      if (total > 0) cajasAnualMap.set(semanaId, total);
    }

    // Cajas y racimos cruzados por finca, solo para el Ratio.
    const cajasAnualMapRatio = new Map();
    const cortesAnualMap = new Map();
    for (const semanaId of todasSemanaIds) {
      const cajasFincas = cajasPorSemanaYFinca.get(semanaId) || new Map();
      const cortesFincas = cortesPorSemanaYFinca.get(semanaId) || new Map();
      let totalCajas = 0;
      let totalCortes = 0;
      for (const fincaId of cajasFincas.keys()) {
        if (!cortesFincas.has(fincaId)) continue; // sin cosecha esa semana: se excluye
        totalCajas += cajasFincas.get(fincaId);
        totalCortes += cortesFincas.get(fincaId);
      }
      if (totalCajas > 0) cajasAnualMapRatio.set(semanaId, totalCajas);
      if (totalCortes > 0) cortesAnualMap.set(semanaId, totalCortes);
    }

    // Aprovechamiento: solo cuentan las cintas (semanas de embolse) con 12
    // semanas de edad o más — antes de eso todavía faltan racimos por salir
    // (recusados/procesados) y el porcentaje saldría artificialmente bajo.
    // Aplica al gráfico por semana y al ranking por finca.
    const MIN_SEMANAS_EDAD_APROVECHAMIENTO = 12;
    const ahoraAprov = Date.now();
    const esCintaMadura = (semana) => Math.floor((ahoraAprov - new Date(semana.fechaInicio).getTime()) / (7 * 24 * 60 * 60 * 1000)) >= MIN_SEMANAS_EDAD_APROVECHAMIENTO;
    const semanaIdsMaduras = semanasAnio.filter(esCintaMadura).map((s) => s.id);

    const embolseRows = todasSemanaIds.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: 'EMBOLSE', semanaEmbolseId: { [Op.in]: todasSemanaIds }, ...fw },
      attributes: ['semanaEmbolseId', [fn('SUM', col('cantidad')), 'total']],
      group: ['semanaEmbolseId'],
      raw: true,
    }) : [];
    const embolseAnualMap = new Map(embolseRows.map((r) => [r.semanaEmbolseId, Number(r.total)]));

    const salidasRows = todasSemanaIds.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaEmbolseId: { [Op.in]: todasSemanaIds }, ...fw },
      attributes: ['semanaEmbolseId', [fn('SUM', col('cantidad')), 'total']],
      group: ['semanaEmbolseId'],
      raw: true,
    }) : [];
    const salidasAnualMap = new Map(salidasRows.map((r) => [r.semanaEmbolseId, Number(r.total)]));

    // Mismos dos totales (embolsado/salidas) pero desglosados por finca, en
    // vez de solo por semana — para el ranking de fincas de Aprovechamiento
    // que va debajo del gráfico anual.
    const embolseAnualPorFincaRows = semanaIdsMaduras.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: 'EMBOLSE', semanaEmbolseId: { [Op.in]: semanaIdsMaduras }, ...fw },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    }) : [];
    const embolseAnualPorFincaMap = new Map(embolseAnualPorFincaRows.map((r) => [r.fincaId, Number(r.total)]));

    const salidasAnualPorFincaRows = semanaIdsMaduras.length > 0 ? await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaEmbolseId: { [Op.in]: semanaIdsMaduras }, ...fw },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    }) : [];
    const salidasAnualPorFincaMap = new Map(salidasAnualPorFincaRows.map((r) => [r.fincaId, Number(r.total)]));

    // Lista de fincas seleccionables en el dashboard: se basa en el scope
    // completo del usuario (no en la elección puntual de `fw`), para que
    // pueda elegir entre cualquiera de SUS fincas asignadas.
    const fwScope = fincaWhere(fincaIdsPermitidas, fincaIdsPermitidas !== null);

    const fincasConCajas = await ProduccionSemanal.findAll({
      where: { semanaId: ultimaSemana.id, ...fwScope },
      attributes: ['fincaId', [fn('SUM', col('cajas_20kg')), 'totalCajas']],
      group: ['fincaId'],
      raw: true,
    });
    const fincaCajasMap = new Map(fincasConCajas.map((r) => [r.fincaId, Number(r.totalCajas)]));

    const fincasRecusados = await RacimoMovimiento.findAll({
      where: { tipo: 'RECUSE', semanaRegistroId: ultimaSemana.id, ...fwScope },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    });
    const fincaRecusadosMap = new Map(fincasRecusados.map((r) => [r.fincaId, Number(r.total)]));

    const fincasProcesados = await RacimoMovimiento.findAll({
      where: { tipo: 'PROCESADO', semanaRegistroId: ultimaSemana.id, ...fwScope },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    });
    const fincaProcesadosMap = new Map(fincasProcesados.map((r) => [r.fincaId, Number(r.total)]));

    // Repicados de la misma semana de registro (mismo criterio que recusados y procesados).
    const fincasRepicados = await RacimoMovimiento.findAll({
      where: { tipo: 'REPIQUE', semanaRegistroId: ultimaSemana.id, ...fwScope },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    });
    const fincaRepicadosMap = new Map(fincasRepicados.map((r) => [r.fincaId, Number(r.total)]));

    // Embolses de la semana (racimos embolsados con cinta de esa semana).
    const fincasEmbolsados = await RacimoMovimiento.findAll({
      where: { tipo: 'EMBOLSE', semanaEmbolseId: ultimaSemana.id, ...fwScope },
      attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
      group: ['fincaId'],
      raw: true,
    });
    const fincaEmbolsadosMap = new Map(fincasEmbolsados.map((r) => [r.fincaId, Number(r.total)]));

    // Solo para el `ratio` de fincasActivas de abajo (8-12 semanas) — NO se
    // usa para `recusados`/`procesados`/`aprovechamientoPct`, que siguen
    // usando los mapas de arriba sin filtrar por edad.
    const fincasCortesRatioRows = await RacimoMovimiento.findAll({
      where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaRegistroId: ultimaSemana.id, ...fwScope },
      attributes: ['semanaEmbolseId', 'semanaRegistroId', 'fincaId', 'cantidad'],
      raw: true,
    });
    const fincaCortesRatioMap = sumarRacimosParaRatio(fincasCortesRatioRows, fechaInicioPorSemanaId, (r) => r.fincaId);

    // Todas las fincas del alcance del usuario (activas, internas Y
    // externas), no solo las que tengan cajas/recusados/procesados en
    // `ultimaSemana` — si no, una finca sin movimiento esa semana puntual
    // desaparecía por completo del selector. Ya se calculó arriba como
    // `fincasEnAlcance`, no hace falta repetir la consulta.
    const fincas = fincasEnAlcance;

    // Ranking semana vs. semana anterior (variación %) — usa la MISMA semana
    // de referencia que las tarjetas de arriba (`ultimaSemana`: la elegida
    // por `semanaUuid`, o la más reciente por defecto), comparada contra la
    // semana inmediatamente anterior. A diferencia del ranking anual, va por
    // finca+semana puntual, no acumulado del año.
    const semanaAnteriorArr = await semanaRepository.findUltimasN(ultimaSemana.id, 2);
    const semanaAnterior = semanaAnteriorArr.length === 2 ? semanaAnteriorArr[0] : null;

    async function metricasPorFincaEnSemana(semanaId) {
      if (!semanaId) return { cajas: new Map(), cortes: new Map(), embolsado: new Map(), salidas: new Map() };
      const [cajasRows, cortesRows, embRows, salRows] = await Promise.all([
        ProduccionSemanal.findAll({
          where: { semanaId, ...fwScope },
          attributes: ['fincaId', [fn('SUM', col('cajas_20kg')), 'total']],
          group: ['fincaId'],
          raw: true,
        }),
        // Sin agrupar: hace falta semanaEmbolseId por fila para filtrar por
        // edad (8-12 semanas) antes de sumar — este mapa solo alimenta el
        // ratio del ranking semanal.
        RacimoMovimiento.findAll({
          where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaRegistroId: semanaId, ...fwScope },
          attributes: ['semanaEmbolseId', 'semanaRegistroId', 'fincaId', 'cantidad'],
          raw: true,
        }),
        RacimoMovimiento.findAll({
          where: { tipo: 'EMBOLSE', semanaEmbolseId: semanaId, ...fwScope },
          attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
          group: ['fincaId'],
          raw: true,
        }),
        RacimoMovimiento.findAll({
          where: { tipo: { [Op.in]: ['RECUSE', 'PROCESADO'] }, semanaEmbolseId: semanaId, ...fwScope },
          attributes: ['fincaId', [fn('SUM', col('cantidad')), 'total']],
          group: ['fincaId'],
          raw: true,
        }),
      ]);
      return {
        cajas: new Map(cajasRows.map((r) => [r.fincaId, Number(r.total)])),
        cortes: sumarRacimosParaRatio(cortesRows, fechaInicioPorSemanaId, (r) => r.fincaId),
        embolsado: new Map(embRows.map((r) => [r.fincaId, Number(r.total)])),
        salidas: new Map(salRows.map((r) => [r.fincaId, Number(r.total)])),
      };
    }

    // null = sin base de comparación (semana anterior en 0 o sin semana
    // anterior) — a propósito distinto de "0%", que sí sería un dato real.
    function variacionPct(actual, anterior) {
      if (anterior === null || anterior === undefined || anterior === 0) return null;
      return Math.round(((actual - anterior) / anterior) * 10000) / 100;
    }

    const [metricasActual, metricasAnterior] = await Promise.all([
      metricasPorFincaEnSemana(ultimaSemana.id),
      metricasPorFincaEnSemana(semanaAnterior?.id),
    ]);

    const idsInternasFiltradasSet = new Set(fincaIdsInternasFiltradas);
    const rankingSemanal = {
      semana: { uuid: ultimaSemana.uuid, codigo: ultimaSemana.codigo },
      semanaAnterior: semanaAnterior ? { uuid: semanaAnterior.uuid, codigo: semanaAnterior.codigo } : null,
      fincas: fincasEnAlcance
        .filter((f) => idsInternasFiltradasSet.has(f.id))
        .map((f) => {
          const cajasAct = metricasActual.cajas.get(f.id) || 0;
          const cajasAnt = metricasAnterior.cajas.get(f.id) || 0;
          const cortesAct = metricasActual.cortes.get(f.id) || 0;
          const cortesAnt = metricasAnterior.cortes.get(f.id) || 0;
          const embAct = metricasActual.embolsado.get(f.id) || 0;
          const embAnt = metricasAnterior.embolsado.get(f.id) || 0;
          const salAct = metricasActual.salidas.get(f.id) || 0;
          const salAnt = metricasAnterior.salidas.get(f.id) || 0;
          const ratioAct = cortesAct > 0 ? Math.round((cajasAct / cortesAct) * 100) / 100 : null;
          const ratioAnt = cortesAnt > 0 ? Math.round((cajasAnt / cortesAnt) * 100) / 100 : null;
          const aproAct = embAct > 0 ? Math.round((salAct / embAct) * 10000) / 100 : null;
          const aproAnt = embAnt > 0 ? Math.round((salAnt / embAnt) * 10000) / 100 : null;
          return {
            fincaId: f.id,
            codigo: f.codigo,
            nombre: f.nombre,
            cajas: { actual: cajasAct, anterior: cajasAnt, variacionPct: variacionPct(cajasAct, cajasAnt) },
            ratio: { actual: ratioAct, anterior: ratioAnt, variacionPct: variacionPct(ratioAct, ratioAnt) },
            aprovechamiento: { actual: aproAct, anterior: aproAnt, variacionPct: variacionPct(aproAct, aproAnt) },
          };
        }),
    };

    const fincasActivas = fincas.map((f) => {
      const cajasFinca = fincaCajasMap.get(f.id) || 0;
      const recusados = fincaRecusadosMap.get(f.id) || 0;
      const procesados = fincaProcesadosMap.get(f.id) || 0;
      const totalCortes = recusados + procesados;
      // Solo para el ratio (8-12 semanas de edad) — `aprovechamientoPct`
      // sigue usando `totalCortes` sin filtrar por edad, a propósito.
      const cortesParaRatio = fincaCortesRatioMap.get(f.id) || 0;
      return {
        id: f.id,
        codigo: f.codigo,
        nombre: f.nombre,
        // Fincas externas: tienen cajas reales pero nunca racimos (ver
        // comentario más arriba) — el frontend las puede marcar aparte para
        // dejar claro que no entran en el ratio/gráficos generales.
        esExterna: !!f.esExterna,
        seleccionada: fincaIds.length === 0 || fincaIds.includes(f.id),
        cajas: cajasFinca,
        embolsados: fincaEmbolsadosMap.get(f.id) || 0,
        repicados: fincaRepicadosMap.get(f.id) || 0,
        recusados,
        procesados,
        ratio: cortesParaRatio > 0 ? Math.round((cajasFinca / cortesParaRatio) * 100) / 100 : 0,
        aprovechamientoPct: totalCortes > 0 ? Math.round((procesados / totalCortes) * 10000) / 100 : 0,
      };
    }).sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));

    const hoy = new Date();
    const ratioAnual = semanasAnio.map((semana) => {
      const cajasSemTotal = cajasAnualMap.get(semana.id) || 0;
      const cajasSemRatio = cajasAnualMapRatio.get(semana.id) || 0;
      const cortesSem = cortesAnualMap.get(semana.id) || 0;
      const esFutura = new Date(semana.fechaInicio) > hoy;
      return {
        numeroSemana: semana.numeroSemana,
        semanaCodigo: semana.codigo,
        // Total real, sin cruzar con racimos — para la gráfica "Cajas
        // Producidas" (misma cifra que la tarjeta de arriba).
        cajas: esFutura || cajasSemTotal === 0 ? null : cajasSemTotal,
        // Fincas externas (aparte) y la suma de propias + externas.
        cajasExternas: esFutura || !cajasExternasPorSemana.get(semana.id) ? null : cajasExternasPorSemana.get(semana.id),
        cajasTotal: esFutura || cajasSemTotal + (cajasExternasPorSemana.get(semana.id) || 0) === 0 ? null : cajasSemTotal + (cajasExternasPorSemana.get(semana.id) || 0),
        racimosCortados: esFutura || cortesSem === 0 ? null : cortesSem,
        // El ratio sí cruza cajas y racimos por finca (cajasSemRatio, no
        // cajasSemTotal) — sin racimos cortados no está definido (no es
        // "0", es que falta cargar el corte de esa semana).
        ratio: esFutura || cortesSem === 0 ? null : Math.round((cajasSemRatio / cortesSem) * 100) / 100,
      };
    });

    const embolseAnual = semanasAnio.map((semana) => {
      const embSem = embolseAnualMap.get(semana.id) || 0;
      const esFutura = new Date(semana.fechaInicio) > hoy;
      const sinDatos = embSem === 0;
      return {
        numeroSemana: semana.numeroSemana,
        semanaCodigo: semana.codigo,
        embolse: esFutura || sinDatos ? null : embSem,
      };
    });

    // Hectáreas en producción por semana y lo que se produce por cada una (embolses y cajas por hectárea). Las semanas
    // futuras y las que no tienen área registrada quedan en null (no es "0", es que falta el dato).
    const hectareasMap = await hectareasPorSemana(fincaIdsInternasFiltradas, semanasAnio);
    const hectareasAnual = semanasAnio.map((semana) => {
      const ha = hectareasMap.get(semana.id) || 0;
      const esFutura = new Date(semana.fechaInicio) > hoy;
      const valido = !esFutura && ha > 0;
      const emb = embolseAnualMap.get(semana.id) || 0;
      const cajas = cajasAnualMap.get(semana.id) || 0;
      const redondear2 = (n) => Math.round(n * 100) / 100;
      return {
        numeroSemana: semana.numeroSemana,
        semanaCodigo: semana.codigo,
        hectareas: valido ? ha : null,
        embolsesPorHa: valido && emb > 0 ? redondear2(emb / ha) : null,
        cajasPorHa: valido && cajas > 0 ? redondear2(cajas / ha) : null,
      };
    });
    // Hectáreas de las externas en el año (dato anual): total de cajas de las externas ÷ cajas por hectárea global de las propias
    // en el año (Σ cajas propias ÷ promedio de hectáreas propias de las semanas transcurridas con área).
    const hectareasExternasAnio = (() => {
      let cajasExt = 0;
      let cajasProp = 0;
      const has = [];
      for (const semana of semanasAnio) {
        const ext = cajasExternasPorSemana.get(semana.id) || 0;
        const ha = hectareasMap.get(semana.id) || 0;
        if (!ha || new Date(semana.fechaInicio) > hoy) continue;
        cajasExt += ext;
        cajasProp += cajasAnualMap.get(semana.id) || 0;
        has.push(ha);
      }
      if (!cajasExt || !cajasProp || !has.length) return null;
      const haProm = has.reduce((t, v) => t + v, 0) / has.length;
      return Math.round((cajasExt / (cajasProp / haProm)) * 100) / 100;
    })();
    // Para graficar, las externas llevan un mismo valor en las semanas en que sacaron cajas: sus hectáreas estimadas SOLO con esas
    // semanas (Σ cajas externas ÷ (Σ cajas propias ÷ promedio de hectáreas propias) en esas mismas semanas), sin repartirlas en
    // todo el año. El dato anual (hectareasExternasAnio) sí reparte en el año. Total = propias de la semana + ese valor.
    const hectareasExternasPeriodo = (() => {
      let ext = 0;
      let prop = 0;
      let sumaHa = 0;
      let n = 0;
      for (const semana of semanasAnio) {
        const e = cajasExternasPorSemana.get(semana.id) || 0;
        const ha = hectareasMap.get(semana.id) || 0;
        if (!e || !ha || new Date(semana.fechaInicio) > hoy) continue;
        ext += e;
        prop += cajasAnualMap.get(semana.id) || 0;
        sumaHa += ha;
        n += 1;
      }
      return n && prop ? Math.round((ext / (prop / (sumaHa / n))) * 100) / 100 : null;
    })();
    semanasAnio.forEach((semana, i) => {
      const h = hectareasAnual[i];
      const sacoCajas = (cajasExternasPorSemana.get(semana.id) || 0) > 0;
      h.hectareasExternas = h.hectareas != null && hectareasExternasPeriodo != null && sacoCajas ? hectareasExternasPeriodo : null;
      h.hectareasTotal = h.hectareas != null ? Math.round((h.hectareas + (h.hectareasExternas || 0)) * 100) / 100 : null;
    });

    // Ranking de fincas del AÑO seleccionado (no de una semana puntual, a
    // diferencia de `fincasActivas`) — uno para Cajas/Ratio (cruzando cajas
    // y racimos por finca+semana, mismo criterio que el ratio del gráfico) y
    // otro para Aprovechamiento (embolsado vs. salidas por finca). Las
    // fincas externas quedan afuera de los tres, igual que en los gráficos.
    const fincaCajasAnualTotal = new Map();
    const fincaCortesAnualTotal = new Map();
    for (const semanaId of todasSemanaIds) {
      const cajasFincas = cajasPorSemanaYFinca.get(semanaId) || new Map();
      const cortesFincas = cortesPorSemanaYFinca.get(semanaId) || new Map();
      for (const [fincaId, cantidad] of cajasFincas) {
        if (!cortesFincas.has(fincaId)) continue;
        fincaCajasAnualTotal.set(fincaId, (fincaCajasAnualTotal.get(fincaId) || 0) + cantidad);
      }
      for (const [fincaId, cantidad] of cortesFincas) {
        if (!cajasFincas.has(fincaId)) continue;
        fincaCortesAnualTotal.set(fincaId, (fincaCortesAnualTotal.get(fincaId) || 0) + cantidad);
      }
    }

    // Respeta la selección de varias fincas (`query.fincas`) igual que el
    // gráfico — antes listaba siempre TODAS las fincas del alcance del
    // usuario acá, sin importar el filtro de finca(s) elegido.
    // Cajas por hectárea del año por finca: cajas de las semanas transcurridas ÷ promedio de sus hectáreas en producción.
    const semanasTranscurridas = semanasAnio.filter((s) => new Date(s.fechaInicio) <= hoy);
    const haFincaSemana = await hectareasPorFincaYSemana([...idsInternasFiltradasSet], semanasTranscurridas);
    // Promedio de hectáreas de la finca sobre las MISMAS semanas que el promedio de la gráfica de Hectáreas (semanas transcurridas
    // con área en la selección), contando 0 las semanas sin área: así Σ cajas ÷ Σ hectáreas de las fincas = cajas ÷ promedio
    // de hectáreas de la gráfica.
    const semanasConAreaSel = semanasTranscurridas.filter((x) => (hectareasMap.get(x.id) || 0) > 0);
    // Cajas por semestre: 1.º = semanas 1–26, 2.º = semana 27 en adelante (semanas transcurridas del año).
    const cajasSemestresDe = (cajasDeSemana) => {
      let s1 = 0;
      let s2 = 0;
      for (const x of semanasTranscurridas) {
        const c = Number(cajasDeSemana(x.id)) || 0;
        if (x.numeroSemana <= 26) s1 += c;
        else s2 += c;
      }
      return { cajasSemestre1: s1, cajasSemestre2: s2 };
    };
    const cajasPorHaAnioDe = (fincaId) => {
      const has = semanasConAreaSel.map((s) => haFincaSemana.get(fincaId)?.get(s.id) || 0);
      if (!has.length || !has.some((v) => v > 0)) return null;
      const cajas = semanasTranscurridas.reduce((t, s) => t + (cajasPorSemanaYFinca.get(s.id)?.get(fincaId) || 0), 0);
      return Math.round((cajas / (has.reduce((t, v) => t + v, 0) / has.length)) * 100) / 100;
    };
    // Hectáreas por finca (tabla de Reportes → Hectáreas): propias con su área real (promedio del año y última semana);
    // externas estimadas con la misma regla de tres que la línea del gráfico, con las semanas en que cada una tiene cajas.
    const rankingHectareas = await (async () => {
      const ultima = semanasTranscurridas.at(-1);
      const semanasConArea = semanasTranscurridas.filter((x) => (hectareasMap.get(x.id) || 0) > 0);
      const filas = fincasEnAlcance
        .filter((f) => idsInternasFiltradasSet.has(f.id))
        .map((f) => {
          // Promedio sobre las MISMAS semanas que el promedio del gráfico (semanas transcurridas con área en la selección), contando
          // 0 las semanas en que la finca no tuvo área: así la suma de las propias da el promedio anual del gráfico.
          const has = semanasConArea.map((s) => haFincaSemana.get(f.id)?.get(s.id) || 0);
          const suma = has.reduce((t, v) => t + v, 0);
          return {
            fincaId: f.id,
            codigo: f.codigo,
            nombre: f.nombre,
            externa: false,
            hectareas: has.length && suma > 0 ? Math.round((suma / has.length) * 100) / 100 : null,
            hectareasUltimaSemana: ultima ? Math.round((haFincaSemana.get(f.id)?.get(ultima.id) || 0) * 100) / 100 || null : null,
          };
        });
      if (idsExternasFiltradas.length && semanasTranscurridas.length) {
        const prod = await ProduccionSemanal.findAll({
          where: { semanaId: { [Op.in]: semanasTranscurridas.map((x) => x.id) }, fincaId: { [Op.in]: idsExternasFiltradas } },
          attributes: ['fincaId', 'semanaId', [fn('SUM', col('cajas_20kg')), 'total']],
          group: ['fincaId', 'semanaId'],
          raw: true,
        });
        const externas = await Finca.findAll({ where: { id: { [Op.in]: idsExternasFiltradas } }, attributes: ['id', 'codigo', 'nombre'] });
        // Cajas por hectárea global de las propias en el año (mismas semanas que el promedio del gráfico).
        const cajasPropAnio = semanasConArea.reduce((t, x) => t + (cajasAnualMap.get(x.id) || 0), 0);
        const haPropProm = semanasConArea.length ? semanasConArea.reduce((t, x) => t + (hectareasMap.get(x.id) || 0), 0) / semanasConArea.length : 0;
        const cajasPorHaGlobal = haPropProm > 0 ? cajasPropAnio / haPropProm : 0;
        for (const f of externas) {
          const filasF = prod.filter((p) => p.fincaId === f.id && Number(p.total) > 0);
          const cajasExt = filasF.reduce((t, x) => t + Number(x.total), 0);
          const est = cajasExt && cajasPorHaGlobal ? cajasExt / cajasPorHaGlobal : null;
          filas.push({ fincaId: f.id, codigo: f.codigo, nombre: f.nombre, externa: true, hectareas: est == null ? null : Math.round(est * 100) / 100, hectareasUltimaSemana: null, cajas: cajasExt, semanas: filasF.length, cajasPorHaGlobal: Math.round(cajasPorHaGlobal) });
        }
      }
      return filas.filter((f) => f.hectareas != null).sort((a, b) => b.hectareas - a.hectareas);
    })();

    const rankingCajasRatio = fincasEnAlcance
      .filter((f) => idsInternasFiltradasSet.has(f.id))
      .map((f) => {
        const cajasFinca = fincaCajasAnualTotal.get(f.id) || 0;
        const cortesFinca = fincaCortesAnualTotal.get(f.id) || 0;
        const sem = cajasSemestresDe((sid) => cajasPorSemanaYFinca.get(sid)?.get(f.id) || 0);
        return {
          fincaId: f.id,
          codigo: f.codigo,
          nombre: f.nombre,
          // Cajas producidas reales del año (todas las semanas, igual que la gráfica). El ratio usa solo las semanas en que la
          // finca tiene cajas Y racimos cortados (cajasRatio).
          cajas: sem.cajasSemestre1 + sem.cajasSemestre2,
          cajasRatio: cajasFinca,
          ratio: cortesFinca > 0 ? Math.round((cajasFinca / cortesFinca) * 100) / 100 : null,
          cajasPorHaAnio: cajasPorHaAnioDe(f.id),
          ...sem,
        };
      });

    // Fincas externas en el ranking de cajas (Reportes → Cajas producidas): cajas del año y de la semana actual/anterior. Sin
    // ratio ni cajas por hectárea (no registran racimos ni área); el ranking de Ratio las excluye solo (ratio null).
    if (idsExternasFiltradas.length) {
      const semanaIdsAnio = semanasAnio.filter((x) => new Date(x.fechaInicio) <= hoy).map((x) => x.id);
      const filasExt = semanaIdsAnio.length
        ? await ProduccionSemanal.findAll({
            where: { semanaId: { [Op.in]: semanaIdsAnio }, fincaId: { [Op.in]: idsExternasFiltradas } },
            attributes: ['fincaId', 'semanaId', [fn('SUM', col('cajas_20kg')), 'total']],
            group: ['fincaId', 'semanaId'],
            raw: true,
          })
        : [];
      const externas = await Finca.findAll({ where: { id: { [Op.in]: idsExternasFiltradas } }, attributes: ['id', 'codigo', 'nombre'] });
      for (const f of externas) {
        const deF = filasExt.filter((x) => x.fincaId === f.id);
        const total = deF.reduce((t, x) => t + Number(x.total || 0), 0);
        if (!total) continue;
        const enSemana = (sid) => (sid ? Number(deF.find((x) => x.semanaId === sid)?.total || 0) : 0);
        rankingCajasRatio.push({
          fincaId: f.id,
          codigo: f.codigo,
          nombre: f.nombre,
          externa: true,
          cajas: total,
          ratio: null,
          cajasPorHaAnio: null,
          ...cajasSemestresDe((sid) => deF.find((x) => x.semanaId === sid)?.total || 0),
        });
        const act = enSemana(ultimaSemana.id);
        const ant = enSemana(semanaAnterior?.id);
        rankingSemanal.fincas.push({
          fincaId: f.id,
          codigo: f.codigo,
          nombre: f.nombre,
          externa: true,
          cajas: { actual: act, anterior: ant, variacionPct: variacionPct(act, ant) },
          ratio: { actual: null, anterior: null, variacionPct: null },
          aprovechamiento: { actual: null, anterior: null, variacionPct: null },
        });
      }
    }

    const rankingAprovechamiento = fincasEnAlcance
      .filter((f) => idsInternasFiltradasSet.has(f.id))
      .map((f) => {
        const embFinca = embolseAnualPorFincaMap.get(f.id) || 0;
        const salFinca = salidasAnualPorFincaMap.get(f.id) || 0;
        return {
          fincaId: f.id,
          codigo: f.codigo,
          nombre: f.nombre,
          aprovechamiento: embFinca > 0 ? Math.round((salFinca / embFinca) * 10000) / 100 : null,
          // Base del porcentaje, para el aprovechamiento global del ranking (Σ salidas ÷ Σ embolsados).
          embolsados: embFinca,
          salidas: salFinca,
        };
      });

    const aprovechamientoAnual = semanasAnio.map((semana) => {
      const embSem = embolseAnualMap.get(semana.id) || 0;
      const salSem = salidasAnualMap.get(semana.id) || 0;
      const esFutura = new Date(semana.fechaInicio) > hoy;
      const pct = embSem > 0 ? Math.round((salSem / embSem) * 10000) / 100 : null;
      return {
        numeroSemana: semana.numeroSemana,
        semanaCodigo: semana.codigo,
        // Solo cintas con 12+ semanas de edad (ver esCintaMadura).
        aprovechamiento: esFutura || pct === null || !esCintaMadura(semana) ? null : pct,
      };
    });

    return {
      fincasActivas,
      ultimaSemana: {
        uuid: ultimaSemana.uuid,
        codigo: ultimaSemana.codigo,
        anio: ultimaSemana.anio,
        numeroSemana: ultimaSemana.numeroSemana,
      },
      primeraSemanaEmbolse: primeraSemanaEmbolse ? {
        numeroSemana: primeraSemanaEmbolse.numeroSemana,
        codigo: primeraSemanaEmbolse.codigo,
      } : null,
      cajasProducidas,
      cajasExternas,
      racimosCortados,
      ratio,
      cohortes,
      semanasRegistro,
      ratioAnual,
      embolseAnual,
      hectareasAnual,
      hectareasExternasAnio,
      rankingHectareas,
      // Cajas por hectárea global de las propias en el año = cajas propias de las semanas con área ÷ promedio de hectáreas de
      // la gráfica de Hectáreas (mismas semanas). Es el dato de la fila Total del ranking de Cajas producidas.
      cajasPorHaGlobal: (() => {
        const sem = semanasAnio.filter((x) => new Date(x.fechaInicio) <= hoy && (hectareasMap.get(x.id) || 0) > 0);
        if (!sem.length) return null;
        const cajas = sem.reduce((t, x) => t + (cajasAnualMap.get(x.id) || 0), 0);
        const ha = sem.reduce((t, x) => t + (hectareasMap.get(x.id) || 0), 0) / sem.length;
        return ha > 0 ? Math.round((cajas / ha) * 100) / 100 : null;
      })(),
      aprovechamientoAnual,
      rankingCajasRatio,
      rankingAprovechamiento,
      rankingSemanal,
      anioSeleccionado: anioActual,
      aniosDisponibles,
    };
  },
};

export default dashboardService;

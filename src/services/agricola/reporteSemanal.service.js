import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import {
  Finca,
  Semana,
  AspersionProgramacion,
  MezclaVersion,
  MezclaComponente,
  Articulo,
} from '../../database/associations.js';
import { evaluacionRepository } from '../../repositories/agricola/evaluacion.repository.js';
import { adjuntarValoresPorHoja, calcularIndicadorHoja } from './sumaBrutaTotal.js';

// Reporte semanal por finca para Excel (Power Query): una fila por finca y semana con
//  - SB_H3 y SB_H5: indicador de Suma Bruta de la hoja 3 y 5 (misma fórmula que el gráfico, calcularIndicadorHoja);
//  - YLI y YLS: promedio de las evaluaciones de Infección de la semana;
//  - Precipitación: suma de los mm de la semana, eligiendo el dato de CADA DÍA en este orden: 1) la estación meteorológica
//    conectada a la finca (WeatherLink; Open-Meteo no cuenta), 2) el analista (tabla Clima, ingreso manual en la app
//    móvil), 3) lo que registra la finca (Precipitación diaria);
//  - Insumo principal y secundario: los de la mezcla de las aspersiones EJECUTADAS en la semana (receta activa).
// Filtros por query: anio, semana (número o código), desde / hasta (código de semana), finca (nombres o uuids).

const redondear = (n) => (n === null || n === undefined || Number.isNaN(n) ? null : Number(Number(n).toFixed(2)));

// Acepta «21», «S21», «S21-2026» → { numero, anio? }.
const parsearSemana = (valor) => {
  const m = String(valor).trim().toUpperCase().match(/^S?(\d{1,2})(?:-(\d{4}))?$/);
  return m ? { numero: Number(m[1]), anio: m[2] ? Number(m[2]) : null } : null;
};

const resolverSemanas = async (query) => {
  const where = {};
  const anio = query.anio ? Number(query.anio) : null;
  if (query.semana) {
    const lista = String(query.semana).split(',').map(parsearSemana).filter(Boolean);
    where[Op.or] = lista.map((s) => ({ numeroSemana: s.numero, anio: s.anio || anio || new Date().getFullYear() }));
  } else {
    if (anio) where.anio = anio;
    const desde = query.desde ? parsearSemana(query.desde) : null;
    const hasta = query.hasta ? parsearSemana(query.hasta) : null;
    const rango = [];
    if (desde) {
      const s = await Semana.findOne({ where: { numeroSemana: desde.numero, anio: desde.anio || anio || new Date().getFullYear() } });
      if (s) rango.push({ fechaInicio: { [Op.gte]: s.fechaInicio } });
    }
    if (hasta) {
      const s = await Semana.findOne({ where: { numeroSemana: hasta.numero, anio: hasta.anio || anio || new Date().getFullYear() } });
      if (s) rango.push({ fechaInicio: { [Op.lte]: s.fechaInicio } });
    }
    if (rango.length) where[Op.and] = rango;
    // Sin ningún filtro: el año actual.
    if (!anio && !desde && !hasta) where.anio = new Date().getFullYear();
  }
  // Solo semanas ya iniciadas.
  const hoy = new Date().toISOString().slice(0, 10);
  return Semana.findAll({ where: { ...where, fechaInicio: { [Op.lte]: hoy } }, order: [['fechaInicio', 'ASC']] });
};

const resolverFincas = async (query) => {
  if (!query.finca) return null;
  const valores = String(query.finca).split(',').map((v) => v.trim()).filter(Boolean);
  const uuids = valores.filter((v) => /^[0-9a-f-]{36}$/i.test(v));
  const nombres = valores.filter((v) => !uuids.includes(v));
  const or = [];
  if (uuids.length) or.push({ uuid: uuids });
  nombres.forEach((n) => or.push({ nombre: { [Op.like]: n } }));
  const fincas = await Finca.findAll({ where: { [Op.or]: or }, attributes: ['id'] });
  return fincas.map((f) => f.id);
};

const COLUMNAS = ['Finca', 'Semana', 'SB_H3', 'SB_H5', 'YLI', 'YLS', 'Precipitacion', 'InsumoPrincipal', 'InsumoSecundario'];

export const reporteSemanalService = {
  COLUMNAS,

  async filas(query) {
    const semanas = await resolverSemanas(query);
    if (!semanas.length) return [];
    const fincaIds = await resolverFincas(query);
    if (fincaIds && !fincaIds.length) return [];

    const semanaIds = semanas.map((s) => s.id);
    const desde = semanas[0].fechaInicio;
    const hasta = semanas.reduce((max, s) => (s.fechaFin > max ? s.fechaFin : max), semanas[0].fechaFin);
    const semanaDeFecha = (fecha) => semanas.find((s) => fecha >= s.fechaInicio && fecha <= s.fechaFin) || null;

    const filas = new Map();
    const fila = (finca, semana) => {
      const clave = `${finca.id}|${semana.id}`;
      if (!filas.has(clave)) {
        filas.set(clave, {
          fincaNombre: finca.nombre,
          semana,
          plantasSb: [],
          sumaYli: 0,
          sumaYls: 0,
          nInfeccion: 0,
          mm: null,
          principales: new Set(),
          secundarios: new Set(),
        });
      }
      return filas.get(clave);
    };

    // Evaluaciones (Suma Bruta e Infección) de las semanas pedidas.
    const evaluaciones = (
      await Promise.all(semanaIds.map((semanaId) => evaluacionRepository.findAllPorSemana({ fincaIds: fincaIds || undefined, semanaId })))
    ).flat();
    const conSuma = evaluaciones.filter((ev) => ev.sumaBruta && ev.semana && ev.planta?.lote?.finca);
    const hidratadas = await adjuntarValoresPorHoja(conSuma.map((ev) => ev.sumaBruta));
    conSuma.forEach((ev, i) => fila(ev.planta.lote.finca, ev.semana).plantasSb.push(hidratadas[i]));
    evaluaciones
      .filter((ev) => ev.infeccion && ev.semana && ev.planta?.lote?.finca)
      .forEach((ev) => {
        const f = fila(ev.planta.lote.finca, ev.semana);
        f.sumaYli += Number(ev.infeccion.yli) || 0;
        f.sumaYls += Number(ev.infeccion.yls) || 0;
        f.nInfeccion += 1;
      });

    // Precipitación por día con prioridad: estación conectada > analista (Clima) > finca (Precipitación diaria).
    const fincasFiltro = fincaIds ? await Finca.findAll({ where: { id: fincaIds }, attributes: ['uuid'] }) : null;
    const filtroUuid = (col) => (fincasFiltro ? `AND ${col} IN (:fincaUuids)` : '');
    const repl = { desde, hasta, fincaUuids: fincasFiltro ? fincasFiltro.map((f) => f.uuid).concat('') : [] };
    const consultar = (sql) => sequelize.query(sql, { replacements: repl, type: QueryTypes.SELECT });
    const [deEstacion, deAnalista, deFinca] = await Promise.all([
      // Estación (WeatherLink) asignada y activa; Open-Meteo está en otra tabla y no entra.
      consultar(`SELECT f.uuid AS fincaUuid, DATE_FORMAT(d.fecha, '%Y-%m-%d') AS fecha, d.mm
                   FROM estacion_meteorologica_fincas a
                   JOIN estaciones_meteorologicas e ON e.id = a.estacion_id AND e.deleted_at IS NULL AND e.estado = 1
                   JOIN fincas f ON f.id = a.finca_id AND f.deleted_at IS NULL
                   JOIN estacion_clima_diaria d ON d.estacion = a.estacion_id AND d.mm IS NOT NULL
                  WHERE d.fecha BETWEEN :desde AND :hasta ${filtroUuid('f.uuid')}`),
      // Analista: lo ingresado en Clima (las filas que creó sola la estación ya están cubiertas arriba).
      consultar(`SELECT c.finca_uuid AS fincaUuid, DATE_FORMAT(c.fecha, '%Y-%m-%d') AS fecha, c.mm
                   FROM clima c
                  WHERE c.fecha BETWEEN :desde AND :hasta
                    AND (c.usuario_nombre IS NULL OR c.usuario_nombre <> 'Estación meteorológica') ${filtroUuid('c.finca_uuid')}`),
      // Finca: Precipitación diaria.
      consultar(`SELECT p.finca_uuid AS fincaUuid, DATE_FORMAT(p.fecha, '%Y-%m-%d') AS fecha, p.mm
                   FROM precipitacion_diaria p
                  WHERE p.fecha BETWEEN :desde AND :hasta ${filtroUuid('p.finca_uuid')}`),
    ]);
    // finca|fecha -> mm; cada fuente solo llena los días que la anterior no tiene.
    const porDia = new Map();
    for (const fuente of [deEstacion, deAnalista, deFinca]) {
      for (const r of fuente) {
        const clave = `${r.fincaUuid}|${r.fecha}`;
        if (!porDia.has(clave) && r.mm !== null && r.mm !== undefined) porDia.set(clave, Number(r.mm));
      }
    }
    const uuidsLluvia = [...new Set([...porDia.keys()].map((k) => k.split('|')[0]))];
    const fincasLluvia = new Map(
      (uuidsLluvia.length ? await Finca.findAll({ where: { uuid: uuidsLluvia }, attributes: ['id', 'uuid', 'nombre'] }) : []).map((f) => [f.uuid, f]),
    );
    for (const [clave, mm] of porDia) {
      const [fincaUuid, fecha] = clave.split('|');
      const semana = semanaDeFecha(fecha);
      const finca = fincasLluvia.get(fincaUuid);
      if (!semana || !finca) continue;
      const f = fila(finca, semana);
      f.mm = (f.mm || 0) + mm;
    }

    // Aspersiones ejecutadas en la semana: insumo principal y secundarios de la receta activa de su mezcla.
    const aspersiones = await AspersionProgramacion.findAll({
      where: {
        estado: 'EJECUTADA',
        [Op.or]: [
          { fechaEjecucion: { [Op.between]: [desde, hasta] } },
          { fechaEjecucion: null, fecha: { [Op.between]: [desde, hasta] } },
        ],
        ...(fincaIds ? { fincaId: fincaIds } : {}),
      },
      include: [{ model: Finca, as: 'finca', attributes: ['id', 'nombre'] }],
    });
    const mezclaIds = [...new Set(aspersiones.map((a) => a.mezclaId).filter(Boolean))];
    const versiones = mezclaIds.length
      ? await MezclaVersion.findAll({
          where: { mezclaId: mezclaIds, activa: true },
          include: [
            {
              model: MezclaComponente,
              as: 'componentes',
              where: { [Op.or]: [{ esPrincipal: true }, { esSecundario: true }] },
              required: false,
              include: [{ model: Articulo, as: 'articulo', attributes: ['nombre'] }],
            },
          ],
        })
      : [];
    const insumosPorMezcla = new Map(
      versiones.map((v) => [
        v.mezclaId,
        {
          principales: (v.componentes || []).filter((c) => c.esPrincipal).map((c) => c.articulo?.nombre).filter(Boolean),
          secundarios: (v.componentes || []).filter((c) => c.esSecundario).map((c) => c.articulo?.nombre).filter(Boolean),
        },
      ]),
    );
    for (const a of aspersiones) {
      const semana = semanaDeFecha(a.fechaEjecucion || a.fecha);
      if (!semana || !a.finca) continue;
      const f = fila(a.finca, semana);
      const ins = insumosPorMezcla.get(a.mezclaId);
      ins?.principales.forEach((n) => f.principales.add(n));
      ins?.secundarios.forEach((n) => f.secundarios.add(n));
    }

    return [...filas.values()]
      .filter((f) => semanaIds.includes(f.semana.id))
      .sort((a, b) => a.semana.fechaInicio.localeCompare(b.semana.fechaInicio) || a.fincaNombre.localeCompare(b.fincaNombre))
      .map((f) => ({
        Finca: f.fincaNombre,
        Semana: f.semana.codigo,
        SB_H3: f.plantasSb.length ? calcularIndicadorHoja(f.plantasSb, 3) : null,
        SB_H5: f.plantasSb.length ? calcularIndicadorHoja(f.plantasSb, 5) : null,
        YLI: f.nInfeccion ? redondear(f.sumaYli / f.nInfeccion) : null,
        YLS: f.nInfeccion ? redondear(f.sumaYls / f.nInfeccion) : null,
        Precipitacion: redondear(f.mm),
        InsumoPrincipal: [...f.principales].join(' / ') || null,
        InsumoSecundario: [...f.secundarios].join(' / ') || null,
      }));
  },

  async csv(query) {
    const { default: XLSX } = await import('xlsx');
    const datos = await this.filas(query);
    const ws = XLSX.utils.json_to_sheet(datos, { header: COLUMNAS });
    // BOM para que Excel lea bien los acentos en UTF-8.
    return String.fromCharCode(0xfeff) + XLSX.utils.sheet_to_csv(ws);
  },
};

export default reporteSemanalService;

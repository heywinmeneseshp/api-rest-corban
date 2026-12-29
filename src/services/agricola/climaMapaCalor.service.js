import { QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { ApiError } from '../../utils/ApiError.js';
import { getFincaIdsPermitidas } from '../../utils/fincaScope.js';

// Mapa de calor de temperatura (Estación meteorológica → Cobertura).
// - fuente «openmeteo»: un punto por finca (dato diario de Open-Meteo de la finca).
// - fuente «estaciones»: un punto por estación (en la finca donde está).
// Devuelve, para el rango, el promedio / máximo / mínimo de cada punto y la serie diaria (promedio de los puntos).
const r1 = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 10) / 10);
const MAX_DIAS = 800;

export const climaMapaCalorService = {
  async mapaCalor({ desde, hasta, fuente = 'openmeteo', punto = null }, user) {
    if (!desde || !hasta || desde > hasta) throw ApiError.badRequest('Indica un rango de fechas válido');
    if ((new Date(hasta) - new Date(desde)) / 86400000 > MAX_DIAS) throw ApiError.badRequest('El rango no puede pasar de 800 días');
    const permitidas = getFincaIdsPermitidas(user);
    const filtroFinca = permitidas === null ? '' : permitidas.length ? 'AND f.id IN (:permitidas)' : 'AND 1 = 0';
    const rep = { desde, hasta, permitidas };

    let filas;
    if (fuente === 'estaciones') {
      // Coordenadas de cada estación: la finca asignada cuyo nombre coincide con la estación, si no la primera.
      filas = await sequelize.query(
        `SELECT e.id AS punto, e.nombre, ub.lat, ub.lng, d.fecha, d.temperatura AS prom, d.temperatura_maxima AS max, d.temperatura_minima AS min
           FROM estacion_clima_diaria d
           JOIN estaciones_meteorologicas e ON e.id = d.estacion AND e.deleted_at IS NULL
           JOIN (
             SELECT ef.estacion_id, f.latitud AS lat, f.longitud AS lng,
                    ROW_NUMBER() OVER (PARTITION BY ef.estacion_id ORDER BY (INSTR(UPPER(e2.nombre), UPPER(f.nombre)) > 0) DESC, ef.id) AS n
               FROM estacion_meteorologica_fincas ef
               JOIN estaciones_meteorologicas e2 ON e2.id = ef.estacion_id
               JOIN fincas f ON f.id = ef.finca_id AND f.deleted_at IS NULL AND f.latitud IS NOT NULL ${filtroFinca}
           ) ub ON ub.estacion_id = e.id AND ub.n = 1
          WHERE d.fecha BETWEEN :desde AND :hasta`,
        { replacements: rep, type: QueryTypes.SELECT },
      );
    } else {
      filas = await sequelize.query(
        `SELECT f.id AS punto, f.nombre, f.latitud AS lat, f.longitud AS lng, o.fecha, o.temperatura AS prom, o.temperatura_maxima AS max, o.temperatura_minima AS min
           FROM open_meteo_clima_diaria o
           JOIN fincas f ON f.id = o.finca_id AND f.deleted_at IS NULL AND f.estado = 1 AND f.es_externa = 0 AND f.latitud IS NOT NULL ${filtroFinca}
          WHERE o.fecha BETWEEN :desde AND :hasta`,
        { replacements: rep, type: QueryTypes.SELECT },
      );
    }

    const dia = (v) => (typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10));
    const puntos = new Map();
    const dias = new Map();
    const acumular = (obj, f) => {
      for (const k of ['prom', 'max', 'min']) {
        const v = f[k] === null ? null : Number(f[k]);
        if (v === null || Number.isNaN(v)) continue;
        obj[k].s += v;
        obj[k].n += 1;
        obj[k].hi = Math.max(obj[k].hi, v);
        obj[k].lo = Math.min(obj[k].lo, v);
      }
    };
    const nuevo = () => Object.fromEntries(['prom', 'max', 'min'].map((k) => [k, { s: 0, n: 0, hi: -Infinity, lo: Infinity }]));
    for (const f of filas) {
      if (!puntos.has(f.punto)) puntos.set(f.punto, { id: Number(f.punto), nombre: f.nombre, lat: Number(f.lat), lng: Number(f.lng), a: nuevo(), dias: new Set(), proms: [], amps: [] });
      const p = puntos.get(f.punto);
      acumular(p.a, f);
      p.dias.add(dia(f.fecha));
      if (f.prom !== null) p.proms.push(Number(f.prom));
      if (f.max !== null && f.min !== null) p.amps.push(Number(f.max) - Number(f.min));
      const d = dia(f.fecha);
      // Con `punto` la serie diaria es solo la de esa finca o estación.
      if (punto && Number(punto) !== Number(f.punto)) continue;
      if (!dias.has(d)) dias.set(d, nuevo());
      acumular(dias.get(d), f);
    }
    const media = (x) => (x.n ? r1(x.s / x.n) : null);
    return {
      fuente,
      desde,
      hasta,
      // Por punto: promedio del periodo de la temperatura media, de las máximas y de las mínimas, y los extremos absolutos.
      puntos: [...puntos.values()].map((p) => ({
        id: p.id,
        nombre: p.nombre,
        lat: p.lat,
        lng: p.lng,
        dias: p.dias.size,
        prom: media(p.a.prom),
        max: media(p.a.max),
        min: media(p.a.min),
        maxAbs: p.a.max.n ? r1(p.a.max.hi) : null,
        // Volatilidad: amplitud térmica diaria promedio (máx − mín de cada día) y desviación estándar de la temperatura media diaria.
        amplitud: p.amps.length ? r1(p.amps.reduce((x, y) => x + y, 0) / p.amps.length) : null,
        desv: p.proms.length > 1 ? r1(Math.sqrt(p.proms.reduce((x, v) => x + (v - p.proms.reduce((y, z) => y + z, 0) / p.proms.length) ** 2, 0) / (p.proms.length - 1))) : null,
        minAbs: p.a.min.n ? r1(p.a.min.lo) : null,
      })),
      // Por día: promedio de todos los puntos.
      serie: [...dias.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([fecha, a]) => {
        const max = media(a.max);
        const min = media(a.min);
        return { fecha, prom: media(a.prom), max, min, amplitud: max !== null && min !== null ? r1(max - min) : null };
      }),
    };
  },
};

import { QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { fincaRepository } from '../../repositories/agricola/finca.repository.js';
import { GrupoFinca, Lote, LoteAreaProduccion, Semana, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { logger } from '../../utils/logger.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { parseBulkFile } from '../../utils/bulkFileParser.js';
import { getFincaIdsPermitidas, expandirFincaIds } from '../../utils/fincaScope.js';
import { ROLES } from '../../constants/roles.constants.js';

// `grupoFincaUuid` es opcional y puede venir como `null` explícito (para
// desagrupar). `undefined` significa "no tocar el campo".
const resolverGrupoFincaId = async (grupoFincaUuid) => {
  if (grupoFincaUuid === undefined) return undefined;
  if (grupoFincaUuid === null) return null;
  const grupo = await GrupoFinca.findOne({ where: { uuid: grupoFincaUuid } });
  if (!grupo) throw ApiError.notFound('Grupo de finca no encontrado');
  return grupo.id;
};

const parseEstado = (value) => {
  if (value === undefined || value === '' || value === null) return true;
  const v = String(value).trim().toLowerCase();
  return !['false', '0', 'no', 'inactivo', 'inactive'].includes(v);
};

// Suma por finca de las áreas de sus lotes ACTIVOS (los ocultos/inactivos o
// eliminados no cuentan): areaTotal = área bruta de cada lote; areaProduccion =
// la última área en producción registrada de cada lote; areaFumigacion = área de fumigación de cada lote.
async function agregarAreas(fincas) {
  if (fincas.length === 0) return fincas;
  const ids = fincas.map((f) => f.id);
  const totales = await sequelize.query(
    `SELECT finca_id AS fincaId, SUM(area) AS total, SUM(area_fumigacion) AS fumigacion, COUNT(*) AS lotes
       FROM lotes
      WHERE deleted_at IS NULL AND estado = 1 AND finca_id IN (:ids)
      GROUP BY finca_id`,
    { replacements: { ids }, type: QueryTypes.SELECT },
  );
  const produccion = await sequelize.query(
    `SELECT l.finca_id AS fincaId, SUM(ap.area) AS total
       FROM lotes l
       JOIN lote_area_produccion ap
         ON ap.lote_id = l.id
        AND ap.id = (SELECT x.id FROM lote_area_produccion x LEFT JOIN semanas sx ON sx.id = x.semana_id WHERE x.lote_id = l.id ORDER BY COALESCE(sx.fecha_inicio, x.fecha_registro) DESC, x.id DESC LIMIT 1)
      WHERE l.deleted_at IS NULL AND l.estado = 1 AND l.finca_id IN (:ids)
      GROUP BY l.finca_id`,
    { replacements: { ids }, type: QueryTypes.SELECT },
  );
  const totalPorFinca = new Map(totales.map((r) => [r.fincaId, r]));
  const prodPorFinca = new Map(produccion.map((r) => [r.fincaId, Number(r.total)]));
  const redondear = (n) => Math.round(Number(n) * 100) / 100;
  return fincas.map((f) => {
    const json = typeof f.toJSON === 'function' ? f.toJSON() : { ...f };
    const t = totalPorFinca.get(f.id);
    return {
      ...json,
      areaTotal: t && t.total !== null ? redondear(t.total) : 0,
      areaProduccion: redondear(prodPorFinca.get(f.id) || 0),
      areaFumigacion: t && t.fumigacion !== null ? redondear(t.fumigacion) : 0,
      totalLotes: t ? Number(t.lotes) : 0,
    };
  });
}

export const fincaService = {
  // Áreas asignadas por usuario (Inicio): suma de las áreas bruta, de fumigación y de producción de las fincas asignadas a
  // cada usuario activo, y su % sobre el total de las fincas propias activas. Solo usuarios con fincas asignadas
  // (sin fincas asignadas ven todo y no se cuentan).
  async areasPorUsuario() {
    const fincas = await sequelize.query(
      'SELECT id, uuid, nombre, codigo FROM fincas WHERE deleted_at IS NULL AND estado = 1 AND es_externa = 0 ORDER BY nombre',
      { type: QueryTypes.SELECT },
    );
    const conAreas = await agregarAreas(fincas);
    const porId = new Map(conAreas.map((f) => [f.id, f]));
    const total = conAreas.reduce(
      (a, f) => ({ bruta: a.bruta + f.areaTotal, fumigacion: a.fumigacion + f.areaFumigacion, produccion: a.produccion + f.areaProduccion }),
      { bruta: 0, fumigacion: 0, produccion: 0 },
    );
    // Todos los usuarios activos; los que no tienen fincas asignadas ven todas (`todasLasFincas`).
    const filas = await sequelize.query(
      `SELECT u.uuid, u.nombre, u.apellido, u.usuario, u.email, uf.finca_id AS fincaId
         FROM users u LEFT JOIN usuario_fincas uf ON uf.user_id = u.id
        WHERE u.deleted_at IS NULL AND u.estado = 1`,
      { type: QueryTypes.SELECT },
    );
    const usuarios = new Map();
    for (const r of filas) {
      const u =
        usuarios.get(r.uuid) ||
        { uuid: r.uuid, nombre: `${r.nombre || ''} ${r.apellido || ''}`.trim() || r.usuario, usuario: r.usuario, email: r.email, fincas: [], fincaUuids: [], bruta: 0, fumigacion: 0, produccion: 0, todasLasFincas: false };
      usuarios.set(r.uuid, u);
      const f = r.fincaId ? porId.get(r.fincaId) : null;
      if (!f) continue;
      u.fincas.push(f.nombre);
      u.fincaUuids.push(f.uuid);
      u.bruta += f.areaTotal;
      u.fumigacion += f.areaFumigacion;
      u.produccion += f.areaProduccion;
    }
    for (const u of usuarios.values()) {
      if (u.fincas.length) continue;
      u.todasLasFincas = true;
      u.fincas = conAreas.map((f) => f.nombre);
      u.fincaUuids = conAreas.map((f) => f.uuid);
      u.bruta = total.bruta;
      u.fumigacion = total.fumigacion;
      u.produccion = total.produccion;
    }
    const r2 = (n) => Math.round(n * 100) / 100;
    const pct = (v, t) => (t > 0 ? Math.round((v / t) * 10000) / 100 : null);
    const items = [...usuarios.values()]
      .map((u) => ({
        ...u,
        fincas: u.fincas.sort((a, b) => a.localeCompare(b, 'es')),
        bruta: r2(u.bruta),
        fumigacion: r2(u.fumigacion),
        produccion: r2(u.produccion),
        pctBruta: pct(u.bruta, total.bruta),
        pctFumigacion: pct(u.fumigacion, total.fumigacion),
        pctProduccion: pct(u.produccion, total.produccion),
      }))
      .sort((a, b) => b.bruta - a.bruta || a.nombre.localeCompare(b.nombre, 'es'));
    // Áreas de cada finca, para sumar sin repetir las fincas compartidas entre usuarios.
    const areasFinca = Object.fromEntries(conAreas.map((f) => [f.uuid, { nombre: f.nombre, bruta: f.areaTotal, fumigacion: f.areaFumigacion, produccion: f.areaProduccion }]));
    return { items, areasFinca, total: { bruta: r2(total.bruta), fumigacion: r2(total.fumigacion), produccion: r2(total.produccion), fincas: conAreas.length } };
  },

  async listFincas(query, user) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await fincaRepository.findAndCountAll({
      limit,
      offset,
      search: query.search,
      fincaIdsPermitidas: getFincaIdsPermitidas(user),
      soloOperativas: query.soloOperativas === true || query.soloOperativas === 'true',
    });
    let items = rows;
    if (query.incluirAreas === true || query.incluirAreas === 'true') items = await agregarAreas(rows);
    return { items, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  // `user` opcional: si se da y el usuario tiene restricción de fincas, se
  // trata una finca fuera de su alcance como si no existiera (404), para no
  // revelar qué fincas existen fuera de lo que tiene asignado.
  async getFincaByUuid(uuid, user) {
    const finca = await fincaRepository.findByUuid(uuid);
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    const permitidas = getFincaIdsPermitidas(user);
    if (permitidas !== null && !permitidas.includes(finca.id)) {
      throw ApiError.notFound('Finca no encontrada');
    }
    return finca;
  },

  async createFinca(payload, actorId) {
    const existing = await fincaRepository.findByCodigo(payload.codigo);
    if (existing) throw ApiError.conflict('Ya existe una finca con ese código');

    const finca = await fincaRepository.create({
      codigo: payload.codigo,
      nombre: payload.nombre,
      estado: payload.estado ?? true,
      esExterna: payload.esExterna ?? false,
      requiereCajaNacional: payload.requiereCajaNacional ?? false,
      tipoAgricultura: payload.tipoAgricultura || 'CONVENCIONAL',
      permiteAsistencia: payload.permiteAsistencia ?? true,
      grupoFincaId: await resolverGrupoFincaId(payload.grupoFincaUuid),
      latitud: payload.latitud ?? null,
      longitud: payload.longitud ?? null,
      createdBy: actorId,
    });

    // Best-effort: crea el almacén espejo en Logística. Si Banarica está
    // caído o el almacén ya existía allá, no bloquea la creación de la
    // finca en Corbana — solo se loguea, se puede reintentar a mano después
    // (ej. reeditando la finca o creando el almacén directo en Banarica).
    this.pushFincaComoAlmacenBanarica(finca).catch((error) => {
      logger.error('No se pudo crear el almacén espejo en Logística', {
        fincaCodigo: finca.codigo,
        message: error.message,
      });
    });

    return finca;
  },

  // Ver comentario en createFinca — nunca debe hacer fallar la creación de
  // la finca en Corbana, por eso el caller la llama sin `await`.
  async pushFincaComoAlmacenBanarica(finca) {
    const [baseUrl, apiKey] = await Promise.all([
      configuracionService.getBanaricaApiUrl(),
      configuracionService.getBanaricaApiKey(),
    ]);
    if (!apiKey) return;

    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/almacenes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', api: apiKey },
      body: JSON.stringify({ consecutivo: finca.codigo, nombre: finca.nombre }),
      signal: AbortSignal.timeout(15000),
    });

    // 409 = "El almacen ya existe" en Banarica — no es un error real acá,
    // solo significa que ya estaba creado de antes (ej. re-sincronización).
    if (!response.ok && response.status !== 409) {
      throw new Error(`HTTP ${response.status}`);
    }
  },

  async updateFinca(uuid, payload, actorId, user) {
    const finca = await this.getFincaByUuid(uuid, user);

    if (payload.codigo) {
      const existing = await fincaRepository.findByCodigo(payload.codigo);
      if (existing && existing.id !== finca.id) {
        throw ApiError.conflict('Ya existe una finca con ese código');
      }
    }

    const { grupoFincaUuid, ...resto } = payload;
    const data = { ...resto, updatedBy: actorId };
    const grupoFincaId = await resolverGrupoFincaId(grupoFincaUuid);
    if (grupoFincaId !== undefined) data.grupoFincaId = grupoFincaId;

    return fincaRepository.update(finca, data);
  },

  async deleteFinca(uuid, actorId, user) {
    const finca = await this.getFincaByUuid(uuid, user);
    await fincaRepository.softDelete(finca, actorId);
  },

  // Trae los lotes de la finca pedida y, SOLO si `incluirGrupo` viene en
  // true, también los de sus fincas hermanas de Grupo de Finca (ver
  // utils/fincaScope.js). Opt-in explícito: la app móvil sincroniza sus
  // lotes locales finca-por-finca asumiendo que esta respuesta nunca trae
  // lotes de otra finca (ver app-movil/src/services/sync.service.ts) — traer
  // el grupo completo por defecto le rompería la sincronización.
  // Histórico de áreas de TODOS los lotes de la finca: cada actualización de
  // área (total y en producción) con su fecha, el lote y quién la registró,
  // de la más reciente a la más antigua.
  async listAreaHistorial(uuid, query, user) {
    const finca = await this.getFincaByUuid(uuid, user);
    const limit = Math.min(Number(query.limit) || 500, 1000);
    const lotes = await Lote.findAll({ where: { fincaId: finca.id }, attributes: ['id'], paranoid: false });
    if (lotes.length === 0) return { items: [] };
    const rows = await LoteAreaProduccion.findAll({
      where: { loteId: lotes.map((l) => l.id) },
      include: [
        { model: Lote, as: 'lote', attributes: ['uuid', 'nombre', 'codigo'], paranoid: false },
        { model: User, as: 'creadoPor', attributes: ['uuid', 'usuario', 'nombre', 'apellido'] },
        { model: Semana, as: 'semana', attributes: ['uuid', 'codigo', 'numeroSemana', 'anio', 'fechaInicio', 'fechaFin'], required: false },
      ],
      order: [
        [{ model: Semana, as: 'semana' }, 'fechaInicio', 'DESC'],
        ['fechaRegistro', 'DESC'],
        ['id', 'DESC'],
      ],
      limit,
    });
    return { items: rows };
  },

  async listLotes(uuid, query, user) {
    const finca = await this.getFincaByUuid(uuid, user);
    const { page, limit, offset } = getPagination(query);
    // "Ver eliminados" solo aplica si de verdad es Administrador — para
    // cualquier otro rol el parámetro se ignora en silencio, no hace falta
    // devolver un error por pedir algo que no le corresponde.
    const esAdministrador = (user?.roles || []).includes(ROLES.ADMINISTRADOR);
    const incluirEliminados = esAdministrador && query.incluirEliminados === true;
    const fincaIds = query.incluirGrupo === true ? await expandirFincaIds([finca.id]) : [finca.id];
    const { rows, count } = await fincaRepository.findLotesByFincaIds(fincaIds, {
      limit,
      offset,
      incluirEliminados,
    });
    return { items: rows, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  // Consulta los almacenes ACTIVOS de api-rest-banarica (sin escribir nada),
  // para que el usuario elija cuáles sincronizar. banarica no tiene un campo
  // `estado`/`activo`: usa `isBlock` (bloqueado) como bandera inversa, así
  // que "activo" = !isBlock.
  async fetchActiveBanaricaAlmacenes() {
    const [baseUrl, apiKey] = await Promise.all([
      configuracionService.getBanaricaApiUrl(),
      configuracionService.getBanaricaApiKey(),
    ]);
    const url = `${baseUrl.replace(/\/$/, '')}/api/v1/almacenes/`;
    let almacenes;
    try {
      const response = await fetch(url, {
        headers: apiKey ? { api: apiKey } : {},
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      almacenes = await response.json();
    } catch (error) {
      logger.error('Error al consultar almacenes de banarica', { message: error.message });
      throw ApiError.internal('No se pudo consultar el API de banarica para sincronizar almacenes');
    }

    if (!Array.isArray(almacenes)) {
      throw ApiError.internal('Respuesta inesperada del API de banarica al listar almacenes');
    }

    return almacenes.filter((a) => !a.isBlock);
  },

  // Vista previa: lista los almacenes activos de banarica indicando si cada
  // uno ya existe como finca en corbana, para que el usuario elija cuáles
  // sincronizar antes de escribir nada.
  async previewBanaricaAlmacenes() {
    const activos = await this.fetchActiveBanaricaAlmacenes();

    const items = await Promise.all(
      activos.map(async (almacen) => {
        const codigo = String(almacen.consecutivo);
        const existing = await fincaRepository.findByCodigo(codigo);
        return {
          consecutivo: codigo,
          nombre: almacen.nombre || codigo,
          yaSincronizado: Boolean(existing),
        };
      }),
    );

    return { items };
  },

  // Sincroniza como fincas de corbana solo los almacenes de banarica cuyos
  // `consecutivo` vengan en `consecutivos` (elegidos por el usuario en el
  // paso de vista previa). El `consecutivo` se usa como `codigo` de la
  // finca para poder emparejar registros en re-sincronizaciones.
  async syncFromBanarica(actorId, consecutivos) {
    if (!Array.isArray(consecutivos) || consecutivos.length === 0) {
      throw ApiError.badRequest('Debes indicar al menos un almacén a sincronizar');
    }

    const activos = await this.fetchActiveBanaricaAlmacenes();
    const seleccionados = new Set(consecutivos.map(String));
    const almacenesElegidos = activos.filter((a) => seleccionados.has(String(a.consecutivo)));

    let creados = 0;
    let actualizados = 0;
    let restaurados = 0;

    for (const almacen of almacenesElegidos) {
      const codigo = String(almacen.consecutivo);
      const nombre = almacen.nombre || codigo;
      // Se busca incluyendo eliminados: el UNIQUE de `codigo` en la BD no
      // distingue soft-deletes, así que si ya existe (aunque esté borrada)
      // hay que restaurarla/actualizarla en vez de intentar crear otra.
      const existing = await fincaRepository.findByCodigoIncludingDeleted(codigo);

      if (existing && existing.deletedAt) {
        await fincaRepository.restore(existing);
        await fincaRepository.update(existing, { nombre, estado: true, updatedBy: actorId });
        restaurados += 1;
      } else if (existing) {
        await fincaRepository.update(existing, { nombre, estado: true, updatedBy: actorId });
        actualizados += 1;
      } else {
        await fincaRepository.create({ codigo, nombre, estado: true, createdBy: actorId });
        creados += 1;
      }
    }

    return {
      totalSeleccionados: almacenesElegidos.length,
      fincasCreadas: creados,
      fincasActualizadas: actualizados,
      fincasRestauradas: restaurados,
    };
  },

  // Cargue masivo de fincas desde un archivo .csv/.xlsx. Columnas esperadas
  // (encabezados, sin importar mayúsculas/acentos): codigo, nombre, estado
  // (opcional; por defecto activo). Sin dependencias entre filas: se valida
  // todo primero y se escribe en un solo bulkCreate con upsert (INSERT ...
  // ON DUPLICATE KEY UPDATE sobre el código), que de paso restaura las que
  // estaban eliminadas lógicamente.
  async bulkCreateFincas(file, actorId, { dryRun = false } = {}) {
    const rows = parseBulkFile(file);
    if (rows.length === 0) throw ApiError.badRequest('El archivo no tiene filas para procesar');

    const errores = [];
    const filasValidas = [];

    for (let i = 0; i < rows.length; i += 1) {
      const fila = i + 2; // +2: fila 1 son encabezados, y es 1-indexed para el usuario
      const row = rows[i];
      const codigo = String(row.codigo || '').trim();
      const nombre = String(row.nombre || '').trim();

      if (!codigo || !nombre) {
        errores.push({ fila, mensaje: 'Faltan las columnas requeridas: codigo y/o nombre' });
        continue;
      }

      filasValidas.push({ codigo, nombre, estado: parseEstado(row.estado) });
    }

    // Si el mismo código aparece varias veces en el archivo, se procesa una
    // sola vez con los valores de su última aparición.
    const porCodigo = new Map();
    for (const f of filasValidas) porCodigo.set(f.codigo, f);
    const filasUnicas = [...porCodigo.values()];

    const codigos = filasUnicas.map((f) => f.codigo);
    const existentes = codigos.length ? await fincaRepository.findByCodigosIncludingDeleted(codigos) : [];
    const existentesPorCodigo = new Map(existentes.map((f) => [f.codigo, f]));

    let creados = 0;
    let actualizados = 0;
    let restaurados = 0;
    for (const f of filasUnicas) {
      const existente = existentesPorCodigo.get(f.codigo);
      if (existente?.deletedAt) restaurados += 1;
      else if (existente) actualizados += 1;
      else creados += 1;
    }

    if (!dryRun && filasUnicas.length > 0) {
      await fincaRepository.bulkUpsert(
        filasUnicas.map((f) => ({
          codigo: f.codigo,
          nombre: f.nombre,
          estado: f.estado,
          deletedAt: null,
          deletedBy: null,
          createdBy: actorId,
          updatedBy: actorId,
        })),
      );
    }

    return {
      totalFilas: rows.length,
      fincasCreadas: creados,
      fincasActualizadas: actualizados,
      fincasRestauradas: restaurados,
      errores,
    };
  },
};

export default fincaService;

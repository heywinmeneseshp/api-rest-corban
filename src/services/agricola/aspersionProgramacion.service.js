import { sequelize } from '../../database/connection.js';
import { logger } from '../../utils/logger.js';
import { aspersionProgramacionRepository } from '../../repositories/agricola/aspersionProgramacion.repository.js';
import { semanaRepository } from '../../repositories/agricola/semana.repository.js';
import {
  Finca,
  Mezcla,
  MezclaVersion,
  MezclaComponente,
  Articulo,
  UnidadMedida,
  AspersionCantidadAjuste,
  Almacen,
  MovimientoInventario,
  ComprobanteAspersion,
  ComprobanteAspersionParte,
  AspersionProgramacion,
  AspersionProgramacionComponente,
  AspersionSello,
  AspersionSelloVerificacion,
  User,
  Role,
  Pista,
} from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getPagination, buildPaginationMeta } from '../../utils/pagination.js';
import { generarCorrelativo } from '../../utils/correlativo.js';
import { convertirACantidadBase, resolverFactorConversion } from '../../utils/unidadConversion.js';
import { consumirStockConReceta, RequiereConfirmacionStockError, registrarMovimientoEnCache } from '../inventario/stock.helper.js';
import { correosDePista } from './pista.service.js';
import { mailService } from '../sistema/mail.service.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { ROLES } from '../../constants/roles.constants.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { pushService } from '../sistema/push.service.js';
import { resolverDestinatarios } from '../../utils/resolverDestinatarios.js';
import { assertAlmacenPermitido, getAlmacenIdsPermitidas } from '../../utils/almacenScope.js';
import { parseBulkFile } from '../../utils/bulkFileParser.js';
import { comprobanteAspersionService } from './comprobanteAspersion.service.js';
import { cargarFotoSelloAspersion, descargarArchivoDeDrive } from '../googleDrive/cargueFotosLabor.js';
import { estamparFoto } from '../../utils/estamparFoto.js';
import { ordenarComponentesReceta } from '../../utils/ordenReceta.js';
import { Op } from 'sequelize';

const MOTIVO_PREFIJO = 'ASP';
const TIPOS_VALIDOS = ['SIGATOKA_NEGRA', 'DEFOLIADOR', 'FERTILIZACION'];

// Pista de la que sale la aspersión (opcional): '' o null la quita.
async function resolvePistaId(uuid) {
  if (!uuid) return null;
  const pista = await Pista.findOne({ where: { uuid }, attributes: ['id'] });
  if (!pista) throw ApiError.badRequest('Pista no encontrada');
  return pista.id;
}

async function resolveFinca(uuid) {
  const finca = await Finca.findOne({ where: { uuid } });
  if (!finca) throw ApiError.notFound('Finca no encontrada');
  return finca;
}

async function resolveAlmacen(uuid) {
  const almacen = await Almacen.findOne({ where: { uuid } });
  if (!almacen) throw ApiError.notFound('Almacén no encontrado');
  return almacen;
}

// La mezcla debe estar activa (articuloElaborado.estado true) y tener
// dosisPorHectarea configurada — sin eso no hay forma de calcular cuánto
// preparar para las hectáreas indicadas (pedido explícito: "con el día ya se
// calcula la semana, qué mezcla se usará y qué cantidad").
async function resolveMezclaConDosis(uuid) {
  const mezcla = await Mezcla.findOne({ where: { uuid } });
  if (!mezcla) throw ApiError.notFound('Mezcla no encontrada');
  if (!mezcla.dosisPorHectarea) {
    throw ApiError.badRequest(
      `La mezcla "${mezcla.nombre || mezcla.codigo}" no tiene una dosis por hectárea configurada — edítala en Mezclas antes de usarla en una aspersión.`,
    );
  }
  return mezcla;
}

// dosisPorHectarea puede estar en una unidad distinta a la de rendimiento de
// la mezcla (ej. dosis en Galones/ha, mezcla rinde en Litros) — se convierte
// antes de escalar la receta, que trabaja en la unidad de rendimiento (ver
// ejecutar()). Sin dosisPorHectareaUnidadId configurada (mezclas viejas) se
// asume que ya está en la unidad de rendimiento, sin conversión.
async function calcularCantidad(mezcla, hectareas) {
  const cantidadEnUnidadDosis = Number(mezcla.dosisPorHectarea) * hectareas;
  if (!mezcla.dosisPorHectareaUnidadId || mezcla.dosisPorHectareaUnidadId === mezcla.unidadRendimientoId) {
    return cantidadEnUnidadDosis;
  }
  const factor = await resolverFactorConversion(mezcla.dosisPorHectareaUnidadId, mezcla.unidadRendimientoId);
  if (factor === null) {
    throw ApiError.badRequest(
      `No hay conversión registrada entre la unidad de la dosis y la unidad del artículo elaborado de "${mezcla.nombre || mezcla.codigo}" — agrégala en Unidades de Medida.`,
    );
  }
  return cantidadEnUnidadDosis * factor;
}

// Valor TEÓRICO puro de cada insumo de la receta para estas hectáreas —
// nunca lo afecta ningún ajuste manual (ni el del total "cantidad a
// preparar" ni el de una línea puntual). Es lo que se guarda como
// `cantidadCalculada` en cada fila de AspersionProgramacionComponente, y lo
// que la pantalla debe poder mostrar siempre como referencia "de fábrica",
// sin importar qué se haya ajustado después (pedido explícito).
export async function calcularComponentesReceta(mezcla, hectareas, { transaction } = {}) {
  const version = await MezclaVersion.findOne({
    where: { mezclaId: mezcla.id, activa: true },
    include: [
      {
        model: MezclaComponente,
        as: 'componentes',
        include: [{ model: Articulo, as: 'articulo', attributes: ['id', 'uuid', 'nombre'] }],
      },
    ],
    transaction,
  });
  if (!version || !version.componentes?.length) return [];

  const cantidadEnUnidadRendimiento = await calcularCantidad(mezcla, hectareas);
  const rendimiento = Number(mezcla.rendimiento || 1) || 1;
  const factor = cantidadEnUnidadRendimiento / rendimiento;
  const unidadRend = mezcla.unidadRendimientoId;

  // Base por renglón: receta escalada, con POR_VOLUMEN resuelto por el total
  // (igual que en el programador web).
  const bases = [];
  for (const comp of version.componentes) {
    let base = Number(comp.cantidad) * factor;
    if (comp.tipoDosis === 'POR_VOLUMEN' && comp.tasa !== null && comp.tasa !== undefined && comp.tasaUnidadId) {
      const tasa = Number(comp.tasa);
      if (tasa > 0 && unidadRend) {
        const factorTasa = unidadRend === comp.tasaUnidadId ? 1 : await resolverFactorConversion(unidadRend, comp.tasaUnidadId, { transaction });
        if (factorTasa !== null) base = cantidadEnUnidadRendimiento * factorTasa * tasa;
      }
    }
    bases.push({ comp, base });
  }

  // Agua-last (igual que el programador): si hay renglón de Agua, completa
  // el total; los POR_LITRO_AGUA salen de esa agua; el ACONDICIONADOR sin
  // regla usa 0.8 g/L como siempre. Sin Agua, todo queda escalado.
  const idxAgua = bases.findIndex(({ comp }) => comp.articulo?.nombre === 'Agua');
  let aguaEnRend = null;
  const litroAgua = await UnidadMedida.findOne({ where: { nombre: 'Litro' }, transaction });
  if (idxAgua >= 0 && unidadRend && litroAgua) {
    let sumaFija = 0;
    let coefPorLitro = 0; // rend por cada litro de agua (renglones por-litro en volumen)
    const litro = litroAgua;
    for (const { comp, base } of bases) {
      if (comp.articulo?.nombre === 'Agua') continue;
      if (comp.tipoDosis === 'POR_LITRO_AGUA' && comp.tasa !== null && comp.tasa !== undefined && litro) {
        const tasa = Number(comp.tasa);
        // El renglón por-litro en volumen aporta volumen al total: se
        // descuenta con álgebra cerrada (ver abajo), no aproximado.
        const fRowALitro = comp.unidadId ? await resolverFactorConversion(comp.unidadId, litro.id, { transaction }) : null;
        if (tasa > 0 && fRowALitro !== null) {
          const fLitroARend = await resolverFactorConversion(litro.id, unidadRend, { transaction });
          if (fLitroARend !== null) {
            coefPorLitro += tasa * fRowALitro * fLitroARend;
            continue;
          }
        }
      }
      if (comp.tipoDosis === 'POR_LITRO_AGUA') continue; // masa: no desplaza volumen
      if (comp.articulo?.nombre === 'ACONDICIONADOR') continue; // se calcula desde el agua abajo
      if (!comp.unidadId) continue;
      const f = comp.unidadId === unidadRend ? 1 : await resolverFactorConversion(comp.unidadId, unidadRend, { transaction });
      if (f !== null) sumaFija += base * f;
    }
    const fRendALitro = await resolverFactorConversion(unidadRend, litro.id, { transaction });
    if (fRendALitro !== null) {
      // A_R = T_R − S_R − coef·A_L ; A_L = A_R·f → A_R = (T_R − S_R)/(1+f·coef)
      aguaEnRend = Math.max(0, (cantidadEnUnidadRendimiento - sumaFija) / (1 + fRendALitro * coefPorLitro));
    }
  }

  const litro = await UnidadMedida.findOne({ where: { nombre: 'Litro' }, transaction });
  const kilogramo = await UnidadMedida.findOne({ where: { nombre: 'Kilogramo' }, transaction });
  const gramo = await UnidadMedida.findOne({ where: { nombre: 'Gramo' }, transaction });
  const filas = [];
  for (const { comp, base } of bases) {
    let cantidadCalculada = base;
    if (aguaEnRend !== null) {
      if (comp.articulo?.nombre === 'Agua') {
        cantidadCalculada = aguaEnRend;
      } else if (comp.tipoDosis === 'POR_LITRO_AGUA' && comp.tasa !== null && comp.tasa !== undefined && litro) {
        const tasa = Number(comp.tasa);
        const fRendALitro = await resolverFactorConversion(unidadRend, litro.id, { transaction });
        if (tasa > 0 && fRendALitro !== null) {
          cantidadCalculada = tasa * aguaEnRend * fRendALitro;
          // El ACONDICIONADOR va SIEMPRE en gramos por litro de agua, aunque la fila esté en Kg: se lleva de g a la unidad de la fila.
          if (comp.articulo?.nombre === 'ACONDICIONADOR' && gramo && comp.unidadId && comp.unidadId !== gramo.id) {
            const fGARow = await resolverFactorConversion(gramo.id, comp.unidadId, { transaction });
            if (fGARow !== null) cantidadCalculada *= fGARow;
          }
        }
      } else if (comp.articulo?.nombre === 'ACONDICIONADOR' && comp.tipoDosis !== 'POR_LITRO_AGUA' && litro && kilogramo) {
        // Legacy: 0.8 g/L como en el programador (solo si no trae regla propia).
        const fRendALitro2 = await resolverFactorConversion(unidadRend, litro.id, { transaction });
        if (fRendALitro2 !== null) {
          const aguaLitros = aguaEnRend * fRendALitro2;
          const enKg = (0.8 * aguaLitros) / 1000;
          const fKgARow = comp.unidadId === kilogramo.id ? 1 : await resolverFactorConversion(kilogramo.id, comp.unidadId, { transaction });
          if (fKgARow !== null) cantidadCalculada = enKg * fKgARow;
        }
      }
    }
    filas.push({
      articuloId: comp.articuloId,
      articuloUuid: comp.articulo?.uuid,
      unidadId: comp.unidadId,
      cantidadCalculada,
    });
  }
  return filas;
}

// La celda "mezcla" del cargue masivo puede traer la lista de insumos en
// formato "A | B | C" (igual que "Insumos de la receta") en vez del
// código — se busca la mezcla ACTIVA cuya receta incluya TODOS esos
// productos (puede tener además otros insumos, como Agua o Regulador de
// pH, que el operador no necesita listar). Si varias mezclas califican, se
// usa la que se haya usado más recientemente en una aspersión; si ninguna
// se ha usado todavía, la de versión más reciente.
async function encontrarMezclaPorProductos(nombresProductos) {
  const articulos = [];
  for (const nombre of nombresProductos) {
    const articulo = await Articulo.findOne({ where: { nombre } });
    if (!articulo) return { error: `Insumo "${nombre}" no encontrado` };
    articulos.push(articulo);
  }
  const articuloIds = articulos.map((a) => a.id);

  const versiones = await MezclaVersion.findAll({
    where: { activa: true },
    include: [
      { model: MezclaComponente, as: 'componentes', attributes: ['articuloId'] },
      { model: Mezcla, as: 'mezcla', where: { estado: true }, attributes: ['id', 'uuid', 'nombre', 'codigo', 'dosisPorHectarea'] },
    ],
  });

  const candidatas = versiones.filter((v) => {
    const idsVersion = new Set(v.componentes.map((c) => c.articuloId));
    return articuloIds.every((id) => idsVersion.has(id));
  });
  if (!candidatas.length) {
    return { error: `No se encontró ninguna mezcla activa que incluya: ${nombresProductos.join(', ')}` };
  }
  if (candidatas.length === 1) return { mezcla: candidatas[0].mezcla };

  // Varias coinciden: la que se usó más recientemente en una aspersión.
  const mezclaIds = candidatas.map((v) => v.mezcla.id);
  const usoReciente = await AspersionProgramacion.findOne({
    where: { mezclaId: mezclaIds },
    order: [['createdAt', 'DESC']],
  });
  if (usoReciente) {
    const match = candidatas.find((c) => c.mezcla.id === usoReciente.mezclaId);
    if (match) return { mezcla: match.mezcla };
  }
  // Ninguna se ha usado todavía: la versión (y por ende mezcla) más nueva.
  candidatas.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return { mezcla: candidatas[0].mezcla };
}

// El Excel puede traer la fecha como serial de Excel (número, si la celda
// quedó con formato fecha) o como texto "AAAA-MM-DD"/"DD/MM/AAAA" (si el
// operador la escribió a mano). Devuelve "AAAA-MM-DD" o null si no se
// pudo interpretar.
function parseFechaExcel(valor) {
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    const epoch = Date.UTC(1899, 11, 30);
    const fecha = new Date(epoch + valor * 86400000);
    return fecha.toISOString().slice(0, 10);
  }
  const texto = String(valor || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  if (match) {
    const [, d, m, y] = match;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return null;
}

// Galones de la programación: la "cantidad a preparar" (en la unidad de
// rendimiento de la mezcla) llevada a Galones — se manda en cada fila del
// listado como `galonesProgramados` para precargar el campo "Galones totales"
// del modal de Ejecutar (editable). Null si no hay conversión.
async function adjuntarGalonesProgramados(rows) {
  // Cuántas partes tiene el ciclo de cada aspersión (para mostrar "Parte n/m" en el listado).
  const ciclos = [...new Set(rows.map((r) => r.cicloUuid).filter(Boolean))];
  if (ciclos.length) {
    const conteo = await AspersionProgramacion.findAll({ attributes: ['cicloUuid', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], where: { cicloUuid: ciclos }, group: ['cicloUuid'], raw: true });
    const porCiclo = new Map(conteo.map((c) => [c.cicloUuid, Number(c.n)]));
    for (const r of rows) r.setDataValue('partesCiclo', porCiclo.get(r.cicloUuid) || 1);
    // Ejecutada con una parte restante por ejecutar: en pantalla sale como «Ejecución parcial».
    const pendientes = await AspersionProgramacion.findAll({
      attributes: ['cicloUuid'],
      where: { cicloUuid: ciclos, estado: 'PROGRAMADA', observaciones: { [Op.like]: 'Parte restante de %' } },
      raw: true,
    });
    const conPendiente = new Set(pendientes.map((p) => p.cicloUuid));
    for (const r of rows) r.setDataValue('ejecucionParcial', r.estado === 'EJECUTADA' && conPendiente.has(r.cicloUuid));
  }
  // Días desde la aspersión anterior de la MISMA finca (la más reciente con fecha anterior, sin contar las canceladas): `diasDesdeUltima`.
  // Las partes de un mismo ciclo (una aspersión dividida en varios días) son UNA aplicación: todas llevan el intervalo de la primera
  // parte, contado desde la aspersión anterior a ese ciclo; no cuentan entre sí.
  const fincaIds = [...new Set(rows.map((r) => r.fincaId).filter(Boolean))];
  if (fincaIds.length) {
    const previas = await AspersionProgramacion.findAll({
      where: { fincaId: fincaIds, estado: { [Op.ne]: 'CANCELADA' } },
      attributes: ['fincaId', 'fecha', 'cicloUuid'],
      raw: true,
    });
    const porFinca = new Map();
    for (const p of previas) {
      if (!porFinca.has(p.fincaId)) porFinca.set(p.fincaId, []);
      porFinca.get(p.fincaId).push({ fecha: String(p.fecha).slice(0, 10), ciclo: p.cicloUuid });
    }
    const MS_DIA = 24 * 60 * 60 * 1000;
    for (const r of rows) {
      const propia = String(r.fecha).slice(0, 10);
      const delaFinca = porFinca.get(r.fincaId) || [];
      // Primera fecha del ciclo de esta aspersión (o la propia si no tiene ciclo).
      const inicioCiclo = delaFinca.filter((x) => r.cicloUuid && x.ciclo === r.cicloUuid).reduce((min, x) => (x.fecha < min ? x.fecha : min), propia);
      const anteriores = [...new Set(delaFinca.filter((x) => !(r.cicloUuid && x.ciclo === r.cicloUuid) && x.fecha < inicioCiclo).map((x) => x.fecha))].sort();
      const ultima = anteriores[anteriores.length - 1];
      r.setDataValue('diasDesdeUltima', ultima ? Math.round((new Date(`${inicioCiclo}T00:00:00Z`) - new Date(`${ultima}T00:00:00Z`)) / MS_DIA) : null);
    }
  }
  // Insumo principal de la receta activa de cada mezcla (el calendario lo muestra en lugar del nombre de la mezcla).
  const mezclaIds = [...new Set(rows.map((r) => r.mezclaId).filter(Boolean))];
  if (mezclaIds.length) {
    const versiones = await MezclaVersion.findAll({
      where: { mezclaId: mezclaIds, activa: true },
      include: [{ model: MezclaComponente, as: 'componentes', where: { esPrincipal: true }, required: false, include: [{ model: Articulo, as: 'articulo', attributes: ['nombre'] }] }],
    });
    const principalPorMezcla = new Map(versiones.map((v) => [v.mezclaId, v.componentes?.[0]?.articulo?.nombre || null]));
    for (const r of rows) r.setDataValue('insumoPrincipalNombre', principalPorMezcla.get(r.mezclaId) ?? null);
  }
  const galon = await UnidadMedida.findOne({ where: { nombre: 'Galón' } });
  if (!galon) return rows;
  const uuids = [...new Set(rows.map((r) => r.mezcla?.unidadRendimiento?.uuid).filter(Boolean))];
  const unidades = uuids.length ? await UnidadMedida.findAll({ where: { uuid: uuids } }) : [];
  const factores = new Map();
  for (const u of unidades) factores.set(u.uuid, await resolverFactorConversion(u.id, galon.id));
  for (const r of rows) {
    const factor = factores.get(r.mezcla?.unidadRendimiento?.uuid);
    r.setDataValue('galonesProgramados', factor === null || factor === undefined ? null : Math.round(Number(r.cantidadCalculada) * factor * 100) / 100);
  }
  return rows;
}

const redondear2 = (n) => Math.round(Number(n) * 100) / 100;

// Regla de redondeo de la programación para la parte de una ejecución parcial: 0.5 en la unidad propia del insumo, 0.1 el
// ACONDICIONADOR y entero el Agua. Devuelve el paso expresado en la unidad de la fila.
async function pasoRedondeoComponente(c, { transaction } = {}) {
  const nombre = (c.articulo?.nombre || '').trim();
  if (/^agua$/i.test(nombre)) return 1;
  const paso = /^acondicionador$/i.test(nombre) ? 0.1 : 0.5;
  const propia = c.articulo?.dosisUnidadId || c.articulo?.unidadMedidaId;
  if (!propia || !c.unidadId || propia === c.unidadId) return paso;
  const factor = await resolverFactorConversion(propia, c.unidadId, { transaction });
  return factor ? paso * factor : paso;
}

// Si redondear deja la cantidad en 0 o se come toda la parte restante, se conserva la cantidad exacta.
function redondearParcial(cantidadTotal, ratio, paso) {
  const exacta = Number(cantidadTotal) * ratio;
  const redondeada = Math.round(Math.round(exacta / paso) * paso * 1e6) / 1e6;
  return redondeada > 0 && redondeada < Number(cantidadTotal) ? redondeada : exacta;
}

function sumarDias(fechaIso, dias) {
  const d = new Date(`${String(fechaIso).slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// Renumera las partes de un ciclo por fecha (y por id si coinciden).
async function renumerarCiclo(cicloUuid, { transaction } = {}) {
  const filas = await AspersionProgramacion.findAll({ where: { cicloUuid }, order: [['fecha', 'ASC'], ['id', 'ASC']], transaction });
  let n = 1;
  for (const f of filas) {
    if (f.cicloParte !== n) await f.update({ cicloParte: n }, { transaction });
    n += 1;
  }
}

// Une dos aspersiones (y todas las partes de sus ciclos) en un solo ciclo: queda el ciclo de la más antigua.
async function unirCicloInterno(a, b, actorId, { transaction } = {}) {
  if (a.fincaId !== b.fincaId) throw ApiError.badRequest('Solo se pueden unir aspersiones de la misma finca en un ciclo');
  if (a.cicloUuid === b.cicloUuid) return;
  const filas = await AspersionProgramacion.findAll({
    where: { cicloUuid: { [Op.in]: [a.cicloUuid, b.cicloUuid] } },
    order: [['fecha', 'ASC'], ['id', 'ASC']],
    transaction,
  });
  const base = filas[0].cicloUuid;
  for (const f of filas) if (f.cicloUuid !== base) await f.update({ cicloUuid: base, updatedBy: actorId }, { transaction });
  await renumerarCiclo(base, { transaction });
}

// Ejecución PARCIAL: la aspersión queda con las hectáreas realmente ejecutadas (insumos proporcionales) y se
// crea la parte siguiente del mismo ciclo, PROGRAMADA, con las hectáreas que faltan.
async function dividirParteParcial(fresh, aplicadas, fechaRestante, actorId, { transaction, prepararTodo = false }) {
  const programadas = Number(fresh.hectareas);
  const ratio = aplicadas / programadas;
  const restantes = redondear2(programadas - aplicadas);
  if (!(restantes > 0)) return null;
  // El validador la entrega como Date: String(Date) daría "Tue Oct 27" y se guardaría con otro año.
  const fecha = fechaRestante ? new Date(fechaRestante).toISOString().slice(0, 10) : sumarDias(fresh.fecha, 1);
  const semana = await semanaRepository.findByFecha(fecha);
  const numero = await generarCorrelativo(AspersionProgramacion, { prefijo: MOTIVO_PREFIJO, columna: 'numero', transaction });
  const maxParte = (await AspersionProgramacion.max('cicloParte', { where: { cicloUuid: fresh.cicloUuid }, transaction })) || fresh.cicloParte || 1;
  const parte = await aspersionProgramacionRepository.create(
    {
      numero,
      fincaId: fresh.fincaId,
      fecha,
      semanaId: semana?.id || null,
      tipo: fresh.tipo,
      medio: fresh.medio,
      pistaId: fresh.pistaId ?? null,
      mezclaId: fresh.mezclaId,
      almacenId: fresh.almacenId,
      hectareas: restantes,
      cantidadCalculada: Number(fresh.cantidadCalculada) * (1 - ratio),
      estado: 'PROGRAMADA',
      // Es la misma aplicación: ya está revisada y avisada, se puede ejecutar sin repetir el flujo.
      revisadoPorId: fresh.revisadoPorId ?? null,
      revisadoEn: fresh.revisadoEn ?? null,
      correoEnviadoEn: fresh.correoEnviadoEn ?? null,
      insumosDescontados: Boolean(fresh.insumosDescontados || prepararTodo),
      // Dron: lo que queda en el tanque se vuelve a sellar (sello nuevo, sin descontar otra vez), luego se verifica y se ejecuta.
      selloId: esDron(fresh) ? null : (fresh.selloId ?? null),
      preparadoPorId: esDron(fresh) ? null : (fresh.preparadoPorId ?? null),
      preparadoEn: esDron(fresh) ? null : (fresh.preparadoEn ?? null),
      comprobanteParcialId: fresh.comprobanteParcialId ?? null,
      representanteCorbanaNombre: fresh.representanteCorbanaNombre,
      administradorFincaNombre: fresh.administradorFincaNombre,
      observaciones: `Parte restante de ${fresh.numero} (ejecución parcial)`,
      usuarioId: actorId,
      createdBy: actorId,
      cicloUuid: fresh.cicloUuid || fresh.uuid,
      cicloParte: maxParte + 1,
    },
    { transaction },
  );
  // Lo de hoy se redondea y la parte restante es lo que falta, así las dos partes suman lo programado.
  const cantidadHoy = new Map();
  for (const c of fresh.componentes) {
    cantidadHoy.set(c.id, redondearParcial(c.cantidad, ratio, await pasoRedondeoComponente(c, { transaction })));
  }
  await aspersionProgramacionRepository.replaceComponentes(
    parte.id,
    fresh.componentes.map((c) => ({
      articuloId: c.articuloId,
      unidadId: c.unidadId,
      cantidadCalculada: Number(c.cantidadCalculada) * (1 - ratio),
      cantidad: Number(c.cantidad) - cantidadHoy.get(c.id),
      esAdicional: Boolean(c.esAdicional),
      createdBy: actorId,
    })),
    { transaction },
  );
  // La aspersión actual queda con lo ejecutado.
  await aspersionProgramacionRepository.update(
    fresh,
    { hectareas: aplicadas, cantidadCalculada: Number(fresh.cantidadCalculada) * ratio, cicloUuid: fresh.cicloUuid || fresh.uuid, updatedBy: actorId },
    { transaction },
  );
  for (const c of fresh.componentes) {
    await aspersionProgramacionRepository.updateComponente(
      c,
      { cantidadCalculada: Number(c.cantidadCalculada) * ratio, cantidad: cantidadHoy.get(c.id), updatedBy: actorId },
      { transaction },
    );
  }
  // La parte nueva puede quedar con una fecha anterior a otras partes del
  // ciclo (fechaParteRestante elegida a mano): se renumera por fecha para
  // que "Parte n/m" siga el orden cronológico real.
  await renumerarCiclo(fresh.cicloUuid || fresh.uuid, { transaction });
  return parte;
}

// Programación parcial: ordena las partes por fecha y exige que sumen las hectáreas y empiecen en la fecha de la aspersión.
function validarPartes(partesPayload, hectareas, fecha) {
  const partes = [...(partesPayload || [])].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  if (!partes.length) return partes;
  const dia = (f) => new Date(f).toISOString().slice(0, 10);
  if (redondear2(partes.reduce((s, p) => s + Number(p.hectareas), 0)) !== redondear2(hectareas)) {
    throw ApiError.badRequest(`Las hectáreas por día deben sumar ${Number(hectareas)}`);
  }
  if (new Set(partes.map((p) => dia(p.fecha))).size !== partes.length) throw ApiError.badRequest('Cada parte debe tener un día distinto');
  if (dia(partes[0].fecha) !== dia(fecha)) throw ApiError.badRequest('La primera parte debe ser la fecha de la aspersión');
  return partes;
}

// Se reparte igual que una ejecución parcial: una aspersión por día en el mismo ciclo.
async function repartirEnPartes(uuid, partes, actorId, { transaction }) {
  if (!partes.length) return;
  let actual = await aspersionProgramacionRepository.findByUuid(uuid, { transaction });
  for (let i = 0; i < partes.length - 1; i += 1) {
    const siguiente = await dividirParteParcial(actual, Number(partes[i].hectareas), partes[i + 1].fecha, actorId, { transaction });
    actual = await aspersionProgramacionRepository.findByUuid(siguiente.uuid, { transaction });
  }
}

// Flujo de la programación: Programada → Revisada → Enviada → Ejecutada (o Cancelada). Ya revisada no se edita ni se elimina:
// hay que quitar la revisión primero (o cancelarla, que avisa por correo).
function assertNoRevisada(aspersion, accion = 'editarla') {
  if (aspersion.revisadoPorId) {
    throw ApiError.badRequest(`Esta aspersión ya está revisada: quita la revisión para ${accion}`);
  }
}

// Salida de inventario de las filas de insumos de una aspersión (documento = n.º de la aspersión). Se consume EXACTAMENTE la cantidad
// guardada; los elaborados se descuentan por su receta (stock.helper.js#consumirStockConReceta).
async function descontarFilas(aspersion, filas, documento, actorId, advertencias, t, prefijoObs = 'Aspersión') {
  for (const fila of filas) {
    const cantidadBase = await convertirACantidadBase(fila.articulo, fila.unidadId, Number(fila.cantidad), { transaction: t });
    await consumirStockConReceta(aspersion.almacenId, fila.articulo, cantidadBase, {
      transaction: t,
      forzarSaldoNegativo: true,
      advertencias,
      onLeafConsumido: async (leafArticulo, leafCantidadBase) => {
        const costoUnit = Number(leafArticulo.costoCompra || 0);
        await MovimientoInventario.create(
          {
            documento,
            tipo: 'SALIDA',
            fecha: new Date().toISOString().slice(0, 10),
            almacenId: aspersion.almacenId,
            articuloId: leafArticulo.id,
            cantidad: leafCantidadBase,
            cantidadBase: leafCantidadBase,
            unidadId: leafArticulo.unidadMedidaId || null,
            costoUnitario: costoUnit,
            costoTotal: costoUnit * leafCantidadBase,
            observaciones: `${prefijoObs} ${documento} — finca ${aspersion.finca?.nombre || ''} — insumo ${leafArticulo.nombre}`,
            usuarioId: actorId,
          },
          { transaction: t },
        );
      },
    });
  }
}

// ─── Dron: mezcla preparada y sellada ───
// Con dron la mezcla sale de inventario al PREPARARLA (no al ejecutar) y se sella. Antes de ejecutar cada parte, alguien verifica el
// sello con una foto nueva; la parte restante de una ejecución suspendida hereda el sello y pide verificarlo otra vez.
const esDron = (a) => a?.medio === 'DRON';
// Fecha (AAAA-MM-DD) del último ajuste por conteo físico de inventario, o null.
async function fechaUltimoConteoFisico() {
  const [[fila]] = await sequelize.query(
    `SELECT MAX(m.fecha) fecha FROM movimientos_inventario m JOIN motivos mo ON mo.id = m.motivo_id
      WHERE mo.codigo = 'AJUSTE_CONTEO' AND m.tipo IN ('AJUSTE_ENTRADA','AJUSTE_SALIDA')`,
  );
  return fila?.fecha ? String(fila.fecha instanceof Date ? fila.fecha.toISOString() : fila.fecha).slice(0, 10) : null;
}

const estaPreparada = (a) => Boolean(a?.selloId && a?.insumosDescontados);

// ─── Stock de la mezcla preparada (dron) ───
// El sello es la preejecución: salen los insumos y ENTRA al inventario la mezcla (su artículo elaborado). La ejecución saca la
// mezcla. Se mueve directo el artículo elaborado (sin consumirStockConReceta, que volvería a sacar los insumos de la receta).
const docMezcla = (numero) => `${numero}-MEZ`.slice(0, 50);

async function articuloDeMezcla(aspersion, transaction) {
  const mezcla = await Mezcla.findByPk(aspersion.mezclaId, {
    attributes: ['id', 'nombre', 'articuloElaboradoId', 'dosisPorHectareaUnidadId', 'unidadRendimientoId'],
    include: [{ model: Articulo, as: 'articuloElaborado', attributes: ['id', 'nombre', 'unidadMedidaId'], required: false }],
    transaction,
  });
  return { mezcla, articulo: mezcla?.articuloElaborado || null };
}

// Cantidad de mezcla (en la unidad base del artículo elaborado) de `cantidad` en la unidad del volumen por hectárea.
async function cantidadBaseMezcla(mezcla, articulo, cantidad, transaction) {
  return convertirACantidadBase(articulo, mezcla.dosisPorHectareaUnidadId || mezcla.unidadRendimientoId, Number(cantidad) || 0, { transaction });
}

async function moverMezcla(aspersion, articulo, tipo, cantidadBase, costoUnitario, documento, observaciones, actorId, t) {
  if (!(cantidadBase > 0)) return;
  await MovimientoInventario.create(
    {
      documento,
      tipo,
      fecha: new Date().toISOString().slice(0, 10),
      almacenId: aspersion.almacenId,
      articuloId: articulo.id,
      cantidad: cantidadBase,
      cantidadBase,
      unidadId: articulo.unidadMedidaId || null,
      costoUnitario,
      costoTotal: costoUnitario * cantidadBase,
      observaciones: observaciones.slice(0, 500),
      usuarioId: actorId,
    },
    { transaction: t },
  );
  await registrarMovimientoEnCache(aspersion.almacenId, articulo.id, tipo, cantidadBase, t);
}

// La mezcla ya salió de inventario y está sellada: no se edita, elimina ni cancela sin revertir antes la preparación.
function assertNoPreparada(aspersion, accion = 'modificarla') {
  if (estaPreparada(aspersion) && aspersion.estado === 'PROGRAMADA') {
    throw ApiError.badRequest(`La mezcla de esta aspersión ya está preparada y sellada: revierte la preparación para ${accion}`);
  }
}

// De 1 a 3 fotos del sello (la primera es obligatoria).
function validarFotosSello(fotos) {
  const archivos = (Array.isArray(fotos) ? fotos : fotos ? [fotos] : []).filter((f) => f?.buffer?.length);
  if (!archivos.length) throw ApiError.badRequest('Toma la foto del sello');
  if (archivos.length > 3) throw ApiError.badRequest('Máximo 3 fotos del sello');
  return archivos;
}

// Ubicación, fecha y hora de cada foto (lo manda el equipo al tomarla), para estamparlas dentro de la imagen.
function parsearMetaFotos(texto) {
  try {
    const lista = JSON.parse(texto || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function lineasEstampa(aspersion, encabezado, meta) {
  // Imagen guardada que se adjuntó (no tomada en el momento): se dice así, con la hora en que se subió y sin ubicación.
  if (meta?.adjunta) {
    const subida = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return [`${aspersion.numero} · ${aspersion.finca?.nombre || ''} · ${encabezado}`, `Foto adjuntada (no tomada en el momento) · subida ${subida}`];
  }
  const fecha = meta?.capturadaEn && !Number.isNaN(Date.parse(meta.capturadaEn)) ? new Date(meta.capturadaEn) : new Date();
  const cuando = fecha.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lat = Number(meta?.lat);
  const lng = Number(meta?.lng);
  const dondeOk = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  const precision = Number(meta?.precision) > 0 ? ` (±${Math.round(Number(meta.precision))} m)` : '';
  return [
    `${aspersion.numero} · ${aspersion.finca?.nombre || ''} · ${encabezado}`,
    cuando,
    dondeOk ? `Lat ${lat.toFixed(6)}, Lng ${lng.toFixed(6)}${precision}` : 'Ubicación no disponible',
  ];
}

async function subirFotosSello(aspersion, tipo, archivos, metaTexto, encabezado) {
  const metas = parsearMetaFotos(metaTexto);
  const subidas = [];
  for (const [i, original] of archivos.entries()) {
    const f = { ...original, buffer: await estamparFoto(original.buffer, lineasEstampa(aspersion, encabezado, metas[i])), mimetype: 'image/jpeg', originalname: `${tipo}_${i + 1}.jpg` };
    const s = await cargarFotoSelloAspersion({ aspersionNumero: aspersion.numero, tipo }, f);
    subidas.push({ idDrive: s.idDrive, urlDrive: s.urlDrive, nombreDrive: s.nombreDrive });
  }
  return subidas;
}

function assertDron(aspersion) {
  if (!esDron(aspersion)) throw ApiError.badRequest('La preparación con sello solo aplica a aspersiones con dron');
}

// Estado del sello de una aspersión (para la pantalla). Las fotos se piden aparte (GET /sellos/fotos/:uuid?i=n).
async function infoSello(aspersion, { transaction } = {}) {
  if (!aspersion.selloId) return null;
  const sello = await AspersionSello.findByPk(aspersion.selloId, {
    include: [{ model: User, as: 'selladoPor', attributes: ['uuid', 'nombre', 'apellido', 'usuario'] }],
    transaction,
  });
  if (!sello) return null;
  const verificaciones = await AspersionSelloVerificacion.findAll({
    where: { aspersionProgramacionId: aspersion.id, selloId: aspersion.selloId },
    include: [{ model: User, as: 'verificadoPor', attributes: ['uuid', 'nombre', 'apellido', 'usuario'] }],
    order: [['id', 'DESC']],
    transaction,
  });
  const ultima = verificaciones[0] || null;
  return {
    uuid: sello.uuid,
    serial: sello.serial,
    fechaSello: sello.fechaSello,
    horaSello: sello.horaSello,
    selladoPor: sello.selladoPor,
    selladoEn: sello.get('created_at') ?? sello.createdAt,
    fotoUuid: sello.uuid,
    fotos: 1 + (sello.fotosExtra?.length || 0),
    verificaciones: verificaciones.map((v) => ({
      uuid: v.uuid,
      resultado: v.resultado,
      observacion: v.observacion,
      fotos: 1 + (v.fotosExtra?.length || 0),
      verificadoPor: v.verificadoPor,
      verificadoEn: v.get('created_at') ?? v.createdAt,
      resueltaEn: v.resueltaEn,
      resolucion: v.resolucion,
    })),
    // Lista para asperjar: la última verificación de ESTA parte es normal y no está bloqueada.
    verificada: ultima?.resultado === 'NORMAL' && !aspersion.bloqueadaSello,
  };
}

function assertProgramada(aspersion) {
  if (aspersion.estado !== 'PROGRAMADA') {
    throw ApiError.badRequest(`Esta aspersión ya está ${aspersion.estado.toLowerCase()} y no se puede modificar`);
  }
}

// Filas del snapshot de insumos de una aspersión: los de la receta (con la cantidad que el operador dejó en pantalla, si la ajustó) más los
// insumos ADICIONALES — artículos del payload que no están en la receta de la mezcla. Un adicional guarda su cantidad tal cual (sin teórica
// de receta: `cantidadCalculada` = `cantidad`), en la unidad indicada o, por defecto, la del artículo.
async function construirFilasComponentes({ componentesReceta, payloadComponentes, actorId, transaction }) {
  const lista = payloadComponentes || [];
  const overridesPorArticulo = new Map(lista.map((c) => [c.articuloUuid, Number(c.cantidad)]));
  const filas = componentesReceta.map((c) => ({
    articuloId: c.articuloId,
    unidadId: c.unidadId,
    cantidadCalculada: c.cantidadCalculada,
    cantidad: overridesPorArticulo.has(c.articuloUuid) ? overridesPorArticulo.get(c.articuloUuid) : c.cantidadCalculada,
    esAdicional: false,
    createdBy: actorId,
  }));
  const uuidsReceta = new Set(componentesReceta.map((c) => c.articuloUuid));
  const vistos = new Set();
  for (const extra of lista.filter((c) => !uuidsReceta.has(c.articuloUuid))) {
    if (vistos.has(extra.articuloUuid)) throw ApiError.badRequest('Un insumo adicional está repetido');
    vistos.add(extra.articuloUuid);
    filas.push(await filaInsumoAdicional(extra, actorId, { transaction }));
  }
  return filas;
}

// Fila de un insumo ADICIONAL ({ articuloUuid, cantidad, unidadUuid? }): guarda su cantidad tal cual (sin teórica de receta), en la
// unidad indicada o, por defecto, la del artículo.
async function filaInsumoAdicional(extra, actorId, { transaction } = {}) {
  const articulo = await Articulo.findOne({ where: { uuid: extra.articuloUuid }, transaction });
  if (!articulo) throw ApiError.notFound('Insumo adicional no encontrado');
  if (!articulo.estado) throw ApiError.badRequest(`El insumo "${articulo.nombre}" está inactivo`);
  if (!(Number(extra.cantidad) > 0)) throw ApiError.badRequest(`La cantidad de "${articulo.nombre}" debe ser mayor que 0`);
  let unidadId = articulo.unidadMedidaId || null;
  if (extra.unidadUuid) {
    const unidad = await UnidadMedida.findOne({ where: { uuid: extra.unidadUuid }, transaction });
    if (!unidad) throw ApiError.notFound('Unidad del insumo adicional no encontrada');
    unidadId = unidad.id;
  }
  // Falla ya (y no al ejecutar) si no hay conversión entre la unidad elegida y la del artículo.
  await convertirACantidadBase(articulo, unidadId, Number(extra.cantidad), { transaction });
  return { articuloId: articulo.id, unidadId, cantidadCalculada: Number(extra.cantidad), cantidad: Number(extra.cantidad), esAdicional: true, createdBy: actorId };
}

// El insumo principal y los secundarios de la mezcla deben tener configuradas la concentración (g/L) y la dosis por hectárea
// (Sanidad Vegetal → Insumos): salen en el comprobante de aspersión. Si falta alguna, no se programa y se dice cuál.
async function assertInsumosConfigurados(mezcla) {
  if (!mezcla?.id) return;
  const version = await MezclaVersion.findOne({
    where: { mezclaId: mezcla.id, activa: true },
    include: [
      {
        model: MezclaComponente,
        as: 'componentes',
        required: false,
        where: { [Op.or]: [{ esPrincipal: true }, { esSecundario: true }] },
        include: [{ model: Articulo, as: 'articulo', attributes: ['nombre', 'concentracionIa', 'dosisPorHectarea'] }],
      },
    ],
  });
  const faltantes = (version?.componentes || [])
    .map((c) => {
      const falta = [];
      if (!String(c.articulo?.concentracionIa ?? '').trim()) falta.push('concentración');
      if (c.articulo?.dosisPorHectarea === null || c.articulo?.dosisPorHectarea === undefined) falta.push('dosis por hectárea');
      return falta.length ? `${c.articulo?.nombre || 'Insumo'} (${c.esPrincipal ? 'principal' : 'secundario'}): falta ${falta.join(' y ')}` : null;
    })
    .filter(Boolean);
  if (faltantes.length) {
    throw ApiError.badRequest(`No se puede programar con la mezcla «${mezcla.nombre || mezcla.codigo}». Configura en Sanidad Vegetal → Insumos: ${faltantes.join('; ')}.`);
  }
}

// Una finca ORGÁNICA no puede recibir una mezcla CONVENCIONAL.
function assertMezclaParaFinca(mezcla, finca) {
  if (finca?.tipoAgricultura === 'ORGANICA' && mezcla?.tipoAgricultura === 'CONVENCIONAL') {
    throw ApiError.badRequest(`La finca ${finca.nombre} es orgánica: no se le puede programar la mezcla convencional «${mezcla.nombre || mezcla.codigo}»`);
  }
}

export const aspersionProgramacionService = {
  async list(query, user) {
    const { page, limit, offset } = getPagination(query);
    const { rows, count } = await aspersionProgramacionRepository.findAndCountAll({
      limit,
      offset,
      fincaUuid: query.fincaUuid,
      semanaUuid: query.semanaUuid,
      mezclaUuid: query.mezclaUuid,
      estado: query.estado,
      tipo: query.tipo,
      fechaDesde: query.fechaDesde,
      fechaHasta: query.fechaHasta,
      almacenIdsPermitidos: getAlmacenIdsPermitidas(user),
      search: query.search,
      orden: query.orden,
    });
    await adjuntarGalonesProgramados(rows);
    for (const a of rows) if (a.selloId) a.setDataValue('sello', await infoSello(a));
    return { items: rows, meta: buildPaginationMeta({ page, limit, total: count }) };
  },

  // `user` opcional: si se da y la programación está en un almacén fuera del
  // alcance del usuario, se trata como si no existiera (404) — mismo
  // criterio que almacen.service.js#getByUuid. Todas las acciones puntuales
  // (update/delete/cancelar/ejecutar/actualizarComponente) pasan por acá, así
  // que quedan protegidas con este único chequeo.
  async getByUuid(uuid, user) {
    const aspersion = await aspersionProgramacionRepository.findByUuid(uuid);
    if (!aspersion) throw ApiError.notFound('Programación de aspersión no encontrada');
    const permitidos = getAlmacenIdsPermitidas(user);
    if (permitidos !== null && !permitidos.includes(aspersion.almacenId)) {
      throw ApiError.notFound('Programación de aspersión no encontrada');
    }
    return aspersion;
  },

  // Detalle para pantalla: cada insumo lleva `pasoRedondeo` para mostrar lo mismo que se descontará en una ejecución parcial.
  async getDetalle(uuid, user) {
    const aspersion = await this.getByUuid(uuid, user);
    const historial = await AspersionCantidadAjuste.findAll({
      where: { aspersionProgramacionId: aspersion.id },
      include: [{ model: User, as: 'usuario', attributes: ['uuid', 'usuario', 'nombre', 'apellido'] }],
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
    });
    aspersion.setDataValue('historialCantidades', historial);
    aspersion.setDataValue('sello', await infoSello(aspersion));
    const kilogramo = await UnidadMedida.findOne({ where: { nombre: 'Kilogramo' }, attributes: ['id'] });
    for (const c of aspersion.componentes || []) {
      c.setDataValue('pasoRedondeo', await pasoRedondeoComponente(c));
      // El ACONDICIONADOR se muestra siempre en kilogramos al ejecutar.
      if (kilogramo && c.unidadId && /^acondicionador$/i.test((c.articulo?.nombre || '').trim())) {
        c.setDataValue('factorKg', await resolverFactorConversion(c.unidadId, kilogramo.id));
      }
    }
    return aspersion;
  },

  // Usuarios asignados a la finca (Configuración → Usuarios → Fincas) — el
  // pedido explícito es que "Administrador de finca" se elija de ahí, no de
  // texto libre. Una finca sin usuarios asignados (el caso común, ver
  // fincaScope.js: sin asignación = ve todo) simplemente no tiene candidatos
  // — el frontend deja el campo como texto libre en ese caso.
  async listUsuariosFinca(fincaUuid) {
    const finca = await Finca.findOne({
      where: { uuid: fincaUuid },
      // 'cargo': ya existe en el usuario (Configuración → Usuarios) — se
      // usa tal cual para la firma del aviso, no hace falta duplicarlo.
      include: [{ model: User, as: 'usuarios', attributes: ['uuid', 'usuario', 'nombre', 'apellido', 'cargo'], through: { attributes: [] } }],
    });
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    return finca.usuarios || [];
  },

  // Mezclas activas con los insumos de su receta, para la hoja "Mezclas" de
  // la plantilla de cargue masivo (referencia de qué nombre/código escribir
  // en la columna "mezcla"). A propósito vive acá y no en /inventarios/
  // mezclas: cualquiera con permiso de ver/programar aspersiones debe poder
  // descargar la plantilla completa.
  async listMezclasReferencia() {
    // Solo las utilizables: activas y con volumen por hectárea (sin él,
    // crear la aspersión falla — ver resolveMezclaConDosis).
    const mezclas = await Mezcla.findAll({
      where: { estado: true, dosisPorHectarea: { [Op.gt]: 0 } },
      attributes: ['uuid', 'codigo', 'nombre', 'rendimiento', 'dosisPorHectarea'],
      include: [
        { model: UnidadMedida, as: 'unidadRendimiento', attributes: ['simbolo'] },
        { model: UnidadMedida, as: 'dosisPorHectareaUnidad', attributes: ['simbolo'] },
        {
          model: MezclaVersion,
          as: 'versiones',
          where: { activa: true },
          required: false,
          attributes: ['version'],
          include: [
            {
              model: MezclaComponente,
              as: 'componentes',
              attributes: ['id', 'orden', 'esPrincipal'],
              include: [
                { model: Articulo, as: 'articulo', attributes: ['nombre'] },
              ],
            },
          ],
        },
      ],
      order: [['nombre', 'ASC']],
    });
    return mezclas.map((m) => ({
      uuid: m.uuid,
      codigo: m.codigo,
      nombre: m.nombre,
      volumenPorHectarea: m.dosisPorHectarea !== null && m.dosisPorHectarea !== undefined ? Number(m.dosisPorHectarea) : null,
      volumenPorHectareaUnidad: m.dosisPorHectareaUnidad?.simbolo || m.unidadRendimiento?.simbolo || '',
      // Orden único de la receta (ver utils/ordenReceta.js).
      insumos: ordenarComponentesReceta(m.versiones?.[0]?.componentes || []).map((c) => ({
        nombre: c.articulo?.nombre || '',
        esPrincipal: Boolean(c.esPrincipal),
      })),
    }));
  },

  async create(payload, actorId, user) {
    const finca = await resolveFinca(payload.fincaUuid);
    const almacen = await resolveAlmacen(payload.almacenUuid);
    assertAlmacenPermitido(user, almacen.id);
    const mezcla = await resolveMezclaConDosis(payload.mezclaUuid);
    assertMezclaParaFinca(mezcla, finca);
    await assertInsumosConfigurados(mezcla);

    const hectareas = Number(payload.hectareas);
    const partes = validarPartes(payload.partes, hectareas, payload.fecha);
    // Se sugiere sola (dosis × hectáreas), pero el operador la puede
    // corregir a mano antes de guardar (ej. redondear al tamaño real del
    // tanque de aspersión) — si vino en el payload, se respeta esa en vez
    // de recalcularla.
    const cantidadCalculada = payload.cantidad !== undefined ? Number(payload.cantidad) : await calcularCantidad(mezcla, hectareas);

    // La semana se resuelve contra la tabla `Semana` ya generada
    // (Configuración → Semanas) — si esa fecha todavía no tiene semana
    // generada, no bloquea la programación, solo queda sin semana asignada.
    // El validador entrega un Date en UTC: se guarda ese día sin que la zona horaria del servidor lo corra.
    const fechaDia = new Date(payload.fecha).toISOString().slice(0, 10);
    const semana = await semanaRepository.findByFecha(fechaDia);

    return sequelize.transaction(async (t) => {
      const numero = await generarCorrelativo(AspersionProgramacion, { prefijo: MOTIVO_PREFIJO, columna: 'numero', transaction: t });

      const aspersion = await aspersionProgramacionRepository.create(
        {
          numero,
          fincaId: finca.id,
          fecha: fechaDia,
          semanaId: semana?.id || null,
          cicloParte: 1,
          tipo: payload.tipo,
          medio: payload.medio,
          // Con dron o terrestre no hay pista (solo el avión sale de una pista).
          pistaId: payload.medio !== 'AVION' ? null : await resolvePistaId(payload.pistaUuid),
          mezclaId: mezcla.id,
          almacenId: almacen.id,
          hectareas,
          cantidadCalculada,
          estado: 'PROGRAMADA',
          representanteCorbanaNombre: payload.representanteCorbanaNombre || null,
          administradorFincaNombre: payload.administradorFincaNombre || null,
          observaciones: payload.observaciones || null,
          usuarioId: actorId,
          createdBy: actorId,
        },
        { transaction: t },
      );

      // Cada aspersión nace con su propio ciclo (puede unirse a otro después).
      await aspersion.update({ cicloUuid: aspersion.uuid }, { transaction: t });

      // Snapshot de insumos: nace con la cantidad calculada de la receta,
      // salvo que el operador haya ajustado alguna línea al programar (ver
      // createAspersionSchema#componentes) — ese ajuste queda en `cantidad`,
      // la teórica siempre en `cantidadCalculada` (nunca se pisa).
      const componentesReceta = await calcularComponentesReceta(mezcla, hectareas, { transaction: t });
      await aspersionProgramacionRepository.replaceComponentes(
        aspersion.id,
        await construirFilasComponentes({ componentesReceta, payloadComponentes: payload.componentes, actorId, transaction: t }),
        { transaction: t },
      );

      await repartirEnPartes(aspersion.uuid, partes, actorId, { transaction: t });

      return aspersionProgramacionRepository.findByUuid(aspersion.uuid, { transaction: t });
    });
  },

  // Cargue masivo desde .csv/.xlsx — una fila por vuelo. Columnas:
  // medio, almacen, fecha, finca, observaciones (opcional), hectareas,
  // tipo (opcional, SIGATOKA_NEGRA por defecto), mezcla: código o nombre
  // de una mezcla activa, O la lista de insumos de su receta en el formato
  // "INSUMO1 | INSUMO2 | ..." (igual que la columna "Insumos de la receta"
  // de la pestaña de Mezclas — se busca la mezcla activa cuya receta
  // incluya TODOS esos insumos). Cada fila válida se crea llamando a this.create(), así se
  // reutiliza exactamente el mismo cálculo de cantidades/receta que crear
  // una aspersión a mano — ninguna lógica duplicada acá.
  async bulkCrear(file, actorId, user, { dryRun = false } = {}) {
    const rows = parseBulkFile(file);
    const errores = [];
    const filasValidas = [];

    const fincas = await Finca.findAll({ where: { estado: true } });
    const almacenes = await Almacen.findAll({ where: { estado: true } });
    const mapaFincas = new Map();
    for (const f of fincas) {
      mapaFincas.set(f.nombre.trim().toLowerCase(), f);
      if (f.codigo) mapaFincas.set(String(f.codigo).trim().toLowerCase(), f);
    }
    const mapaAlmacenes = new Map();
    for (const a of almacenes) {
      mapaAlmacenes.set(a.nombre.trim().toLowerCase(), a);
      if (a.codigo) mapaAlmacenes.set(String(a.codigo).trim().toLowerCase(), a);
    }

    const mezclasActivas = await Mezcla.findAll({ where: { estado: true } });
    const mapaMezclas = new Map();
    for (const m of mezclasActivas) {
      if (m.nombre) mapaMezclas.set(m.nombre.trim().toLowerCase(), m);
      if (m.codigo) mapaMezclas.set(String(m.codigo).trim().toLowerCase(), m);
    }

    let fila = 1;
    for (const row of rows) {
      fila++;
      const medio = String(row.medio || '').trim().toUpperCase();
      // Fila completamente vacía (ej. una finca sin aspersión esta semana
      // en la plantilla precargada) — se ignora en silencio, no es error.
      if (!medio && !row.finca && !row.hectareas) continue;

      if (!['AVION', 'DRON', 'TERRESTRE'].includes(medio)) {
        errores.push({ fila, mensaje: `medio "${row.medio}" debe ser AVION, DRON o TERRESTRE` });
        continue;
      }

      const almacen = mapaAlmacenes.get(String(row.almacen || '').trim().toLowerCase());
      if (!almacen) {
        errores.push({ fila, mensaje: `Almacén "${row.almacen}" no encontrado` });
        continue;
      }

      const fecha = parseFechaExcel(row.fecha);
      if (!fecha) {
        errores.push({ fila, mensaje: `fecha "${row.fecha}" no es una fecha válida` });
        continue;
      }

      const finca = mapaFincas.get(String(row.finca || '').trim().toLowerCase());
      if (!finca) {
        errores.push({ fila, mensaje: `Finca "${row.finca}" no encontrada` });
        continue;
      }

      const hectareas = Number(row.hectareas);
      if (!Number.isFinite(hectareas) || hectareas <= 0) {
        errores.push({ fila, mensaje: `hectareas "${row.hectareas}" no es un número válido` });
        continue;
      }

      const tipoTexto = String(row.tipo || '').trim().toUpperCase();
      if (tipoTexto && !TIPOS_VALIDOS.includes(tipoTexto)) {
        errores.push({ fila, mensaje: `tipo "${row.tipo}" no es válido (usa SIGATOKA_NEGRA, DEFOLIADOR o FERTILIZACION)` });
        continue;
      }
      const tipo = [tipoTexto || 'SIGATOKA_NEGRA'];

      const mezclaTexto = String(row.mezcla || '').trim();
      if (!mezclaTexto) {
        errores.push({ fila, mensaje: 'No se indicó la mezcla' });
        continue;
      }
      let mezcla = mapaMezclas.get(mezclaTexto.toLowerCase());
      if (!mezcla && mezclaTexto.includes('|')) {
        // Formato "Insumos de la receta" (ej. "PALADIUM 250 EC | MANCOL 430
        // SC | ACEITE BANOLE | ...", copiable directo de la hoja "Mezclas"
        // de la plantilla): se busca la mezcla activa cuya receta incluya
        // TODOS esos insumos (si varias califican, la usada más
        // recientemente).
        const nombres = mezclaTexto
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        if (nombres.length) {
          const hallada = await encontrarMezclaPorProductos(nombres);
          if (hallada.error) {
            errores.push({ fila, mensaje: `${hallada.error} (en "${mezclaTexto}")` });
            continue;
          }
          mezcla = hallada.mezcla;
        }
      }
      if (!mezcla) {
        errores.push({
          fila,
          mensaje: `Mezcla "${mezclaTexto}" no encontrada o inactiva — usa su código/nombre o la lista "INSUMO1 | INSUMO2 | ..." de su receta`,
        });
        continue;
      }

      filasValidas.push({
        fila,
        payload: {
          fincaUuid: finca.uuid,
          fecha,
          tipo,
          medio,
          mezclaUuid: mezcla.uuid,
          almacenUuid: almacen.uuid,
          hectareas,
          observaciones: row.observaciones || null,
        },
      });
    }

    let creadas = 0;
    if (!dryRun) {
      for (const { fila: filaNum, payload } of filasValidas) {
        try {
          await this.create(payload, actorId, user);
          creadas++;
        } catch (err) {
          errores.push({ fila: filaNum, mensaje: err.message });
        }
      }
    }

    return { totalFilas: rows.length, aspersionesCreadas: dryRun ? filasValidas.length : creadas, errores };
  },

  async update(uuid, payload, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);
    assertNoRevisada(aspersion);
    assertNoPreparada(aspersion, 'editarla');
    const partes = validarPartes(payload.partes, payload.hectareas ?? aspersion.hectareas, payload.fecha ?? aspersion.fecha);

    const data = { updatedBy: actorId };

    if (payload.fincaUuid) data.fincaId = (await resolveFinca(payload.fincaUuid)).id;
    if (payload.almacenUuid) {
      const nuevoAlmacen = await resolveAlmacen(payload.almacenUuid);
      assertAlmacenPermitido(user, nuevoAlmacen.id);
      data.almacenId = nuevoAlmacen.id;
    }

    let mezcla = null;
    if (payload.mezclaUuid) {
      mezcla = await resolveMezclaConDosis(payload.mezclaUuid);
      data.mezclaId = mezcla.id;
      if (mezcla.id !== aspersion.mezclaId) await assertInsumosConfigurados(mezcla);
    }
    // Finca orgánica: no se le programa una mezcla convencional (se revisa con la finca y la mezcla que quedarían).
    if (payload.fincaUuid || payload.mezclaUuid) {
      const fincaFinal = await Finca.findByPk(data.fincaId ?? aspersion.fincaId, { attributes: ['nombre', 'tipoAgricultura'] });
      const mezclaFinal = mezcla || (await Mezcla.findByPk(aspersion.mezclaId, { attributes: ['nombre', 'tipoAgricultura'], paranoid: false }));
      assertMezclaParaFinca(mezclaFinal, fincaFinal);
    }

    if (payload.fecha) {
      data.fecha = new Date(payload.fecha).toISOString().slice(0, 10);
      const semana = await semanaRepository.findByFecha(data.fecha);
      data.semanaId = semana?.id || null;
    }

    if (payload.tipo) data.tipo = payload.tipo;
    if (payload.medio) data.medio = payload.medio;
    if (payload.pistaUuid !== undefined) data.pistaId = await resolvePistaId(payload.pistaUuid);
    // Con dron o terrestre no hay pista (solo el avión sale de una pista).
    if (['DRON', 'TERRESTRE'].includes(payload.medio || aspersion.medio)) data.pistaId = null;
    if (payload.observaciones !== undefined) data.observaciones = payload.observaciones || null;
    if (payload.representanteCorbanaNombre !== undefined) data.representanteCorbanaNombre = payload.representanteCorbanaNombre || null;
    if (payload.administradorFincaNombre !== undefined) data.administradorFincaNombre = payload.administradorFincaNombre || null;

    // Si cambia la mezcla o las hectáreas, cambia qué insumos/cantidades
    // teóricas corresponden — hay que recalcular y reemplazar TODAS las
    // filas de componentes (mismo criterio "destruir y recrear" que
    // mezcla.service.js#setComponentes usa para MezclaComponente). Un
    // ajuste anterior por línea no sobrevive a esto, igual que el ajuste
    // del total tampoco sobrevive hoy.
    const hectareas = payload.hectareas !== undefined ? Number(payload.hectareas) : Number(aspersion.hectareas);
    const recalcularComponentes = payload.hectareas !== undefined || mezcla || payload.componentes !== undefined;
    if (recalcularComponentes) {
      data.hectareas = hectareas;
      data.cantidadCalculada = await calcularCantidad(mezcla || aspersion.mezcla, hectareas);
    }
    // Ajuste manual explícito de la cantidad — pisa lo recalculado arriba si
    // ambos vinieron en el mismo payload (ver create()).
    if (payload.cantidad !== undefined) {
      data.cantidadCalculada = Number(payload.cantidad);
    }

    return sequelize.transaction(async (t) => {
      await aspersionProgramacionRepository.update(aspersion, data, { transaction: t });

      if (recalcularComponentes) {
        const componentesReceta = await calcularComponentesReceta(mezcla || aspersion.mezcla, hectareas, { transaction: t });
        // Igual que create(): la cantidad que el operador dejó en pantalla
        // por insumo se guarda en `cantidad`; la teórica de la receta
        // siempre queda en `cantidadCalculada`.
        await aspersionProgramacionRepository.replaceComponentes(
          aspersion.id,
          await construirFilasComponentes({ componentesReceta, payloadComponentes: payload.componentes, actorId, transaction: t }),
          { transaction: t },
        );
      }

      await repartirEnPartes(uuid, partes, actorId, { transaction: t });

      return aspersionProgramacionRepository.findByUuid(uuid, { transaction: t });
    });
  },

  // Ajuste manual de UN insumo puntual — nunca toca `cantidadCalculada`
  // (la referencia teórica de la receta), solo `cantidad` (lo que
  // ejecutar() va a consumir de verdad). Pedido explícito: la pantalla
  // debe poder mostrar siempre ambas.
  async actualizarComponente(aspersionUuid, componenteUuid, cantidad, actorId, user) {
    const aspersion = await this.getByUuid(aspersionUuid, user);
    assertProgramada(aspersion);
    assertNoRevisada(aspersion);
    assertNoPreparada(aspersion);

    const componente = await aspersionProgramacionRepository.findComponenteByUuid(componenteUuid);
    if (!componente || componente.aspersionProgramacionId !== aspersion.id) {
      throw ApiError.notFound('Insumo no encontrado en esta aspersión');
    }

    await aspersionProgramacionRepository.updateComponente(componente, { cantidad: Number(cantidad), updatedBy: actorId });
    return aspersionProgramacionRepository.findByUuid(aspersionUuid);
  },

  // Marca la programación como revisada por el usuario (su firma sale en el aviso), o quita la revisión.
  // Quitar la revisión la devuelve a Programada (editable). Si el aviso ya se había enviado se conserva como enviado: después de
  // editarla y revisarla se puede ejecutar sin reenviarlo (reenviarlo es opcional, con «Reenviar aviso por correo»).
  async revisar(uuid, actorId, user, { quitar = false } = {}) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);
    await aspersionProgramacionRepository.update(
      aspersion,
      quitar ? { revisadoPorId: null, revisadoEn: null } : { revisadoPorId: actorId, revisadoEn: new Date() },
    );
    return aspersionProgramacionRepository.findByUuid(uuid);
  },

  async delete(uuid, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);
    assertNoRevisada(aspersion, 'eliminarla');
    assertNoPreparada(aspersion, 'eliminarla');
    await aspersionProgramacionRepository.softDelete(aspersion, actorId);
  },

  // Cambia la fecha (y la semana) de una aspersión programada, aunque ya esté revisada o enviada: conserva su estado y anuncia la
  // reprogramación por correo a los mismos destinatarios que una cancelación (finca y pista solo si el aviso ya se había enviado).
  // Si el correo falla, la fecha queda cambiada (igual que al cancelar). Devuelve la aspersión y si el correo salió.
  async reprogramar(uuid, { fecha, motivo = null, pdf = null, pdfPista = null }, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);
    const fechaAnterior = String(aspersion.fecha).slice(0, 10);
    const nueva = String(fecha).slice(0, 10);
    const semana = await semanaRepository.findByFecha(nueva);
    await aspersionProgramacionRepository.update(aspersion, { fecha: nueva, semanaId: semana?.id || null, updatedBy: actorId });
    const actualizada = await aspersionProgramacionRepository.findByUuid(uuid);

    let correoEnviado = false;
    const base = {
      numero: actualizada.numero,
      fincaNombre: actualizada.finca?.nombre || '',
      fechaAnterior,
      fecha: nueva,
      semanaCodigo: actualizada.semana?.codigo || '—',
      tipo: actualizada.tipo,
      mezclaNombre: actualizada.mezcla?.nombre || actualizada.mezcla?.codigo || '',
      motivo: motivo?.trim() || null,
    };
    const adjunto = (f) => (f ? [{ filename: f.originalname, content: f.buffer, contentType: 'application/pdf' }] : []);
    // Por separado: la finca (y quienes programaron/revisaron) con su aviso, y la pista con el suyo (solo si el aviso ya se había enviado).
    const correosPista = actualizada.correoEnviadoEn
      ? [...new Set(correosDePista(actualizada.pista).map((c) => String(c || '').trim().toLowerCase()).filter(Boolean))]
      : [];
    try {
      // Lista de la finca SIN los correos de la pista; quien esté configurado en las dos listas recibe los dos correos.
      const configurados = await this.resolverDestinatariosConfigurados(actualizada.fincaId, { sinFinca: !actualizada.correoEnviadoEn });
      const ids = [actualizada.usuarioId, actualizada.revisadoPorId].filter(Boolean);
      const participantes = ids.length ? await User.findAll({ where: { id: ids, estado: true }, attributes: ['email'] }) : [];
      const destinatarios = [...new Set([...configurados, ...participantes.map((u) => u.email)].map((c) => String(c || '').trim().toLowerCase()).filter(Boolean))];
      if (destinatarios.length) {
        await mailService.sendReprogramacionAspersion({ ...base, destinatarios, adjuntos: adjunto(pdf) });
        correoEnviado = true;
      }
    } catch (err) {
      console.error('No se pudo enviar el correo de reprogramación de aspersión:', err.message);
    }
    try {
      if (correosPista.length) {
        await mailService.sendReprogramacionAspersion({ ...base, destinatarios: correosPista, adjuntos: adjunto(pdfPista || pdf) });
        correoEnviado = true;
      }
    } catch (err) {
      console.error('No se pudo enviar el correo de reprogramación a la pista:', err.message);
    }
    return { aspersion: actualizada, correoEnviado };
  },

  // Al cancelar, se avisa automáticamente por correo a los destinatarios
  // configurados para esta finca (Configuración → Programación de
  // Aspersiones → Destinatarios) — sin bloquear la cancelación si no hay
  // nadie configurado o si el envío falla (la cancelación en sí ya quedó
  // guardada; el correo es un aviso adicional, no un requisito).
  // Revierte una ejecución: devuelve al almacén lo que se descontó, anula el comprobante en borrador y la aspersión vuelve a quedar
  // programada con su revisión y aviso, lista para ejecutarse otra vez. En una ejecución parcial se revierte solo esta parte (la
  // parte restante sigue pendiente). No se puede si el comprobante ya está aprobado o agrupa otras partes ejecutadas.
  async revertirEjecucion(uuid, { motivo }, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    if (aspersion.estado !== 'EJECUTADA') throw ApiError.badRequest('Solo se puede revertir una aspersión ejecutada');
    // Programada antes del último inventario físico: su consumo ya quedó en lo contado. Devolverla inflaría el saldo
    // (y al volver a ejecutarla se descontaría dos veces).
    const conteo = await fechaUltimoConteoFisico();
    if (conteo && String(aspersion.fecha).slice(0, 10) < conteo) {
      throw ApiError.badRequest(
        `La aspersión ${aspersion.numero} es anterior al inventario físico del ${conteo.split('-').reverse().join('-')}: su consumo ya quedó en el conteo y no se puede revertir`,
      );
    }

    return sequelize.transaction(async (t) => {
      const parte = await ComprobanteAspersionParte.findOne({
        where: { aspersionProgramacionId: aspersion.id },
        include: [{ model: ComprobanteAspersion, as: 'comprobante', required: true, where: { estado: { [Op.ne]: 'ANULADO' } } }],
        order: [['id', 'DESC']],
        transaction: t,
      });
      const comprobante =
        parte?.comprobante ||
        (await ComprobanteAspersion.findOne({ where: { aspersionProgramacionId: aspersion.id, estado: { [Op.ne]: 'ANULADO' } }, transaction: t }));
      if (comprobante?.estado === 'EMITIDO') {
        throw ApiError.badRequest(`El comprobante ${comprobante.numero} ya está aprobado: anúlalo primero para revertir la ejecución`);
      }
      if (comprobante) {
        const partes = await ComprobanteAspersionParte.count({ where: { comprobanteId: comprobante.id }, transaction: t });
        if (partes > 1) {
          throw ApiError.badRequest(`El comprobante ${comprobante.numero} agrupa varias partes ejecutadas: no se puede revertir solo una`);
        }
      }

      // Devolución al inventario: una entrada por cada salida de esta ejecución.
      const documento = aspersion.movimientoDocumento;
      const salidas = documento ? await MovimientoInventario.findAll({ where: { documento, tipo: 'SALIDA' }, transaction: t }) : [];
      const hoy = new Date().toISOString().slice(0, 10);
      for (const m of salidas) {
        await MovimientoInventario.create(
          {
            documento: `${documento}-REV`.slice(0, 50),
            tipo: 'ENTRADA',
            fecha: hoy,
            almacenId: m.almacenId,
            articuloId: m.articuloId,
            cantidad: m.cantidad,
            cantidadBase: m.cantidadBase,
            unidadId: m.unidadId,
            costoUnitario: m.costoUnitario,
            costoTotal: m.costoTotal,
            observaciones: `Reversión de la aspersión ${aspersion.numero}: ${motivo}`.slice(0, 500),
            usuarioId: actorId,
          },
          { transaction: t },
        );
        await registrarMovimientoEnCache(m.almacenId, m.articuloId, 'ENTRADA', m.cantidadBase, t);
      }

      if (comprobante) {
        await comprobante.update(
          { estado: 'ANULADO', motivoAnulacion: `Ejecución revertida: ${motivo}`.slice(0, 500), anuladoPorId: actorId, anuladoEn: new Date(), updatedBy: actorId },
          { transaction: t },
        );
        // Si hoy se preparó toda la mezcla, la parte restante tenía los insumos descontados: al devolverlos, vuelve a descontarlos.
        await AspersionProgramacion.update(
          { insumosDescontados: false, selloId: null, preparadoPorId: null, preparadoEn: null, bloqueadaSello: false },
          { where: { comprobanteParcialId: comprobante.id, estado: 'PROGRAMADA', insumosDescontados: true }, transaction: t },
        );
      }

      // Dron: con la reversión vuelve al inventario la mezcla preparada; queda programada otra vez, sin preparar ni sello.
      const { articulo: articuloMezclaRev } = await articuloDeMezcla(aspersion, t);
      const soloMezcla = salidas.length > 0 && salidas.every((m) => m.articuloId === articuloMezclaRev?.id);
      // Si lo que vuelve es solo la mezcla (sale al ejecutar), la aspersión sigue preparada y sellada.
      const sinPreparacion = aspersion.selloId && salidas.length && !soloMezcla ? { insumosDescontados: false, selloId: null, preparadoPorId: null, preparadoEn: null, bloqueadaSello: false } : {};
      await aspersionProgramacionRepository.update(
        aspersion,
        { estado: 'PROGRAMADA', fechaEjecucion: null, movimientoDocumento: null, ...sinPreparacion, updatedBy: actorId },
        { transaction: t },
      );
      return {
        aspersion: await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t }),
        devoluciones: salidas.length,
        comprobanteAnulado: comprobante ? comprobante.numero : null,
      };
    });
  },

  // ─── Dron: preparar y sellar la mezcla, verificar el sello ───

  // Prepara la mezcla de una aspersión con dron: sale de inventario TODA la mezcla programada (y la de sus partes pendientes ya
  // divididas no, cada parte es su propia aspersión) y se registra el sello (serial, fecha, hora y foto).
  async preparar(uuid, { serial, fechaSello, horaSello, forzarSaldoNegativo = false, metaFotos }, fotos, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertDron(aspersion);
    // Reintento desde la cola del celular (sin señal la respuesta pudo no llegar): mismo sello ya registrado = ya está hecho.
    if (aspersion.selloId) {
      const previo = await AspersionSello.findByPk(aspersion.selloId);
      if (previo && previo.serial === String(serial || '').trim() && String(previo.fechaSello).slice(0, 10) === fechaSello && previo.horaSello === horaSello) {
        return { requiereConfirmacion: false, advertencias: [], aspersion: await this.getDetalle(uuid, user), yaRegistrado: true };
      }
    }
    assertProgramada(aspersion);
    if (aspersion.selloId) throw ApiError.conflict('La mezcla de esta aspersión ya está preparada y sellada');
    if (!aspersion.componentes?.length) throw ApiError.badRequest('Esta aspersión no tiene insumos guardados — vuelve a programarla');
    const archivos = validarFotosSello(fotos);
    if (!String(serial || '').trim()) throw ApiError.badRequest('Escribe el serial del sello');
    const { mezcla: mezclaPrep, articulo: articuloMezcla } = await articuloDeMezcla(aspersion);
    if (!articuloMezcla) throw ApiError.badRequest(`La mezcla ${mezclaPrep?.nombre || ''} no tiene artículo elaborado en Inventarios: asígnalo en Mezclas`);

    try {
      return await sequelize.transaction(async (t) => {
        const fresh = await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t });
        if (fresh.estado !== 'PROGRAMADA' || fresh.selloId) throw ApiError.conflict('Esta aspersión ya fue preparada o procesada');
        const advertencias = [];
        // Una parte restante que ya trae la mezcla descontada (ejecución parcial anterior) solo se sella, no descuenta otra vez.
        if (!fresh.insumosDescontados) {
          await descontarFilas(fresh, fresh.componentes, fresh.numero, actorId, advertencias, t, 'Preparación de mezcla');
          // Entra al inventario la mezcla preparada, valorizada con lo que costaron sus insumos.
          const cantidad = await cantidadBaseMezcla(mezclaPrep, articuloMezcla, fresh.cantidadCalculada, t);
          const costoInsumos = Number((await MovimientoInventario.sum('costoTotal', { where: { documento: fresh.numero, tipo: 'SALIDA' }, transaction: t })) || 0);
          await moverMezcla(fresh, articuloMezcla, 'ENTRADA', cantidad, cantidad > 0 ? costoInsumos / cantidad : 0, docMezcla(fresh.numero), `Mezcla preparada y sellada ${fresh.numero} — finca ${fresh.finca?.nombre || ''} — sello ${String(serial).trim()}`, actorId, t);
        }
        if (advertencias.length > 0 && !forzarSaldoNegativo) throw new RequiereConfirmacionStockError(advertencias);

        // Parte restante (mezcla ya descontada): el sello nuevo se enlaza con el último sello del mismo ciclo.
        let selloAnteriorId = null;
        if (fresh.insumosDescontados) {
          const cicloUuid = fresh.cicloUuid || fresh.uuid;
          const previa = await AspersionProgramacion.findOne({
            where: { [Op.or]: [{ cicloUuid }, { uuid: cicloUuid }], selloId: { [Op.ne]: null }, id: { [Op.ne]: fresh.id } },
            order: [['id', 'DESC']],
            attributes: ['selloId'],
            transaction: t,
          });
          selloAnteriorId = previa?.selloId ?? null;
        }
        const [principal, ...extra] = await subirFotosSello(fresh, 'sello', archivos, metaFotos, `Sello ${String(serial).trim()}`);
        const sello = await AspersionSello.create(
          {
            aspersionProgramacionId: fresh.id,
            selloAnteriorId,
            serial: String(serial).trim().slice(0, 100),
            fechaSello,
            horaSello,
            ...principal,
            fotosExtra: extra.length ? extra : null,
            createdBy: actorId,
          },
          { transaction: t },
        );
        await aspersionProgramacionRepository.update(
          fresh,
          { selloId: sello.id, insumosDescontados: true, preparadoPorId: actorId, preparadoEn: new Date(), bloqueadaSello: false, updatedBy: actorId },
          { transaction: t },
        );
        return { requiereConfirmacion: false, advertencias: [], aspersion: await this.getDetalleTx(uuid, t) };
      });
    } catch (err) {
      if (err instanceof RequiereConfirmacionStockError) return { requiereConfirmacion: true, advertencias: err.advertencias, aspersion: null };
      throw err;
    }
  },

  // Volver a sellar la mezcla (se abrió el tanque, se cambió el sello…): sello nuevo enlazado al actual, sin mover inventario.
  // Hay que verificar el sello nuevo antes de ejecutar.
  async resellar(uuid, { serial, fechaSello, horaSello, metaFotos }, fotos, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertDron(aspersion);
    assertProgramada(aspersion);
    if (!aspersion.selloId) throw ApiError.badRequest('Esta aspersión todavía no tiene la mezcla preparada y sellada');
    if (aspersion.bloqueadaSello) throw ApiError.badRequest('El sello tiene una novedad sin resolver: un supervisor debe resolverla primero');
    const actual = await AspersionSello.findByPk(aspersion.selloId);
    // Reintento desde la cola: el mismo sello ya quedó registrado.
    if (actual && actual.serial === String(serial || '').trim() && String(actual.fechaSello).slice(0, 10) === fechaSello && actual.horaSello === horaSello) {
      return this.getDetalle(uuid, user);
    }
    const archivos = validarFotosSello(fotos);
    if (!String(serial || '').trim()) throw ApiError.badRequest('Escribe el serial del sello');
    const [principal, ...extra] = await subirFotosSello(aspersion, 'sello', archivos, metaFotos, `Sello ${String(serial).trim()} (resellado)`);
    await sequelize.transaction(async (t) => {
      const sello = await AspersionSello.create(
        {
          aspersionProgramacionId: aspersion.id,
          selloAnteriorId: aspersion.selloId,
          serial: String(serial).trim().slice(0, 100),
          fechaSello,
          horaSello,
          ...principal,
          fotosExtra: extra.length ? extra : null,
          createdBy: actorId,
        },
        { transaction: t },
      );
      await aspersionProgramacionRepository.update(aspersion, { selloId: sello.id, updatedBy: actorId }, { transaction: t });
    });
    return this.getDetalle(uuid, user);
  },

  // Detalle dentro de una transacción (sin pasar por el chequeo de almacén, ya hecho).
  async getDetalleTx(uuid, transaction) {
    const a = await aspersionProgramacionRepository.findByUuid(uuid, { transaction });
    a.setDataValue('sello', await infoSello(a, { transaction }));
    return a;
  },

  // Deshace la preparación (mezcla mal hecha, sello roto…): devuelve al inventario lo que salió al preparar y quita el sello. Solo
  // mientras ninguna parte del sello se haya ejecutado.
  async revertirPreparacion(uuid, { motivo }, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertDron(aspersion);
    assertProgramada(aspersion);
    if (!aspersion.selloId) throw ApiError.badRequest('Esta aspersión no tiene la mezcla preparada');
    const sello = await AspersionSello.findByPk(aspersion.selloId);
    if (sello.aspersionProgramacionId !== aspersion.id) {
      throw ApiError.badRequest('Esta es la parte restante de una aspersión ya ejecutada: su mezcla se preparó antes y no se puede revertir aquí');
    }
    // Resellado de una parte restante: solo se quita el sello nuevo (la mezcla ya estaba descontada, no se devuelve nada).
    if (sello.selloAnteriorId && !(await MovimientoInventario.findOne({ where: { documento: aspersion.numero, tipo: 'SALIDA' }, attributes: ['id'] }))) {
      await aspersionProgramacionRepository.update(aspersion, { selloId: null, preparadoPorId: null, preparadoEn: null, bloqueadaSello: false, updatedBy: actorId });
      return { aspersion: await this.getDetalle(uuid, user), devoluciones: 0 };
    }
    return sequelize.transaction(async (t) => {
      const ejecutadas = await AspersionProgramacion.count({ where: { selloId: sello.id, estado: 'EJECUTADA' }, transaction: t });
      if (ejecutadas) throw ApiError.badRequest('Ya se asperjó parte de esta mezcla: no se puede revertir la preparación');
      const salidas = await MovimientoInventario.findAll({ where: { documento: aspersion.numero, tipo: 'SALIDA' }, transaction: t });
      const hoy = new Date().toISOString().slice(0, 10);
      for (const m of salidas) {
        await MovimientoInventario.create(
          {
            documento: `${aspersion.numero}-RPREP`.slice(0, 50),
            tipo: 'ENTRADA',
            fecha: hoy,
            almacenId: m.almacenId,
            articuloId: m.articuloId,
            cantidad: m.cantidad,
            cantidadBase: m.cantidadBase,
            unidadId: m.unidadId,
            costoUnitario: m.costoUnitario,
            costoTotal: m.costoTotal,
            observaciones: `Reversión de la preparación de la mezcla ${aspersion.numero}: ${motivo}`.slice(0, 500),
            usuarioId: actorId,
          },
          { transaction: t },
        );
        await registrarMovimientoEnCache(m.almacenId, m.articuloId, 'ENTRADA', m.cantidadBase, t);
      }
      // Sale del inventario la mezcla que entró al preparar.
      const entradaMezcla = await MovimientoInventario.findOne({ where: { documento: docMezcla(aspersion.numero), tipo: 'ENTRADA' }, transaction: t });
      if (entradaMezcla) {
        await MovimientoInventario.create(
          {
            documento: `${aspersion.numero}-RPREP`.slice(0, 50),
            tipo: 'SALIDA',
            fecha: hoy,
            almacenId: entradaMezcla.almacenId,
            articuloId: entradaMezcla.articuloId,
            cantidad: entradaMezcla.cantidad,
            cantidadBase: entradaMezcla.cantidadBase,
            unidadId: entradaMezcla.unidadId,
            costoUnitario: entradaMezcla.costoUnitario,
            costoTotal: entradaMezcla.costoTotal,
            observaciones: `Reversión de la preparación de la mezcla ${aspersion.numero}: ${motivo}`.slice(0, 500),
            usuarioId: actorId,
          },
          { transaction: t },
        );
        await registrarMovimientoEnCache(entradaMezcla.almacenId, entradaMezcla.articuloId, 'SALIDA', entradaMezcla.cantidadBase, t);
        await entradaMezcla.update({ documento: `${aspersion.numero}-MEZ0`.slice(0, 50) }, { transaction: t });
      }
      // El documento de las salidas cambia para que una nueva preparación o la reversión de una ejecución no las vuelva a tomar.
      if (salidas.length) {
        await MovimientoInventario.update({ documento: `${aspersion.numero}-PREP0`.slice(0, 50) }, { where: { id: salidas.map((m) => m.id) }, transaction: t });
      }
      await aspersionProgramacionRepository.update(
        aspersion,
        { selloId: null, insumosDescontados: false, preparadoPorId: null, preparadoEn: null, bloqueadaSello: false, updatedBy: actorId },
        { transaction: t },
      );
      return { aspersion: await this.getDetalleTx(uuid, t), devoluciones: salidas.length };
    });
  },

  // Verificación del sello antes de asperjar (o de reanudar una parte restante): foto nueva + NORMAL / NOVEDAD.
  async verificarSello(uuid, { resultado, observacion, metaFotos, uuid: verificacionUuid }, fotos, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    // `uuid` lo genera el celular: si la verificación ya llegó (reintento de la cola sin señal), no se repite.
    if (verificacionUuid && (await AspersionSelloVerificacion.findOne({ where: { uuid: verificacionUuid } }))) return this.getDetalle(uuid, user);
    assertDron(aspersion);
    assertProgramada(aspersion);
    if (!estaPreparada(aspersion)) throw ApiError.badRequest('La mezcla de esta aspersión todavía no está preparada y sellada');
    if (aspersion.bloqueadaSello) throw ApiError.badRequest('El sello tiene una novedad sin resolver: un supervisor debe resolverla primero');
    const archivos = validarFotosSello(fotos);
    if (resultado === 'NOVEDAD' && !String(observacion || '').trim()) throw ApiError.badRequest('Describe la novedad del sello');
    const [principal, ...extra] = await subirFotosSello(aspersion, 'verificacion', archivos, metaFotos, `Verificación del sello · ${resultado === 'NOVEDAD' ? 'con novedad' : 'normal'}`);
    await sequelize.transaction(async (t) => {
      await AspersionSelloVerificacion.create(
        {
          ...(verificacionUuid ? { uuid: verificacionUuid } : {}),
          aspersionProgramacionId: aspersion.id,
          selloId: aspersion.selloId,
          resultado,
          observacion: String(observacion || '').trim() || null,
          ...principal,
          fotosExtra: extra.length ? extra : null,
          createdBy: actorId,
        },
        { transaction: t },
      );
      if (resultado === 'NOVEDAD') await aspersionProgramacionRepository.update(aspersion, { bloqueadaSello: true, updatedBy: actorId }, { transaction: t });
    });
    if (resultado === 'NOVEDAD') {
      pushService.enviarAPermiso(
        PERMISSIONS.SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD,
        {
          titulo: `Novedad en el sello de ${aspersion.numero}`,
          cuerpo: `${aspersion.finca?.nombre || 'Finca'}: ${String(observacion).trim().slice(0, 120)}`,
          data: { tipo: 'ASPERSION_SELLO_NOVEDAD', aspersionUuid: aspersion.uuid },
        },
        { fincaId: aspersion.fincaId ?? null, excluirUserId: actorId },
      );
    }
    return this.getDetalle(uuid, user);
  },

  // Un supervisor resuelve la novedad: se desbloquea, pero hay que volver a verificar el sello (normal) antes de asperjar. Si el sello
  // estaba adulterado de verdad, lo que corresponde es revertir la preparación.
  async resolverNovedad(uuid, { resolucion }, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    if (!aspersion.bloqueadaSello) throw ApiError.badRequest('Esta aspersión no tiene novedades del sello pendientes');
    await sequelize.transaction(async (t) => {
      await AspersionSelloVerificacion.update(
        { resueltaPorId: actorId, resueltaEn: new Date(), resolucion: String(resolucion).trim() },
        { where: { aspersionProgramacionId: aspersion.id, resultado: 'NOVEDAD', resueltaEn: null }, transaction: t },
      );
      await aspersionProgramacionRepository.update(aspersion, { bloqueadaSello: false, updatedBy: actorId }, { transaction: t });
    });
    return this.getDetalle(uuid, user);
  },

  // Trazabilidad de los sellos de dron: por cada sello, quién lo puso, en qué aspersión, cada verificación (con novedades y su
  // resolución) y las partes que lo usaron (ejecutadas o pendientes). Si la preparación se revirtió, el sello queda como "revertido".
  async trazabilidadSellos(query, user) {
    const usuario = { model: User, attributes: ['uuid', 'nombre', 'apellido', 'usuario'] };
    const permitidos = getAlmacenIdsPermitidas(user);
    const whereAsp = {};
    if (permitidos !== null && permitidos !== undefined) whereAsp.almacenId = { [Op.in]: permitidos };
    const where = {};
    if (query.fechaDesde || query.fechaHasta) {
      where.fechaSello = {};
      if (query.fechaDesde) where.fechaSello[Op.gte] = query.fechaDesde;
      if (query.fechaHasta) where.fechaSello[Op.lte] = query.fechaHasta;
    }
    if (query.selloUuid) where.uuid = query.selloUuid;
    const busqueda = String(query.search || '').trim();
    if (busqueda) where[Op.or] = [{ serial: { [Op.like]: `%${busqueda}%` } }, { '$aspersion.numero$': { [Op.like]: `%${busqueda}%` } }];
    const sellos = await AspersionSello.findAll({
      where,
      include: [
        { ...usuario, as: 'selladoPor' },
        { model: AspersionProgramacion, as: 'aspersion', where: whereAsp, paranoid: false, attributes: ['uuid', 'numero', 'fincaId'], include: [{ model: Finca, as: 'finca', attributes: ['nombre'] }] },
      ],
      order: [['fechaSello', 'DESC'], ['id', 'DESC']],
      limit: 300,
    });
    if (!sellos.length) return [];
    const ids = sellos.map((s) => s.id);
    const atributosParte = ['id', 'uuid', 'numero', 'estado', 'cicloParte', 'fecha', 'fechaEjecucion', 'hectareas', 'bloqueadaSello', 'selloId'];
    const [verificaciones, partes] = await Promise.all([
      AspersionSelloVerificacion.findAll({
        where: { selloId: { [Op.in]: ids } },
        include: [{ ...usuario, as: 'verificadoPor' }, { ...usuario, as: 'resueltaPor' }, { model: AspersionProgramacion, as: 'aspersion', paranoid: false, attributes: ['numero', 'cicloParte'] }],
        order: [['id', 'ASC']],
      }),
      AspersionProgramacion.findAll({ where: { selloId: { [Op.in]: ids } }, attributes: atributosParte, order: [['cicloParte', 'ASC'], ['id', 'ASC']] }),
    ]);
    return sellos.map((s) => {
      const usos = partes.filter((p) => p.selloId === s.id);
      return {
        uuid: s.uuid,
        serial: s.serial,
        fechaSello: s.fechaSello,
        horaSello: s.horaSello,
        fotos: 1 + (s.fotosExtra?.length || 0),
        selladoPor: s.selladoPor,
        selladoEn: s.get('created_at') ?? s.createdAt,
        aspersion: { uuid: s.aspersion?.uuid, numero: s.aspersion?.numero, finca: s.aspersion?.finca?.nombre },
        estado: !usos.length ? 'REVERTIDO' : usos.some((p) => p.bloqueadaSello) ? 'BLOQUEADO' : usos.every((p) => p.estado === 'EJECUTADA') ? 'USADO' : 'EN_USO',
        verificaciones: verificaciones
          .filter((v) => v.selloId === s.id)
          .map((v) => ({
            uuid: v.uuid,
            resultado: v.resultado,
            observacion: v.observacion,
            fotos: 1 + (v.fotosExtra?.length || 0),
            verificadoPor: v.verificadoPor,
            verificadoEn: v.get('created_at') ?? v.createdAt,
            resueltaPor: v.resueltaPor,
            resueltaEn: v.resueltaEn,
            resolucion: v.resolucion,
            aspersionNumero: v.aspersion?.numero,
          })),
        partes: usos.map((p) => ({ uuid: p.uuid, numero: p.numero, estado: p.estado, cicloParte: p.cicloParte, fechaEjecucion: p.fechaEjecucion, hectareas: p.hectareas })),
      };
    });
  },

  // Foto de un sello o de una verificación (la ven quienes verifican/ejecutan y quienes resuelven novedades).
  // `indice`: 0 = la primera foto, 1 y 2 = las adicionales.
  async fotoSello(fotoUuid, indice = 0) {
    const registro = (await AspersionSello.findOne({ where: { uuid: fotoUuid } })) || (await AspersionSelloVerificacion.findOne({ where: { uuid: fotoUuid } }));
    const idDrive = indice ? registro?.fotosExtra?.[indice - 1]?.idDrive : registro?.idDrive;
    if (!idDrive) throw ApiError.notFound('Foto no encontrada');
    return descargarArchivoDeDrive(idDrive);
  },

  async cancelar(uuid, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);
    assertNoPreparada(aspersion, 'cancelarla');
    // `correoEnviadoEn` se reinicia: el aviso que se había mandado ya no
    // aplica (la aspersión no va a pasar), así que el estado de envío
    // vuelve a "pendiente" — el correo de cancelación automático de abajo
    // sí sale, pero el ícono de correo en la fila debe reflejar que este
    // aviso concreto (el nuevo, de cancelación) todavía no se reenvía a
    // mano si hiciera falta.
    // `correoEnviadoEn` se conserva: indica si el aviso llegó a enviarse, y de eso depende a quién se le avisa la cancelación.
    await aspersionProgramacionRepository.update(aspersion, { estado: 'CANCELADA', updatedBy: actorId });
    const actualizada = await aspersionProgramacionRepository.findByUuid(uuid);

    try {
      const destinatarios = await this.destinatariosCancelacion(actualizada);
      if (destinatarios.length) {
        await mailService.sendCancelacionAspersion({
          destinatarios,
          fincaNombre: actualizada.finca?.nombre || '',
          fecha: actualizada.fecha,
          semanaCodigo: actualizada.semana?.codigo || '—',
          tipo: actualizada.tipo,
          mezclaNombre: actualizada.mezcla?.nombre || actualizada.mezcla?.codigo || '',
        });
      }
    } catch (err) {
      console.error('No se pudo enviar el correo de cancelación de aspersión:', err.message);
    }

    return actualizada;
  },

  // Marca la aspersión como ejecutada y descuenta los insumos de la mezcla
  // usada (nunca el "saldo" del elaborado en sí — ver
  // stock.helper.js#consumirStockConReceta, mismo invariante que
  // Elaboraciones/Mezclas: "un elaborado nunca tiene saldo propio").
  // ─── Ciclos (una aplicación en varias partes/días) ───

  // Todas las partes del ciclo de una aspersión, en orden.
  // Historial de cambios de la aspersión (ver database/models/aspersionHistorial.js), del más reciente al más antiguo,
  // con los ids traducidos a nombres.
  async historial(uuid, user) {
    const aspersion = await this.getByUuid(uuid, user);
    const filas = await sequelize.query(
      `SELECT h.id, h.accion, h.cambios, h.created_at fecha, u.nombre usuario
         FROM aspersion_historial h LEFT JOIN users u ON u.id = h.usuario_id
        WHERE h.aspersion_programacion_id = ? ORDER BY h.created_at DESC, h.id DESC`,
      { replacements: [aspersion.id], type: sequelize.QueryTypes.SELECT },
    );
    const parse = (c) => (typeof c === 'string' ? JSON.parse(c) : c) || [];
    const ids = { fincaId: new Set(), mezclaId: new Set(), almacenId: new Set(), pistaId: new Set(), revisadoPorId: new Set(), articuloId: new Set() };
    for (const f of filas) for (const c of parse(f.cambios)) {
      const k = c.campo === 'insumo' ? 'articuloId' : c.campo;
      if (!ids[k]) continue;
      if (c.campo === 'insumo') ids.articuloId.add(c.articuloId);
      else for (const v of [c.anterior, c.nuevo]) if (v !== null && v !== undefined) ids[k].add(v);
    }
    const nombres = {};
    const tablas = { fincaId: 'fincas', mezclaId: 'mezclas', almacenId: 'almacenes', pistaId: 'pistas', revisadoPorId: 'users', articuloId: 'articulos' };
    for (const [k, set] of Object.entries(ids)) {
      nombres[k] = {};
      if (!set.size) continue;
      const rows = await sequelize.query(`SELECT id, nombre FROM ${tablas[k]} WHERE id IN (?)`, { replacements: [[...set]], type: sequelize.QueryTypes.SELECT });
      for (const r of rows) nombres[k][r.id] = r.nombre;
    }
    const ETIQUETA = {
      fecha: 'Fecha', fincaId: 'Finca', hectareas: 'Hectáreas', mezclaId: 'Mezcla', almacenId: 'Bodega', medio: 'Medio', pistaId: 'Pista',
      tipo: 'Tipo', cantidadCalculada: 'Cantidad de mezcla', estado: 'Estado', fechaEjecucion: 'Fecha de ejecución', observaciones: 'Observaciones',
      revisadoPorId: 'Revisada por', correoEnviadoEn: 'Aviso enviado', insumosDescontados: 'Insumos descontados', selloId: 'Sello',
      bloqueadaSello: 'Bloqueada por sello', cicloUuid: 'Ciclo', representanteCorbanaNombre: 'Representante Corbana', administradorFincaNombre: 'Administrador de finca',
    };
    const texto = (campo, v) => {
      if (v === null || v === undefined || v === '') return '—';
      if (nombres[campo]) return nombres[campo][v] || `#${v}`;
      if (typeof v === 'boolean' || v === 0 || v === 1) {
        if (['insumosDescontados', 'bloqueadaSello'].includes(campo)) return v ? 'Sí' : 'No';
      }
      if (campo === 'correoEnviadoEn') return 'Sí';
      if (campo === 'selloId') return 'Con sello';
      if (Array.isArray(v)) return v.join(', ');
      if (typeof v === 'object') return JSON.stringify(v);
      return String(v);
    };
    return filas.map((f) => ({
      id: f.id,
      accion: f.accion,
      fecha: f.fecha,
      usuario: f.usuario || 'Sistema',
      cambios: parse(f.cambios).map((c) =>
        c.campo === 'insumo'
          ? { campo: `Insumo${c.adicional ? ' adicional' : ''}: ${nombres.articuloId[c.articuloId] || `#${c.articuloId}`}`, anterior: c.anterior === null || c.anterior === undefined ? '—' : String(c.anterior), nuevo: c.nuevo === null || c.nuevo === undefined ? '—' : String(c.nuevo) }
          : { campo: ETIQUETA[c.campo] || c.campo, anterior: texto(c.campo, c.anterior), nuevo: texto(c.campo, c.nuevo) },
      ),
    }));
  },

  async getCiclo(uuid, user) {
    const aspersion = await this.getByUuid(uuid, user);
    const partes = await AspersionProgramacion.findAll({
      where: { cicloUuid: aspersion.cicloUuid || aspersion.uuid },
      include: [{ model: Mezcla, as: 'mezcla', paranoid: false, attributes: ['uuid', 'nombre', 'codigo'] }],
      order: [['fecha', 'ASC'], ['id', 'ASC']],
    });
    return partes.map((p) => ({
      uuid: p.uuid,
      numero: p.numero,
      fecha: p.fecha,
      hectareas: Number(p.hectareas),
      estado: p.estado,
      cicloParte: p.cicloParte,
      mezcla: p.mezcla?.nombre || p.mezcla?.codigo || '—',
      actual: p.uuid === aspersion.uuid,
      correoEnviadoEn: p.correoEnviadoEn,
    }));
  },

  // Aspersiones de la misma finca que se pueden unir al ciclo de esta (cercanas en el tiempo, de otro ciclo).
  async candidatasCiclo(uuid, user) {
    const aspersion = await this.getByUuid(uuid, user);
    const desde = sumarDias(aspersion.fecha, -30);
    const hasta = sumarDias(aspersion.fecha, 30);
    const filas = await AspersionProgramacion.findAll({
      where: {
        fincaId: aspersion.fincaId,
        estado: { [Op.ne]: 'CANCELADA' },
        fecha: { [Op.between]: [desde, hasta] },
        cicloUuid: { [Op.ne]: aspersion.cicloUuid || aspersion.uuid },
      },
      include: [{ model: Mezcla, as: 'mezcla', paranoid: false, attributes: ['uuid', 'nombre', 'codigo'] }],
      order: [['fecha', 'DESC'], ['id', 'DESC']],
    });
    return filas.map((p) => ({
      uuid: p.uuid,
      numero: p.numero,
      fecha: p.fecha,
      hectareas: Number(p.hectareas),
      estado: p.estado,
      cicloParte: p.cicloParte,
      mezcla: p.mezcla?.nombre || p.mezcla?.codigo || '—',
    }));
  },

  // "Estas dos son del mismo ciclo": válido también para aspersiones ya EJECUTADAS (corrección posterior).
  async unirCiclo(uuid, otraUuid, actorId, user) {
    const a = await this.getByUuid(uuid, user);
    const b = await this.getByUuid(otraUuid, user);
    if (a.id === b.id) throw ApiError.badRequest('Elige otra aspersión');
    await sequelize.transaction(async (t) => {
      await unirCicloInterno(a, b, actorId, { transaction: t });
    });
    return this.getCiclo(uuid, user);
  },

  // "Esta no es del mismo ciclo": la aspersión queda con un ciclo propio y se renumera el que queda.
  async separarCiclo(uuid, actorId, user) {
    const aspersion = await this.getByUuid(uuid, user);
    const cicloViejo = aspersion.cicloUuid || aspersion.uuid;
    await sequelize.transaction(async (t) => {
      const fila = await AspersionProgramacion.findOne({ where: { id: aspersion.id }, transaction: t });
      // Si es la que da nombre al ciclo (ciclo_uuid = su uuid) y hay más partes, el ciclo viejo pasa a la más antigua restante.
      const resto = await AspersionProgramacion.findAll({ where: { cicloUuid: cicloViejo, id: { [Op.ne]: fila.id } }, order: [['fecha', 'ASC'], ['id', 'ASC']], transaction: t });
      await fila.update({ cicloUuid: fila.uuid, cicloParte: 1, updatedBy: actorId }, { transaction: t });
      if (resto.length) {
        const nuevoViejo = resto[0].uuid;
        for (const r of resto) await r.update({ cicloUuid: nuevoViejo }, { transaction: t });
        await renumerarCiclo(nuevoViejo, { transaction: t });
      }
    });
    return this.getCiclo(uuid, user);
  },

  // `forzarSaldoNegativo`: mismo patrón warn+force ya usado en todo el
  // módulo de inventario — si algún insumo no alcanza, no bloquea de una,
  // junta la advertencia y devuelve `{ requiereConfirmacion: true }` sin
  // escribir nada hasta que se confirme.
  // `insumosAdicionales`: insumos que se agregaron en campo al ejecutar ([{ articuloUuid, cantidad, unidadUuid? }]); se suman a la
  // aspersión como adicionales (solo a lo ejecutado, no a la parte restante) y se descuentan con los demás.
  async ejecutar(uuid, actorId, { forzarSaldoNegativo = false, comprobante: datosComprobante, insumosAdicionales = [] } = {}, user) {
    const aspersion = await this.getByUuid(uuid, user);
    assertProgramada(aspersion);

    if (!aspersion.componentes?.length) {
      throw ApiError.badRequest('Esta aspersión no tiene insumos guardados — vuelve a programarla');
    }
    // Dron: solo con la mezcla preparada y el sello verificado (normal) para esta parte.
    if (esDron(aspersion)) {
      if (!estaPreparada(aspersion)) throw ApiError.badRequest('Primero prepara y sella la mezcla de esta aspersión con dron');
      if (aspersion.bloqueadaSello) throw ApiError.badRequest('El sello de esta mezcla tiene una novedad sin resolver: la aspersión está bloqueada');
      const sello = await infoSello(aspersion);
      if (!sello?.verificada) throw ApiError.badRequest('Antes de asperjar verifica el sello de la mezcla (foto del sello y confirmación)');
      if (insumosAdicionales?.length) throw ApiError.badRequest('La mezcla ya está preparada y sellada: no se pueden agregar insumos adicionales');
      if (datosComprobante?.cantidadesAjustadas?.length) throw ApiError.badRequest('La mezcla ya está preparada y sellada: sus cantidades no se pueden modificar');
    }
    // Flujo: Programada → Revisada → Enviada → Ejecutada. Solo se ejecuta con el aviso ya enviado, salvo los roles con el permiso
    // «ejecutar sin aviso» (p. ej. Director de Sanidad). El administrador siempre puede.
    const sinAvisoPermitido =
      (user?.roles || []).includes(ROLES.ADMINISTRADOR) || (user?.permissions || []).includes(PERMISSIONS.SANIDAD_ASPERSIONES_EJECUTAR_SIN_AVISO);
    if (!aspersion.correoEnviadoEn && !sinAvisoPermitido) {
      throw ApiError.badRequest(
        aspersion.revisadoPorId
          ? 'Primero envía el aviso de esta aspersión; después se puede ejecutar'
          : 'Primero revisa la aspersión y envía el aviso; después se puede ejecutar',
      );
    }

    try {
      const resultado = await sequelize.transaction(async (t) => {
        let fresh = await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t });
        if (fresh.estado !== 'PROGRAMADA') throw ApiError.conflict('Esta aspersión ya fue procesada');

        // Ejecución parcial: menos hectáreas que las programadas → parte restante pendiente en el mismo ciclo.
        const aplicadas = Number(datosComprobante?.hectareasAplicadas);
        let parteRestante = null;
        const hectareasProgramadasTotal = Number(fresh.hectareas);
        const esParcial = Number.isFinite(aplicadas) && aplicadas > 0 && aplicadas < Number(fresh.hectareas);
        const ajustes = datosComprobante?.cantidadesAjustadas || [];
        if (ajustes.length && fresh.insumosDescontados) throw ApiError.badRequest('La mezcla de esta parte ya se descontó: sus cantidades no se pueden modificar');
        const aplicarAjustes = async () => {
          for (const a of ajustes) {
            const c = fresh.componentes.find((x) => x.uuid === a.componenteUuid);
            if (!c) throw ApiError.badRequest('Uno de los insumos modificados no pertenece a esta aspersión');
            await AspersionCantidadAjuste.create(
              {
                aspersionProgramacionId: fresh.id,
                articuloNombre: c.articulo?.nombre || '—',
                unidadSimbolo: c.unidad?.simbolo || null,
                cantidadAnterior: c.cantidad,
                cantidadNueva: a.cantidad,
                usuarioId: actorId,
              },
              { transaction: t },
            );
            await aspersionProgramacionRepository.updateComponente(c, { cantidad: a.cantidad, updatedBy: actorId }, { transaction: t });
          }
        };
        // Preparando solo lo de hoy el ajuste es de hoy y la parte restante no cambia; si no, es de toda la mezcla y se reparte.
        const ajusteDeHoy = esParcial && datosComprobante?.prepararTodo !== true;
        if (!ajusteDeHoy) await aplicarAjustes();
        if (esParcial) {
          parteRestante = await dividirParteParcial(fresh, aplicadas, datosComprobante?.fechaParteRestante, actorId, {
            transaction: t,
            prepararTodo: datosComprobante?.prepararTodo === true,
          });
          fresh = await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t });
          if (ajusteDeHoy) await aplicarAjustes();
        }

        const adicionalesNuevos = new Set();
        if (insumosAdicionales?.length) {
          const yaEstan = new Set(fresh.componentes.map((c) => c.articulo?.uuid));
          const vistos = new Set();
          for (const extra of insumosAdicionales) {
            if (yaEstan.has(extra.articuloUuid) || vistos.has(extra.articuloUuid)) {
              throw ApiError.badRequest('Un insumo adicional ya está en la aspersión o está repetido');
            }
            vistos.add(extra.articuloUuid);
            const fila = await filaInsumoAdicional(extra, actorId, { transaction: t });
            await AspersionProgramacionComponente.create({ ...fila, aspersionProgramacionId: fresh.id }, { transaction: t });
            adicionalesNuevos.add(fila.articuloId);
            const articuloAdicional = await Articulo.findByPk(fila.articuloId, { attributes: ['nombre'], transaction: t });
            const unidadAdicional = fila.unidadId ? await UnidadMedida.findByPk(fila.unidadId, { attributes: ['simbolo'], transaction: t }) : null;
            await AspersionCantidadAjuste.create(
              {
                aspersionProgramacionId: fresh.id,
                articuloNombre: articuloAdicional?.nombre || '—',
                unidadSimbolo: unidadAdicional?.simbolo || null,
                cantidadAnterior: null,
                cantidadNueva: fila.cantidad,
                usuarioId: actorId,
              },
              { transaction: t },
            );
          }
          fresh = await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t });
        }

        const documento = fresh.numero;
        const advertencias = [];

        // Se consume EXACTAMENTE lo que quedó guardado al programar (`fila.
        // cantidad`, que puede ser el valor de la receta o un ajuste manual
        // por línea) — no se recalcula desde la receta en vivo de la
        // mezcla, así un cambio posterior a la receta no afecta una
        // aspersión ya programada.
        // Parte con la mezcla ya preparada: solo se descuentan los adicionales nuevos. Si hoy se prepara toda la mezcla, se descuenta
        // también lo de la parte restante.
        const aDescontar = fresh.insumosDescontados ? fresh.componentes.filter((c) => adicionalesNuevos.has(c.articuloId)) : [...fresh.componentes];
        if (parteRestante && datosComprobante?.prepararTodo === true && !fresh.insumosDescontados) {
          const restante = await aspersionProgramacionRepository.findByUuid(parteRestante.uuid, { transaction: t });
          aDescontar.push(...restante.componentes);
        }
        await descontarFilas(fresh, aDescontar, documento, actorId, advertencias, t);
        // Dron con la mezcla preparada: sale del inventario la mezcla de esta parte (solo si la preparación le dio entrada; las
        // preparadas antes de este cambio no tienen stock de mezcla).
        if (esDron(fresh) && fresh.selloId) {
          // La entrada de la mezcla está en la aspersión que se preparó; si el tanque se reselló, se sigue la cadena de sellos.
          let entrada = null;
          let sello = await AspersionSello.findByPk(fresh.selloId, { attributes: ['aspersionProgramacionId', 'selloAnteriorId'], transaction: t });
          for (let vueltas = 0; sello && !entrada && vueltas < 20; vueltas++) {
            const original = await AspersionProgramacion.findByPk(sello.aspersionProgramacionId, { attributes: ['numero'], transaction: t });
            entrada = original ? await MovimientoInventario.findOne({ where: { documento: docMezcla(original.numero), tipo: 'ENTRADA' }, transaction: t }) : null;
            sello = !entrada && sello.selloAnteriorId ? await AspersionSello.findByPk(sello.selloAnteriorId, { attributes: ['aspersionProgramacionId', 'selloAnteriorId'], transaction: t }) : null;
          }
          if (entrada) {
            const { mezcla, articulo } = await articuloDeMezcla(fresh, t);
            if (articulo && articulo.id === entrada.articuloId) {
              const cantidad = await cantidadBaseMezcla(mezcla, articulo, fresh.cantidadCalculada, t);
              await moverMezcla(fresh, articulo, 'SALIDA', cantidad, Number(entrada.costoUnitario) || 0, documento, `Aspersión ${documento} — finca ${fresh.finca?.nombre || ''} — mezcla aplicada`, actorId, t);
            }
          }
        }

        if (advertencias.length > 0 && !forzarSaldoNegativo) {
          throw new RequiereConfirmacionStockError(advertencias);
        }

        await aspersionProgramacionRepository.update(
          fresh,
          {
            estado: 'EJECUTADA',
            fechaEjecucion: new Date().toISOString().slice(0, 10),
            movimientoDocumento: documento,
            updatedBy: actorId,
          },
          { transaction: t },
        );

        // Comprobante de aplicación en BORRADOR, en la misma transacción: si
        // algo falla, no queda ejecutada una aspersión sin su comprobante.
        const comprobante = await comprobanteAspersionService.crearBorradorDesdeEjecucion(fresh, { ...datosComprobante, hectareasProgramadasTotal }, actorId, { transaction: t });
        // Una sola aspersión, un solo comprobante: la parte restante se sumará a este al ejecutarse.
        if (parteRestante) await AspersionProgramacion.update({ comprobanteParcialId: comprobante.id }, { where: { id: parteRestante.id }, transaction: t });
        // Programada en partes desde el inicio: las demás partes pendientes también se suman a este comprobante.
        const delCiclo = fresh.cicloUuid
          ? await AspersionProgramacion.findAll({ where: { cicloUuid: fresh.cicloUuid, id: { [Op.ne]: fresh.id } }, attributes: ['id', 'estado', 'hectareas', 'observaciones', 'comprobanteParcialId'], transaction: t })
          : [];
        const esPorPartes = delCiclo.some((p) => /^Parte restante de /.test(p.observaciones || ''));
        const sinVincular = esPorPartes ? delCiclo.filter((p) => p.estado === 'PROGRAMADA' && !p.comprobanteParcialId && p.id !== parteRestante?.id) : [];
        if (sinVincular.length) {
          await AspersionProgramacion.update({ comprobanteParcialId: comprobante.id }, { where: { id: sinVincular.map((p) => p.id) }, transaction: t });
          await comprobante.update(
            { hectareasProgramadas: Number(comprobante.hectareasProgramadas) + sinVincular.reduce((s, p) => s + Number(p.hectareas), 0) },
            { transaction: t },
          );
        }

        // "Esta aspersión es del mismo ciclo que otra" (misma finca): se unen en un solo ciclo.
        if (datosComprobante?.cicloConAspersionUuid) {
          const otra = await AspersionProgramacion.findOne({ where: { uuid: datosComprobante.cicloConAspersionUuid }, transaction: t });
          if (!otra) throw ApiError.notFound('La aspersión con la que se une el ciclo no existe');
          await unirCicloInterno(fresh, otra, actorId, { transaction: t });
        }

        return {
          requiereConfirmacion: false,
          advertencias: [],
          aspersion: await aspersionProgramacionRepository.findByUuid(uuid, { transaction: t }),
          comprobante: { uuid: comprobante.uuid, numero: comprobante.numero },
          parteRestante: parteRestante ? { uuid: parteRestante.uuid, numero: parteRestante.numero, fecha: parteRestante.fecha, hectareas: Number(parteRestante.hectareas) } : null,
        };
      });
      // Notificación en la app móvil (sin esperar): nuevo comprobante de aspersión.
      if (resultado?.comprobante) {
        const a = resultado.aspersion;
        pushService.enviarAPermiso(
          PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_NOTIFICAR,
          {
            titulo: `Nuevo comprobante ${resultado.comprobante.numero}`,
            cuerpo: `Se ejecutó la aspersión ${a?.numero || ''} en ${a?.finca?.nombre || 'la finca'}${a?.hectareas ? ` (${Number(a.hectareas)} ha)` : ''}.`,
            data: { tipo: 'COMPROBANTE_ASPERSION', comprobanteUuid: resultado.comprobante.uuid },
          },
          { fincaId: a?.fincaId ?? null, excluirUserId: actorId },
        );
      }
      return resultado;
    } catch (err) {
      if (err instanceof RequiereConfirmacionStockError) {
        return { requiereConfirmacion: true, advertencias: err.advertencias, aspersion: null };
      }
      throw err;
    }
  },

  // Resuelve la config de Configuración → destinatarios de Programación de
  // Aspersiones (ver configuracion.service.js#getAspersionDestinatarios) a
  // una lista real de emails para la finca de la programación. Correos
  // sueltos y usuarios puntuales siempre entran, sin importar la finca —
  // son gente que el administrador decidió agregar a mano. Los roles se
  // filtran: solo entran los usuarios de ese rol que tengan esta finca
  // habilitada (Configuración → Usuarios → Fincas) o que no tengan ninguna
  // finca asignada (ven todas, mismo criterio que fincaScope.js).
  // Los de la FINCA son los usuarios de los «Roles (filtrados por finca)»; «Usuarios en copia» y «Correos sueltos» van en copia
  // (son los mismos para todas las fincas). `sinFinca`: solo los de copia, sin los roles de la finca.
  async resolverDestinatariosConfigurados(fincaId, { sinFinca = false } = {}) {
    const config = await configuracionService.getAspersionDestinatarios();
    const porEmail = new Map();

    for (const email of config.correos) {
      const limpio = String(email || '').trim().toLowerCase();
      if (limpio) porEmail.set(limpio, limpio);
    }

    if (config.usuariosUuids.length) {
      const puntuales = await User.findAll({ where: { uuid: config.usuariosUuids, estado: true } });
      for (const u of puntuales) {
        if (u.email) porEmail.set(u.email.trim().toLowerCase(), u.email);
      }
    }

    // Roles en copia: todos sus usuarios activos, sin filtrar por finca.
    if ((config.rolesCopiaUuids || []).length) {
      const enCopia = await User.findAll({
        where: { estado: true },
        include: [{ model: Role, as: 'roles', where: { uuid: config.rolesCopiaUuids }, through: { attributes: [] } }],
      });
      for (const u of enCopia) if (u.email) porEmail.set(u.email.trim().toLowerCase(), u.email);
    }

    if (config.rolesUuids.length && !sinFinca) {
      const usuariosPorRol = await User.findAll({
        where: { estado: true },
        include: [
          { model: Role, as: 'roles', where: { uuid: config.rolesUuids }, through: { attributes: [] } },
          { model: Finca, as: 'fincas', attributes: ['id'], through: { attributes: [] }, required: false },
        ],
      });
      for (const u of usuariosPorRol) {
        if (!u.email) continue;
        const esAdmin = (u.roles || []).some((r) => r.nombre === ROLES.ADMINISTRADOR);
        const fincasAsignadas = (u.fincas || []).map((f) => f.id);
        const veTodas = esAdmin || fincasAsignadas.length === 0;
        if (veTodas || fincasAsignadas.includes(fincaId)) {
          porEmail.set(u.email.trim().toLowerCase(), u.email);
        }
      }
    }

    return [...porEmail.values()];
  },

  // A quién se le avisa la cancelación: si el aviso ya se había enviado (`correoEnviadoEn`), a todos los que lo recibieron
  // (los roles de la finca, los de copia —usuarios en copia y correos sueltos— y los correos de la pista); si no, solo a los de
  // copia: ni la finca ni la pista se enteraron de la programación. En ambos casos también a quien la programó y a quien la
  // revisó. Sin repetir direcciones.
  async destinatariosCancelacion(aspersion) {
    const fueEnviada = Boolean(aspersion.correoEnviadoEn);
    const configurados = await this.resolverDestinatariosConfigurados(aspersion.fincaId, { sinFinca: !fueEnviada });
    const ids = [aspersion.usuarioId, aspersion.revisadoPorId].filter(Boolean);
    const participantes = ids.length ? await User.findAll({ where: { id: ids, estado: true }, attributes: ['email'] }) : [];
    return [
      ...new Set(
        [...configurados, ...(fueEnviada ? correosDePista(aspersion.pista) : []), ...participantes.map((u) => u.email)]
          .map((c) => String(c || '').trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  },

  // Envía el aviso (PDF armado en el navegador, ver
  // app-corbana/lib/aspersionExport.js) por correo al/los destinatario(s)
  // indicados — el backend nunca genera el PDF, solo lo adjunta y despacha
  // (mismo patrón que laborCultural.service.js#enviarCorreoRevision).
  // `pdfPista`: aviso de la pista (mismo aviso con la pista y las hectáreas) para los correos de la pista de la aspersión.
  async enviarCorreo(uuid, { destinatarios, pdfBuffer, pdfNombre, pdfPistaBuffer = null, pdfPistaNombre = null }, user) {
    // Con `user` se respeta el alcance por almacén: un usuario que solo ve
    // ciertos almacenes no puede enviar (ni ver los datos del) aviso de una
    // aspersión de otro almacén. Mismo criterio que el resto del servicio.
    const aspersion = await this.getByUuid(uuid, user);
    const destinatariosAviso = destinatarios || [];

    // En copia van, además, los destinatarios configurados para esta finca
    // (Configuración → Programación de Aspersiones → Destinatarios) — sin
    // duplicar a nadie que ya esté como destinatario principal.
    const configurados = await this.resolverDestinatariosConfigurados(aspersion.fincaId);
    const cc = configurados.filter((c) => !destinatariosAviso.some((d) => d.toLowerCase() === c.toLowerCase()));

    const datosCorreo = {
      fincaNombre: aspersion.finca?.nombre || '',
      fecha: aspersion.fecha,
      semanaCodigo: aspersion.semana?.codigo || '—',
      tipo: aspersion.tipo,
      mezclaNombre: aspersion.mezcla?.nombre || aspersion.mezcla?.codigo || '',
    };

    // Correos de la pista: reciben su PROPIO aviso (el PDF con la pista, las
    // hectáreas a asperjar y la firma "Representante de pista"), que es un
    // documento distinto del de la finca — no un duplicado. Por eso se les
    // envía aunque el mismo correo esté también en la lista de la finca: antes
    // se descartaban y, si alguien se configuraba a sí mismo en la pista (y
    // también recibía el aviso de la finca), el aviso de la pista nunca le
    // llegaba.
    const correosPista = correosDePista(aspersion.pista);

    // Se exige al menos un destinatario de la finca o de la pista: la pista
    // puede ser la única que reciba el aviso (finca sin destinatarios
    // configurados).
    if (!destinatariosAviso.length && !correosPista.length) throw ApiError.badRequest('Indica al menos un destinatario');
    // Solo se envía el aviso de una programación revisada (Programada → Revisada → Enviada).
    if (aspersion.estado === 'PROGRAMADA' && !aspersion.revisadoPorId) {
      throw ApiError.badRequest(`La aspersión ${aspersion.numero} todavía no está revisada: márcala como revisada antes de enviar el aviso`);
    }

    if (aspersion.estado === 'CANCELADA') {
      // Si la aspersión ya está cancelada (ej. se reenvía el PDF, que ya sale
      // con la marca de agua "CANCELADO"), el correo también debe avisar la
      // cancelación en vez del texto de "se realizará el aviso" — no tendría
      // sentido invitar a una aspersión que ya no va a pasar. Un solo envío,
      // sin repetir direcciones (la pista puede compartir correos con la finca).
      // Mismo criterio que al cancelar: la finca y la pista solo si el aviso había llegado a enviarse.
      const todos = await this.destinatariosCancelacion(aspersion);
      await mailService.sendCancelacionAspersion({ destinatarios: todos, ...datosCorreo });
    } else {
      await mailService.sendAvisoAspersion({ destinatarios: destinatariosAviso, cc, ...datosCorreo, pdfBuffer, pdfNombre });
      if (correosPista.length) {
        await mailService.sendAvisoAspersion({
          destinatarios: correosPista,
          cc: [],
          ...datosCorreo,
          pistaNombre: aspersion.pista.nombre,
          hectareas: aspersion.hectareas,
          pdfBuffer: pdfPistaBuffer || pdfBuffer,
          pdfNombre: pdfPistaNombre || pdfNombre,
        });
      }
    }

    // En una cancelada se conserva la fecha del aviso original (de ella depende a quién se le avisa la cancelación).
    if (aspersion.estado !== 'CANCELADA') await aspersionProgramacionRepository.update(aspersion, { correoEnviadoEn: new Date() });
    return aspersionProgramacionRepository.findByUuid(uuid);
  },

  // Deja la programación como Enviada sin mandar el correo (solo Administrador, ver la ruta): mismas condiciones
  // que enviar el aviso. Queda en el registro quién lo hizo.
  // Solo Administrador: pasa una aspersión PROGRAMADA a EJECUTADA sin mover el inventario. Para no desajustarlo solo se
  // permite si sus insumos ya salieron: (a) ya se descontaron (preparación) o (b) la programación es anterior a un ajuste
  // por conteo físico (lo que se gastó ya quedó reflejado en lo contado). Nunca crea ni devuelve movimientos.
  async marcarEjecutada(uuid, { fechaEjecucion } = {}, user) {
    const aspersion = await this.getByUuid(uuid, user);
    if (aspersion.estado !== 'PROGRAMADA') throw ApiError.badRequest(`La aspersión ${aspersion.numero} no está programada (está ${aspersion.estado.toLowerCase()})`);
    let cubierta = Boolean(aspersion.insumosDescontados);
    if (!cubierta) {
      const conteo = await fechaUltimoConteoFisico();
      cubierta = Boolean(conteo && String(aspersion.fecha).slice(0, 10) < conteo);
    }
    if (!cubierta) {
      throw ApiError.badRequest(
        `La aspersión ${aspersion.numero} no tiene los insumos descontados: ejecútala por el flujo normal para que descuente el inventario`,
      );
    }
    const fecha = fechaEjecucion ? new Date(fechaEjecucion).toISOString().slice(0, 10) : String(aspersion.fecha).slice(0, 10);
    await aspersionProgramacionRepository.update(aspersion, {
      estado: 'EJECUTADA',
      fechaEjecucion: fecha,
      // Si se descontó, el documento de sus salidas es su número (así «Revertir ejecución» devuelve solo lo que salió).
      ...(aspersion.insumosDescontados && !aspersion.movimientoDocumento ? { movimientoDocumento: aspersion.numero } : {}),
      updatedBy: user?.id,
    });
    logger.info('Aspersión marcada como ejecutada sin descontar', { numero: aspersion.numero, userId: user?.id, descontada: Boolean(aspersion.insumosDescontados) });
    return aspersionProgramacionRepository.findByUuid(uuid);
  },

  async marcarEnviada(uuid, user) {
    const aspersion = await this.getByUuid(uuid, user);
    if (aspersion.estado !== 'PROGRAMADA') throw ApiError.badRequest(`La aspersión ${aspersion.numero} no está programada`);
    if (!aspersion.revisadoPorId) {
      throw ApiError.badRequest(`La aspersión ${aspersion.numero} todavía no está revisada: márcala como revisada antes`);
    }
    if (aspersion.correoEnviadoEn) throw ApiError.badRequest(`La aspersión ${aspersion.numero} ya está enviada`);
    await aspersionProgramacionRepository.update(aspersion, { correoEnviadoEn: new Date() });
    logger.info('Aspersión marcada como enviada sin correo', { numero: aspersion.numero, userId: user?.id });
    return aspersionProgramacionRepository.findByUuid(uuid);
  },

  // Envía el resumen semanal (Excel armado en el navegador, mismo botón
  // "Excel" del Calendario) a los destinatarios de Configuración →
  // Programación de Aspersiones → Resumen semanal — un correo aparte del
  // aviso por aspersión, sin filtro de finca (un solo Excel con toda la
  // semana). Disparado por el botón "Enviar semana" del Calendario.
  async enviarResumenSemanal(semanaUuid, { excelBuffer, excelNombre }) {
    const semana = await semanaRepository.findByUuid(semanaUuid);
    if (!semana) throw ApiError.notFound('Semana no encontrada');

    const config = await configuracionService.getAspersionResumenSemanalDestinatarios();
    const personas = await resolverDestinatarios(config);
    const destinatarios = personas.map((p) => p.email).filter(Boolean);
    if (!destinatarios.length) {
      throw ApiError.badRequest('No hay destinatarios configurados para el resumen semanal — configúralos primero');
    }

    await mailService.sendResumenSemanalAspersiones({
      destinatarios,
      semanaCodigo: semana.codigo,
      excelBuffer,
      excelNombre,
    });

    return { destinatarios, semanaCodigo: semana.codigo };
  },
};

export default aspersionProgramacionService;

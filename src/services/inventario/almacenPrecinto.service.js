// Precinto de seguridad en almacenes (p. ej. un contenedor). Solo para los almacenes con `usaPrecinto`.
// - CIERRE: quien cierra pone un precinto y registra el serial, 1 a 3 fotos (con ubicación, fecha y hora estampadas) y su firma.
// - APERTURA: quien abre registra el serial que encontró; si no coincide con el del último cierre o el precinto está roto queda
//   NOVEDAD (observación obligatoria) y se avisa a quienes pueden ver los precintos. Se puede abrir igual: solo se documenta,
//   no bloquea las entradas ni salidas de inventario.
// El `uuid` del evento lo genera el cliente: un reintento de la cola del celular no lo duplica. `realizadoEn` = hora real en campo.
import { Op } from 'sequelize';
import { Almacen, AlmacenPrecintoEvento, User } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';
import { getAlmacenIdsPermitidas } from '../../utils/almacenScope.js';
import { estamparFoto } from '../../utils/estamparFoto.js';
import { cargarArchivoPrecinto, descargarArchivoDeDrive } from '../googleDrive/cargueFotosLabor.js';
import { pushService } from '../sistema/push.service.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { firmaDesdeDataUrl } from '../../utils/firmaDataUrl.js';
import { authService } from '../seguridad/auth.service.js';

const USUARIO = ['uuid', 'nombre', 'apellido', 'usuario'];
// Se compara sin mayúsculas, espacios ni guiones (A-100 = a 100).
const normalizarSerial = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function validarFotos(fotos) {
  const archivos = (Array.isArray(fotos) ? fotos : fotos ? [fotos] : []).filter((f) => f?.buffer?.length);
  if (!archivos.length) throw ApiError.badRequest('Toma la foto del precinto');
  if (archivos.length > 3) throw ApiError.badRequest('Máximo 3 fotos del precinto');
  return archivos;
}

function parsearMetaFotos(texto) {
  try {
    const lista = JSON.parse(texto || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function lineasEstampa(almacen, encabezado, meta) {
  const fecha = meta?.capturadaEn && !Number.isNaN(Date.parse(meta.capturadaEn)) ? new Date(meta.capturadaEn) : new Date();
  const cuando = fecha.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lat = Number(meta?.lat);
  const lng = Number(meta?.lng);
  const dondeOk = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  const precision = Number(meta?.precision) > 0 ? ` (±${Math.round(Number(meta.precision))} m)` : '';
  return [`${almacen.nombre} · ${encabezado}`, cuando, dondeOk ? `Lat ${lat.toFixed(6)}, Lng ${lng.toFixed(6)}${precision}` : 'Ubicación no disponible'];
}

async function streamABuffer(stream) {
  const partes = [];
  for await (const p of stream) partes.push(Buffer.from(p));
  return Buffer.concat(partes);
}

async function almacenConPrecinto(uuid, user, { activar = false } = {}) {
  const almacen = await Almacen.findOne({ where: { uuid } });
  const permitidos = getAlmacenIdsPermitidas(user);
  if (!almacen || (permitidos !== null && permitidos !== undefined && !permitidos.includes(almacen.id))) throw ApiError.notFound('Almacén no encontrado');
  // Al cerrar un almacén que todavía no usa precinto, se activa el protocolo con ese primer cierre.
  if (!almacen.usaPrecinto && !activar) throw ApiError.badRequest(`${almacen.nombre} no usa precinto de seguridad (actívalo al editar el almacén)`);
  return almacen;
}

const ultimoEvento = (almacenId, tipo) =>
  AlmacenPrecintoEvento.findOne({
    where: { almacenId, ...(tipo ? { tipo } : {}) },
    include: [{ model: User, as: 'registradoPor', attributes: USUARIO }],
    order: [['realizadoEn', 'DESC'], ['id', 'DESC']],
  });

const serializar = (e) =>
  e && {
    uuid: e.uuid,
    tipo: e.tipo,
    serial: e.serial,
    serialEsperado: e.serialEsperado,
    precintoRoto: e.precintoRoto,
    resultado: e.resultado,
    observacion: e.observacion,
    fotos: 1 + (e.fotosExtra?.length || 0),
    tieneFirma: Boolean(e.firmaDriveId),
    realizadoEn: e.realizadoEn,
    registradoEn: e.get('created_at') ?? e.createdAt,
    registradoPor: e.registradoPor || null,
  };

// Estado: CERRADO (con el serial del precinto puesto) / ABIERTO / SIN_REGISTRO; `novedad` si la última apertura la tuvo.
async function estadoDe(almacen) {
  const ultimo = await ultimoEvento(almacen.id);
  const ultimoCierre = ultimo?.tipo === 'CIERRE' ? ultimo : await ultimoEvento(almacen.id, 'CIERRE');
  return {
    estado: !ultimo ? 'SIN_REGISTRO' : ultimo.tipo === 'CIERRE' ? 'CERRADO' : 'ABIERTO',
    novedad: ultimo?.tipo === 'APERTURA' && ultimo.resultado === 'NOVEDAD',
    ultimo: serializar(ultimo),
    ultimoCierre: serializar(ultimoCierre),
  };
}

async function registrar(tipo, uuid, body, fotos, actor, user) {
  const almacen = await almacenConPrecinto(uuid, user, { activar: tipo === 'CIERRE' });
  if (body.uuid) {
    const previo = await AlmacenPrecintoEvento.findOne({ where: { uuid: body.uuid } });
    if (previo) return { almacen: { uuid: almacen.uuid, nombre: almacen.nombre, ...(await estadoDe(almacen)) }, yaRegistrado: true };
  }
  const serial = String(body.serial || '').trim();
  if (!serial) throw ApiError.badRequest('Escribe el serial del precinto');
  const archivos = validarFotos(fotos);
  let firmante = await User.findByPk(actor);
  if (!firmante?.firmaDriveId) {
    // Primera vez: la firma viene dibujada (data URL) y queda guardada en el perfil.
    const buffer = firmaDesdeDataUrl(body.firma);
    if (!buffer) throw ApiError.badRequest('Es la primera vez que firmas: dibuja tu firma (quedará guardada en tu perfil)', [{ field: 'firma', message: 'FIRMA_REQUERIDA' }]);
    await authService.subirFirma(actor, { buffer, originalname: 'firma.png', mimetype: 'image/png' });
    firmante = await User.findByPk(actor);
  }

  let serialEsperado = null;
  let resultado = null;
  const precintoRoto = tipo === 'APERTURA' && Boolean(body.precintoRoto === true || body.precintoRoto === 'true');
  if (tipo === 'APERTURA') {
    const cierre = await ultimoEvento(almacen.id, 'CIERRE');
    serialEsperado = cierre?.serial ?? null;
    const coincide = serialEsperado !== null && normalizarSerial(serialEsperado) === normalizarSerial(serial);
    resultado = coincide && !precintoRoto ? 'NORMAL' : 'NOVEDAD';
    if (resultado === 'NOVEDAD' && !String(body.observacion || '').trim()) {
      throw ApiError.badRequest(
        precintoRoto ? 'Describe la novedad: el precinto está roto' : serialEsperado ? `El serial no coincide con el del cierre (${serialEsperado}): describe la novedad` : 'No hay un cierre registrado antes: describe la novedad',
      );
    }
  }

  const realizadoEn = body.realizadoEn && !Number.isNaN(Date.parse(body.realizadoEn)) ? new Date(body.realizadoEn) : new Date();
  const metas = parsearMetaFotos(body.metaFotos);
  const encabezado = tipo === 'CIERRE' ? `Cierre · precinto ${serial}` : `Apertura · precinto ${serial}${resultado === 'NOVEDAD' ? ' · NOVEDAD' : ''}`;
  const subidas = [];
  for (const [i, original] of archivos.entries()) {
    const buffer = await estamparFoto(original.buffer, lineasEstampa(almacen, encabezado, metas[i]));
    subidas.push(await cargarArchivoPrecinto({ almacenNombre: almacen.nombre, tipo: tipo.toLowerCase() }, { buffer, mimetype: 'image/jpeg', originalname: `${tipo.toLowerCase()}_${i + 1}.jpg` }));
  }
  // Copia de la firma: si el usuario la cambia después, la de este registro se conserva.
  const firma = await descargarArchivoDeDrive(firmante.firmaDriveId);
  const copiaFirma = await cargarArchivoPrecinto(
    { almacenNombre: almacen.nombre, tipo: `firma_${tipo.toLowerCase()}` },
    { buffer: await streamABuffer(firma.stream), mimetype: firma.mimeType || 'image/png', originalname: 'firma.png' },
  );

  if (!almacen.usaPrecinto) await almacen.update({ usaPrecinto: true });
  const [principal, ...extra] = subidas;
  await AlmacenPrecintoEvento.create({
    ...(body.uuid ? { uuid: body.uuid } : {}),
    almacenId: almacen.id,
    tipo,
    serial,
    serialEsperado,
    precintoRoto,
    resultado,
    observacion: String(body.observacion || '').trim() || null,
    idDrive: principal.idDrive,
    fotosExtra: extra.length ? extra : null,
    firmaDriveId: copiaFirma.idDrive,
    realizadoEn,
    createdBy: actor,
  });

  if (resultado === 'NOVEDAD') {
    pushService
      .enviarAPermiso(PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_VER, {
        titulo: `Novedad en el precinto de ${almacen.nombre}`,
        cuerpo: `Encontrado ${serial}${serialEsperado ? `, esperado ${serialEsperado}` : ''}${precintoRoto ? ' (roto)' : ''}: ${String(body.observacion).trim().slice(0, 100)}`,
        data: { tipo: 'ALMACEN_PRECINTO_NOVEDAD', almacenUuid: almacen.uuid },
      })
      .catch(() => {});
  }
  return { almacen: { uuid: almacen.uuid, nombre: almacen.nombre, ...(await estadoDe(almacen)) }, resultado };
}

export const almacenPrecintoService = {
  // Almacenes con protocolo y su estado (para la web y para guardar en el celular).
  async listar(user) {
    const permitidos = getAlmacenIdsPermitidas(user);
    const almacenes = await Almacen.findAll({ where: { usaPrecinto: true, estado: true }, order: [['nombre', 'ASC']] });
    const visibles = almacenes.filter((a) => permitidos === null || permitidos === undefined || permitidos.includes(a.id));
    return Promise.all(visibles.map(async (a) => ({ uuid: a.uuid, nombre: a.nombre, codigo: a.codigo, tipo: a.tipo, ...(await estadoDe(a)) })));
  },

  // Almacenes activos que todavía no usan precinto (para cerrar uno por primera vez desde Apertura de almacén).
  async disponibles(user) {
    const permitidos = getAlmacenIdsPermitidas(user);
    const almacenes = await Almacen.findAll({ where: { usaPrecinto: false, estado: true }, attributes: ['id', 'uuid', 'nombre', 'codigo'], order: [['nombre', 'ASC']] });
    return almacenes.filter((a) => permitidos === null || permitidos === undefined || permitidos.includes(a.id)).map((a) => ({ uuid: a.uuid, nombre: a.nombre, codigo: a.codigo }));
  },

  // Estado y trazabilidad (todos los eventos, del más reciente al más antiguo).
  async trazabilidad(uuid, user) {
    const almacen = await almacenConPrecinto(uuid, user);
    const eventos = await AlmacenPrecintoEvento.findAll({
      where: { almacenId: almacen.id },
      include: [{ model: User, as: 'registradoPor', attributes: USUARIO }],
      order: [['realizadoEn', 'DESC'], ['id', 'DESC']],
      limit: 500,
    });
    return { uuid: almacen.uuid, nombre: almacen.nombre, ...(await estadoDe(almacen)), eventos: eventos.map(serializar) };
  },

  // Histórico de aperturas y cierres de todos los almacenes con precinto (filtros: almacén, tipo, solo novedades, fechas).
  async historico(query, user) {
    const permitidos = getAlmacenIdsPermitidas(user);
    const where = {};
    if (permitidos !== null && permitidos !== undefined) where.almacenId = { [Op.in]: permitidos };
    if (query.almacenUuid) {
      const a = await Almacen.findOne({ where: { uuid: query.almacenUuid } });
      if (!a) return [];
      where.almacenId = permitidos && !permitidos.includes(a.id) ? -1 : a.id;
    }
    if (query.tipo === 'CIERRE' || query.tipo === 'APERTURA') where.tipo = query.tipo;
    if (query.soloNovedades === 'true') where.resultado = 'NOVEDAD';
    if (query.fechaDesde || query.fechaHasta) {
      where.realizadoEn = {};
      if (query.fechaDesde) where.realizadoEn[Op.gte] = new Date(`${query.fechaDesde}T00:00:00-05:00`);
      if (query.fechaHasta) where.realizadoEn[Op.lte] = new Date(`${query.fechaHasta}T23:59:59-05:00`);
    }
    const eventos = await AlmacenPrecintoEvento.findAll({
      where,
      include: [
        { model: User, as: 'registradoPor', attributes: USUARIO },
        { model: Almacen, as: 'almacen', attributes: ['uuid', 'nombre'] },
      ],
      order: [['realizadoEn', 'DESC'], ['id', 'DESC']],
      limit: 500,
    });
    return eventos.map((e) => ({ ...serializar(e), almacen: { uuid: e.almacen?.uuid, nombre: e.almacen?.nombre } }));
  },

  cerrar: (uuid, body, fotos, actor, user) => registrar('CIERRE', uuid, body, fotos, actor, user),
  abrir: (uuid, body, fotos, actor, user) => registrar('APERTURA', uuid, body, fotos, actor, user),

  // Foto (indice 0..2) o firma de un evento.
  async archivo(eventoUuid, { indice = 0, firma = false } = {}, user) {
    const e = await AlmacenPrecintoEvento.findOne({ where: { uuid: eventoUuid } });
    const permitidos = getAlmacenIdsPermitidas(user);
    if (!e || (permitidos !== null && permitidos !== undefined && !permitidos.includes(e.almacenId))) throw ApiError.notFound('Archivo no encontrado');
    const idDrive = firma ? e.firmaDriveId : indice ? e.fotosExtra?.[indice - 1]?.idDrive : e.idDrive;
    if (!idDrive) throw ApiError.notFound('Archivo no encontrado');
    return descargarArchivoDeDrive(idDrive);
  },
};

export default almacenPrecintoService;

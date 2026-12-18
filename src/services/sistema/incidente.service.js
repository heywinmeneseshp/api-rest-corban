import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { Incidente, IncidenteAccion, IncidenteAdjunto, IncidenteCopia, Finca, AsistenciaLugar, Equipo, OrdenMantenimiento, User } from '../../database/associations.js';
import { cargarArchivosIncidente, descargarArchivoDeDrive, eliminarFotoDeDrive } from '../googleDrive/cargueFotosLabor.js';
import { ordenMantenimientoService } from '../inventario/ordenMantenimiento.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { getFincaIdsPermitidas, getLugarIdsPermitidas, condicionUbicaciones, expandirFincaIds } from '../../utils/fincaScope.js';
import { generarIncidentePdf } from '../../utils/incidentePdf.js';
import { pushService } from './push.service.js';
import { mailService } from './mail.service.js';
import { logger } from '../../utils/logger.js';

// Incidentes y accidentes. Quién ve cada uno:
// - quien lo reportó, quien lo investiga (responsable) y los responsables de sus acciones;
// - los usuarios puestos en copia;
// - por permiso de la app, los enviados a sus fincas o lugares asignados y los que no tienen destino (sin fincas ni lugares
//   asignados, todos): `incidente.ver_todos` (solo ver) o
//   `incidente.gestionar` (además investigar y cerrar).
// En un caso con lesionados, quien solo tiene una acción no ve el relato, los lesionados ni los archivos; los que están en
// copia o ven todos ven el caso, menos el detalle de los lesionados.
export const TIPOS_INCIDENTE = {
  ACCIDENTE_TRABAJO: 'Accidente de trabajo',
  INCIDENTE: 'Incidente sin lesionados',
  EQUIPO: 'Daño a equipo',
  AMBIENTAL: 'Ambiental',
  CULTIVO: 'Daño al cultivo',
  ROBO: 'Robo',
  OTRO: 'Otro',
};
export const GRAVEDADES = { LEVE: 'Leve', MODERADO: 'Moderado', GRAVE: 'Grave', CRITICO: 'Crítico' };
export const ESTADOS_INCIDENTE = { REPORTADO: 'Reportado', EN_INVESTIGACION: 'En investigación', CERRADO: 'Cerrado' };
const PRIORIDAD = { LEVE: 'BAJA', MODERADO: 'MEDIA', GRAVE: 'ALTA', CRITICO: 'CRITICA' };

const USUARIO_ATTRS = ['id', 'uuid', 'nombre', 'apellido', 'usuario', 'email'];
const nombre = (u) => (u ? [u.nombre, u.apellido].filter(Boolean).join(' ') || u.usuario || u.email : null);
const refUsuario = (u) => (u ? { uuid: u.uuid, nombre: nombre(u) } : null);
const tiene = (user, permiso) => (user?.permissions || []).includes(permiso);
const esGestor = (user) => tiene(user, PERMISSIONS.INCIDENTE_GESTIONAR);
const veTodos = (user) => esGestor(user) || tiene(user, PERMISSIONS.INCIDENTE_VER_TODOS);
const hoyBogota = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const ddmmaaaa = (iso) => String(iso).split('-').reverse().join('/');

const INCLUDE = [
  { model: User, as: 'usuario', attributes: USUARIO_ATTRS, paranoid: false },
  { model: User, as: 'responsable', attributes: USUARIO_ATTRS, paranoid: false },
  { model: Finca, as: 'finca', attributes: ['id', 'uuid', 'nombre'], paranoid: false },
  { model: AsistenciaLugar, as: 'destinoLugar', attributes: ['id', 'uuid', 'nombre'], paranoid: false },
  { model: Equipo, as: 'equipo', attributes: ['id', 'uuid', 'codigo', 'nombre', 'marca', 'modelo', 'serie', 'estado'], paranoid: false },
];
const INCLUDE_DETALLE = [
  ...INCLUDE,
  { model: OrdenMantenimiento, as: 'orden', attributes: ['uuid', 'numero', 'estado'] },
  { model: User, as: 'cerradoPor', attributes: USUARIO_ATTRS, paranoid: false },
  {
    model: IncidenteAccion,
    as: 'acciones',
    separate: true,
    order: [['id', 'ASC']],
    include: [
      { model: User, as: 'responsable', attributes: USUARIO_ATTRS, paranoid: false },
      { model: User, as: 'cumplidaPor', attributes: USUARIO_ATTRS, paranoid: false },
    ],
  },
  { model: IncidenteAdjunto, as: 'adjuntos', separate: true, order: [['id', 'ASC']] },
  { model: IncidenteCopia, as: 'copias', separate: true, order: [['id', 'ASC']], include: [{ model: User, as: 'usuario', attributes: USUARIO_ATTRS, paranoid: false }] },
];

const enSuAlcance = (i, user) => {
  const fincas = getFincaIdsPermitidas(user);
  const lugares = getLugarIdsPermitidas(user);
  if ((!fincas && !lugares) || (!i.fincaId && !i.lugarId)) return true;
  return Boolean((i.fincaId && fincas?.includes(i.fincaId)) || (i.lugarId && lugares?.includes(i.lugarId)));
};
const gestiona = (i, user) => esGestor(user) && enSuAlcance(i, user);
const destinoDe = (i) => {
  if (i.finca) return { tipo: 'FINCA', uuid: i.finca.uuid, nombre: i.finca.nombre };
  return i.destinoLugar ? { tipo: 'LUGAR', uuid: i.destinoLugar.uuid, nombre: i.destinoLugar.nombre } : null;
};
const enCopia = (i, user) => (i.copias || []).some((c) => c.userId === user.id);

function permisosDe(i, user) {
  const gestor = gestiona(i, user);
  const autor = i.usuarioId === user.id;
  const investiga = i.responsableId === user.id;
  const abierto = i.estado !== 'CERRADO';
  return {
    gestionar: gestor,
    investigar: abierto && (gestor || investiga),
    editar: abierto && (gestor || (autor && i.estado === 'REPORTADO')),
    adjuntar: abierto && (gestor || investiga || autor),
    verReservado: gestor || investiga || autor,
    verRelato: gestor || investiga || autor || enCopia(i, user) || (veTodos(user) && enSuAlcance(i, user)),
  };
}

const resumen = (i) => ({
  uuid: i.uuid,
  numero: i.numero,
  tipo: i.tipo,
  gravedad: i.gravedad,
  fecha: i.fecha,
  hora: i.hora,
  titulo: i.titulo,
  estado: i.estado,
  hayLesionados: i.hayLesionados,
  lugar: i.lugar,
  destino: destinoDe(i),
  equipo: i.equipo ? { uuid: i.equipo.uuid, codigo: i.equipo.codigo, nombre: i.equipo.nombre, estado: i.equipo.estado } : null,
  usuario: refUsuario(i.usuario),
  responsable: refUsuario(i.responsable),
  creadoEn: i.createdAt,
  ...(i.get('accionesPendientes') !== undefined ? { accionesPendientes: Number(i.get('accionesPendientes') || 0) } : {}),
});

function detalleDto(i, user) {
  const puede = permisosDe(i, user);
  const reservado = i.hayLesionados && !puede.verRelato;
  const abierto = i.estado !== 'CERRADO';
  const visible = (v) => (reservado ? null : v);
  return {
    ...resumen(i),
    reservado,
    descripcion: visible(i.descripcion),
    personas: visible(i.personas),
    lesionados: puede.verReservado ? i.lesionados : null,
    lesionadosReservado: i.hayLesionados && !puede.verReservado,
    danos: visible(i.danos),
    atencionInmediata: visible(i.atencionInmediata),
    equipoDetalle: i.equipo ? [i.equipo.marca, i.equipo.modelo, i.equipo.serie ? `Serie ${i.equipo.serie}` : null].filter(Boolean).join(' · ') : null,
    equipoFueraServicio: i.equipoFueraServicio,
    copias: (i.copias || []).map((c) => refUsuario(c.usuario)).filter(Boolean),
    orden: i.orden ? { uuid: i.orden.uuid, numero: i.orden.numero, estado: i.orden.estado } : null,
    causaPreliminar: visible(i.causaPreliminar),
    causaDefinitiva: visible(i.causaDefinitiva),
    conclusion: visible(i.conclusion),
    cerradoEn: i.cerradoEn,
    cerradoPor: nombre(i.cerradoPor),
    acciones: (i.acciones || []).map((a) => ({
      uuid: a.uuid,
      descripcion: a.descripcion,
      responsable: refUsuario(a.responsable),
      responsableExterno: a.responsableExterno,
      fechaLimite: a.fechaLimite,
      estado: a.estado,
      vencida: a.estado === 'PENDIENTE' && Boolean(a.fechaLimite) && a.fechaLimite < hoyBogota(),
      observacion: a.observacion,
      cumplidaEn: a.cumplidaEn,
      cumplidaPor: nombre(a.cumplidaPor),
      puedeMarcar: abierto && (puede.investigar || a.responsableId === user.id),
    })),
    adjuntos: reservado
      ? []
      : (i.adjuntos || []).map((a) => ({ uuid: a.uuid, nombre: a.nombreOriginal, mime: a.mime, puedeEliminar: abierto && (puede.gestionar || (puede.adjuntar && a.createdBy === user.id)) })),
    puede,
  };
}

async function accesible(uuid, user) {
  const i = await Incidente.findOne({ where: { uuid }, include: INCLUDE_DETALLE });
  if (!i) throw ApiError.notFound('Incidente no encontrado');
  const propio = i.usuarioId === user.id || i.responsableId === user.id || (i.acciones || []).some((a) => a.responsableId === user.id);
  if (!propio && !enCopia(i, user) && !(veTodos(user) && enSuAlcance(i, user))) throw ApiError.forbidden('No puedes ver este incidente');
  return i;
}

// Incidente sobre el que el usuario puede hacer `permiso` (ver permisosDe).
async function exigir(uuid, user, permiso, mensaje) {
  const i = await accesible(uuid, user);
  if (!permisosDe(i, user)[permiso]) {
    if (i.estado === 'CERRADO' && permiso !== 'gestionar') throw ApiError.badRequest('El incidente está cerrado');
    throw ApiError.forbidden(mensaje);
  }
  return i;
}
const exigirAbierto = (i) => {
  if (i.estado === 'CERRADO') throw ApiError.badRequest('El incidente está cerrado. Reábrelo para cambiarlo.');
};

const buscar = async (Modelo, uuid, mensaje) => {
  if (!uuid) return null;
  const r = await Modelo.findOne({ where: { uuid } });
  if (!r) throw ApiError.notFound(mensaje);
  return r;
};
const buscarUsuario = async (uuid) => {
  const u = await buscar(User, uuid, 'Usuario no encontrado');
  if (u && !u.estado) throw ApiError.badRequest('El usuario está inactivo');
  return u;
};

async function datosReporte(p) {
  if (p.fecha > hoyBogota()) throw ApiError.badRequest('La fecha del incidente no puede ser futura');
  if (p.tipo === 'INCIDENTE' && p.hayLesionados) throw ApiError.badRequest('Si hubo lesionados, elige otro tipo (por ejemplo, Accidente de trabajo)');
  // Se puede enviar a cualquier finca o lugar, aunque quien reporta no lo tenga asignado.
  const finca = p.destino?.tipo === 'FINCA' ? await buscar(Finca, p.destino.uuid, 'Finca no encontrada') : null;
  const destinoLugar = p.destino?.tipo === 'LUGAR' ? await buscar(AsistenciaLugar, p.destino.uuid, 'Lugar no encontrado') : null;
  const equipo = await buscar(Equipo, p.equipoUuid, 'Equipo no encontrado');
  return {
    tipo: p.tipo,
    gravedad: p.gravedad,
    fecha: p.fecha,
    hora: p.hora || null,
    lugar: p.lugar,
    fincaId: finca?.id || null,
    lugarId: destinoLugar?.id || null,
    titulo: p.titulo,
    descripcion: p.descripcion,
    personas: p.personas || null,
    hayLesionados: Boolean(p.hayLesionados),
    lesionados: p.hayLesionados ? p.lesionados || null : null,
    danos: p.danos || null,
    atencionInmediata: p.atencionInmediata || null,
    equipoId: equipo?.id || null,
    equipoFueraServicio: Boolean(equipo && p.equipoFueraServicio),
  };
}

// Deja en copia a los usuarios dados (quien reportó no hace falta: ya lo ve). Devuelve los ids de los nuevos.
async function guardarCopias(incidente, uuids, transaction) {
  const usuarios = uuids.length ? await User.findAll({ where: { uuid: { [Op.in]: uuids } }, attributes: ['id', 'uuid', 'estado'], transaction }) : [];
  if (usuarios.length !== new Set(uuids).size) throw ApiError.badRequest('Uno de los usuarios en copia no existe');
  const antes = (await IncidenteCopia.findAll({ where: { incidenteId: incidente.id }, transaction })).map((c) => c.userId);
  const ids = usuarios.filter((u) => u.id !== incidente.usuarioId && (u.estado || antes.includes(u.id))).map((u) => u.id);
  const nuevos = ids.filter((id) => !antes.includes(id));
  await IncidenteCopia.destroy({ where: { incidenteId: incidente.id, userId: { [Op.notIn]: ids.length ? ids : [0] } }, transaction });
  await IncidenteCopia.bulkCreate(nuevos.map((userId) => ({ incidenteId: incidente.id, userId })), { transaction });
  return nuevos;
}
const avisarCopias = (i, ids) => avisar(i, ids, { titulo: `Estás en copia del incidente N.° ${i.numero}`, intro: 'Te pusieron en copia de este incidente para que puedas consultarlo.' });

async function sacarDeServicio(equipoId, userId) {
  const equipo = await Equipo.findByPk(equipoId);
  if (equipo && ['OPERATIVO', 'MANTENIMIENTO'].includes(equipo.estado)) await equipo.update({ estado: 'FUERA_SERVICIO', updatedBy: userId });
}

// Avisos (campana/celular y correo). Nunca hacen fallar la acción ni llevan datos de lesionados.
async function avisar(i, userIds, { titulo, intro, correo = true }) {
  try {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length) return;
    await pushService.enviarAUsuarios(ids, { titulo, cuerpo: i.titulo, data: { tipo: 'INCIDENTE', incidenteUuid: i.uuid } });
    if (!correo) return;
    const us = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['email'] });
    await mailService.sendAvisoIncidente({
      destinatarios: [...new Set(us.map((u) => u.email).filter(Boolean))],
      titulo,
      intro,
      numero: i.numero,
      tipo: TIPOS_INCIDENTE[i.tipo],
      gravedad: GRAVEDADES[i.gravedad],
      asunto: i.titulo,
      fecha: [ddmmaaaa(i.fecha), i.hora].filter(Boolean).join(' '),
      estado: ESTADOS_INCIDENTE[i.estado],
      incidenteUuid: i.uuid,
    });
  } catch (error) {
    logger.error('No se pudo enviar el aviso del incidente', { message: error.message });
  }
}

// Usuarios que gestionan el caso: con el permiso y con la finca o el lugar de destino asignado (o sin ninguno asignado).
async function gestoresDe(i, excluirUserId) {
  const ids = await pushService.usuariosConPermiso(PERMISSIONS.INCIDENTE_GESTIONAR, { excluirUserId });
  if (!ids.length || (!i.fincaId && !i.lugarId)) return ids;
  const filas = await sequelize.query(
    `SELECT u.id FROM users u
      WHERE u.id IN (:ids) AND (
        EXISTS (SELECT 1 FROM usuarios_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.nombre = 'Administrador')
        OR (NOT EXISTS (SELECT 1 FROM usuario_fincas uf WHERE uf.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM usuario_lugares ul WHERE ul.user_id = u.id))
        OR EXISTS (SELECT 1 FROM usuario_fincas uf WHERE uf.user_id = u.id AND uf.finca_id IN (:fincaIds))
        OR EXISTS (SELECT 1 FROM usuario_lugares ul WHERE ul.user_id = u.id AND ul.lugar_id = :lugarId))`,
    { replacements: { ids, fincaIds: i.fincaId ? await expandirFincaIds([i.fincaId]) : [0], lugarId: i.lugarId || 0 }, type: QueryTypes.SELECT },
  );
  return filas.map((f) => f.id);
}

async function leerDeDrive(idDrive) {
  const { stream } = await descargarArchivoDeDrive(idDrive);
  const partes = [];
  for await (const p of stream) partes.push(p);
  return Buffer.concat(partes);
}

async function incidenteDeAdjunto(adjuntoUuid) {
  const a = await buscar(IncidenteAdjunto, adjuntoUuid, 'Archivo no encontrado');
  const i = await Incidente.findByPk(a.incidenteId, { attributes: ['uuid'] });
  if (!i) throw ApiError.notFound('Archivo no encontrado');
  return { a, uuid: i.uuid };
}

export const incidenteService = {
  // Listas para el formulario: las ve cualquier usuario (no exige los permisos de Equipos ni de Usuarios).
  async opciones(user) {
    const [fincas, lugares, equipos, usuarios] = await Promise.all([
      Finca.findAll({ attributes: ['uuid', 'nombre'], order: [['nombre', 'ASC']] }),
      AsistenciaLugar.findAll({ where: { estado: true }, attributes: ['uuid', 'nombre'], order: [['nombre', 'ASC']] }),
      Equipo.findAll({ where: { estado: { [Op.ne]: 'DE_BAJA' } }, attributes: ['uuid', 'codigo', 'nombre', 'estado'], order: [['nombre', 'ASC']] }),
      User.findAll({ where: { estado: true }, attributes: USUARIO_ATTRS, order: [['nombre', 'ASC'], ['apellido', 'ASC']] }),
    ]);
    return {
      esGestor: esGestor(user),
      veTodos: veTodos(user),
      fincas: fincas.map((f) => ({ uuid: f.uuid, nombre: f.nombre })),
      lugares: lugares.map((l) => ({ uuid: l.uuid, nombre: l.nombre })),
      equipos: equipos.map((e) => ({ uuid: e.uuid, codigo: e.codigo, nombre: e.nombre, estado: e.estado })),
      usuarios: usuarios.map((u) => ({ ...refUsuario(u), usuario: u.usuario })),
    };
  },

  async listar(user, { vista, estado, tipo, gravedad, buscar: texto, desde, hasta } = {}) {
    const y = [];
    if (vista === 'todos' && veTodos(user)) {
      const alcance = condicionUbicaciones(user);
      if (alcance) y.push({ [Op.or]: [alcance, { fincaId: null, lugarId: null }] });
    } else {
      const [conAccion, conCopia] = await Promise.all([
        IncidenteAccion.findAll({ where: { responsableId: user.id }, attributes: ['incidenteId'] }),
        IncidenteCopia.findAll({ where: { userId: user.id }, attributes: ['incidenteId'] }),
      ]);
      y.push({ [Op.or]: [{ usuarioId: user.id }, { responsableId: user.id }, { id: { [Op.in]: [...conAccion, ...conCopia].map((a) => a.incidenteId) } }] });
    }
    if (estado) y.push({ estado });
    if (tipo) y.push({ tipo });
    if (gravedad) y.push({ gravedad });
    if (desde) y.push({ fecha: { [Op.gte]: desde } });
    if (hasta) y.push({ fecha: { [Op.lte]: hasta } });
    if (texto) {
      const like = { [Op.like]: `%${texto}%` };
      y.push({ [Op.or]: [{ titulo: like }, { lugar: like }, { '$finca.nombre$': like }, { '$destinoLugar.nombre$': like }, { '$equipo.nombre$': like }, { '$equipo.codigo$': like }, ...(/^\d+$/.test(texto) ? [{ numero: Number(texto) }] : [])] });
    }
    const filas = await Incidente.findAll({
      where: { [Op.and]: y },
      attributes: { include: [[sequelize.literal("(SELECT COUNT(*) FROM incidente_acciones a WHERE a.incidente_id = `Incidente`.`id` AND a.estado = 'PENDIENTE')"), 'accionesPendientes']] },
      include: INCLUDE,
      order: [['fecha', 'DESC'], ['id', 'DESC']],
      limit: 500,
    });
    return { items: filas.map(resumen), esGestor: esGestor(user) };
  },

  // Historial de un equipo (permiso de Equipos en la ruta): solo lo básico, sin el relato ni las personas.
  async porEquipo(equipoUuid) {
    const equipo = await buscar(Equipo, equipoUuid, 'Equipo no encontrado');
    const filas = await Incidente.findAll({
      where: { equipoId: equipo.id },
      order: [['fecha', 'DESC'], ['id', 'DESC']],
    });
    return filas.map((i) => ({ uuid: i.uuid, numero: i.numero, tipo: i.tipo, gravedad: i.gravedad, fecha: i.fecha, hora: i.hora, titulo: i.titulo, estado: i.estado, lugar: i.lugar }));
  },

  async detalle(uuid, user) {
    return detalleDto(await accesible(uuid, user), user);
  },

  // `uuid` lo puede generar el cliente: si el envío se repite (doble clic, sincronización), no se duplica.
  async crear(payload, user) {
    if (payload.uuid) {
      const previo = await Incidente.findOne({ where: { uuid: payload.uuid }, paranoid: false });
      if (previo) {
        if (previo.usuarioId !== user.id || previo.deletedAt) throw ApiError.badRequest('Ese incidente ya existe');
        return this.detalle(previo.uuid, user);
      }
    }
    const datos = await datosReporte(payload, user);
    let copias = [];
    const i = await sequelize.transaction(async (transaction) => {
      const ultimo = await Incidente.max('numero', { paranoid: false, transaction, lock: transaction.LOCK.UPDATE });
      const creado = await Incidente.create({ ...datos, ...(payload.uuid ? { uuid: payload.uuid } : {}), numero: (ultimo || 0) + 1, usuarioId: user.id, createdBy: user.id }, { transaction });
      copias = await guardarCopias(creado, payload.copiasUuids || [], transaction);
      return creado;
    });
    if (i.equipoFueraServicio && (gestiona(i, user) || tiene(user, PERMISSIONS.INVENTARIO_EQUIPOS_EDITAR))) await sacarDeServicio(i.equipoId, user.id);
    const gestores = await gestoresDe(i, user.id);
    // Campana siempre; correo solo si es grave, crítico o hay lesionados.
    await avisar(i, gestores, {
      titulo: `Incidente N.° ${i.numero}: ${TIPOS_INCIDENTE[i.tipo]} (${GRAVEDADES[i.gravedad]})`,
      intro: `Se reportó un nuevo incidente.${i.hayLesionados ? ' Hay personas lesionadas.' : ''}`,
      correo: i.hayLesionados || ['GRAVE', 'CRITICO'].includes(i.gravedad),
    });
    await avisarCopias(i, copias.filter((id) => id !== user.id));
    return this.detalle(i.uuid, user);
  },

  async editar(uuid, payload, user) {
    const i = await exigir(uuid, user, 'editar', 'Ya no puedes editar este reporte: está en investigación');
    const datos = await datosReporte(payload, user);
    if (i.ordenId && datos.equipoId !== i.equipoId) throw ApiError.badRequest('No se puede cambiar el equipo: ya tiene una orden de mantenimiento');
    const cambiaDestino = datos.fincaId !== i.fincaId || datos.lugarId !== i.lugarId;
    const nuevas = await sequelize.transaction(async (transaction) => {
      await i.update({ ...datos, updatedBy: user.id }, { transaction });
      return payload.copiasUuids ? guardarCopias(i, payload.copiasUuids, transaction) : [];
    });
    await avisarCopias(i, nuevas.filter((id) => id !== user.id));
    if (cambiaDestino) await avisar(i, await gestoresDe(i, user.id), { titulo: `Te enviaron el incidente N.° ${i.numero}`, intro: 'El incidente se envió a tu finca o lugar para que lo gestiones.' });
    // Quien lo envía a una finca que no tiene asignada deja de verlo: se guarda igual y no hay detalle que devolver.
    return this.detalle(uuid, user).catch((e) => {
      if (e.statusCode === 403) return null;
      throw e;
    });
  },

  async eliminar(uuid, user) {
    const i = await exigir(uuid, user, 'gestionar', 'Solo quien gestiona los incidentes los elimina');
    await i.update({ deletedBy: user.id });
    await i.destroy();
  },

  async adjuntar(uuid, archivos, user) {
    const i = await exigir(uuid, user, 'adjuntar', 'No puedes adjuntar archivos a este incidente');
    if (!archivos?.length) throw ApiError.badRequest('Elige al menos un archivo');
    const { archivos: subidos } = await cargarArchivosIncidente({ numero: i.numero }, archivos);
    await IncidenteAdjunto.bulkCreate(subidos.map((a) => ({ ...a, incidenteId: i.id, createdBy: user.id })));
    return this.detalle(uuid, user);
  },

  async descargarAdjunto(adjuntoUuid, user) {
    const { a, uuid } = await incidenteDeAdjunto(adjuntoUuid);
    const i = await accesible(uuid, user);
    if (i.hayLesionados && !permisosDe(i, user).verRelato) throw ApiError.forbidden('Este archivo es reservado');
    return { ...(await descargarArchivoDeDrive(a.idDrive)), nombre: a.nombreOriginal, mime: a.mime };
  },

  async eliminarAdjunto(adjuntoUuid, user) {
    const { a, uuid } = await incidenteDeAdjunto(adjuntoUuid);
    const i = await exigir(uuid, user, 'adjuntar', 'No puedes quitar archivos de este incidente');
    if (!gestiona(i, user) && a.createdBy !== user.id) throw ApiError.forbidden('Solo puedes quitar los archivos que subiste');
    await a.destroy();
    await eliminarFotoDeDrive(a.idDrive);
    return this.detalle(uuid, user);
  },

  // Causas y conclusión (quien investiga o gestiona); el responsable solo lo asigna quien gestiona.
  async investigar(uuid, p, user) {
    const i = await exigir(uuid, user, 'investigar', 'No puedes investigar este incidente');
    const cambios = { causaPreliminar: p.causaPreliminar || null, causaDefinitiva: p.causaDefinitiva || null, conclusion: p.conclusion || null };
    let nuevoResponsable = null;
    if (p.responsableUuid !== undefined && (p.responsableUuid || null) !== (i.responsable?.uuid || null)) {
      if (!gestiona(i, user)) throw ApiError.forbidden('Solo quien gestiona los incidentes cambia el responsable');
      const r = await buscarUsuario(p.responsableUuid);
      cambios.responsableId = r?.id || null;
      nuevoResponsable = r && r.id !== user.id ? r : null;
    }
    await i.update({ ...cambios, estado: 'EN_INVESTIGACION', updatedBy: user.id });
    if (nuevoResponsable) await avisar(i, [nuevoResponsable.id], { titulo: `Te asignaron la investigación del incidente N.° ${i.numero}`, intro: 'Quedaste como responsable de investigar este incidente.' });
    return this.detalle(uuid, user);
  },

  async crearAccion(uuid, p, user) {
    const i = await exigir(uuid, user, 'investigar', 'No puedes agregar acciones a este incidente');
    const r = await buscarUsuario(p.responsableUuid);
    await sequelize.transaction(async (transaction) => {
      await IncidenteAccion.create(
        { incidenteId: i.id, descripcion: p.descripcion, responsableId: r?.id || null, responsableExterno: r ? null : p.responsableExterno || null, fechaLimite: p.fechaLimite || null, createdBy: user.id },
        { transaction },
      );
      if (i.estado === 'REPORTADO') await i.update({ estado: 'EN_INVESTIGACION', updatedBy: user.id }, { transaction });
    });
    if (r && r.id !== user.id) {
      await avisar(i, [r.id], {
        titulo: `Tienes una acción del incidente N.° ${i.numero}`,
        intro: `Acción asignada: ${p.descripcion}${p.fechaLimite ? ` (fecha límite ${ddmmaaaa(p.fechaLimite)})` : ''}.`,
      });
    }
    return this.detalle(uuid, user);
  },

  async marcarAccion(uuid, accionUuid, { cumplida, observacion }, user) {
    const i = await accesible(uuid, user);
    exigirAbierto(i);
    const a = i.acciones.find((x) => x.uuid === accionUuid);
    if (!a) throw ApiError.notFound('Acción no encontrada');
    if (!permisosDe(i, user).investigar && a.responsableId !== user.id) throw ApiError.forbidden('Esta acción no es tuya');
    await a.update({
      estado: cumplida ? 'CUMPLIDA' : 'PENDIENTE',
      cumplidaEn: cumplida ? new Date() : null,
      cumplidaPorId: cumplida ? user.id : null,
      ...(observacion !== undefined ? { observacion: observacion || null } : {}),
    });
    return this.detalle(uuid, user);
  },

  async eliminarAccion(uuid, accionUuid, user) {
    const i = await exigir(uuid, user, 'investigar', 'No puedes quitar acciones de este incidente');
    const a = i.acciones.find((x) => x.uuid === accionUuid);
    if (!a) throw ApiError.notFound('Acción no encontrada');
    await a.destroy();
    return this.detalle(uuid, user);
  },

  // Equipo afectado: dejarlo fuera de servicio y/o crear su orden de mantenimiento correctiva.
  async gestionarEquipo(uuid, { fueraServicio, crearOrden }, user) {
    const i = await exigir(uuid, user, 'gestionar', 'Solo quien gestiona los incidentes hace esto');
    exigirAbierto(i);
    if (!i.equipo) throw ApiError.badRequest('El incidente no tiene equipo');
    if (crearOrden && i.orden) throw ApiError.badRequest(`Ya tiene la orden ${i.orden.numero}`);
    if (fueraServicio) {
      await sacarDeServicio(i.equipoId, user.id);
      await i.update({ equipoFueraServicio: true, updatedBy: user.id });
    }
    if (crearOrden) {
      const orden = await ordenMantenimientoService.create(
        {
          equipoUuid: i.equipo.uuid,
          tipo: 'CORRECTIVO',
          descripcion: [`Incidente N.° ${i.numero}: ${i.titulo}`, i.danos ? `Daños: ${i.danos}` : null].filter(Boolean).join('\n'),
          fecha: hoyBogota(),
          prioridad: PRIORIDAD[i.gravedad],
        },
        user.id,
        user,
      );
      await i.update({ ordenId: orden.id, updatedBy: user.id });
    }
    return this.detalle(uuid, user);
  },

  async cerrar(uuid, { causaDefinitiva, conclusion, equipoOperativo }, user) {
    const i = await exigir(uuid, user, 'gestionar', 'Solo quien gestiona los incidentes los cierra');
    exigirAbierto(i);
    const pendientes = i.acciones.filter((a) => a.estado === 'PENDIENTE').length;
    if (pendientes) throw ApiError.badRequest(`No se puede cerrar: ${pendientes === 1 ? 'hay 1 acción pendiente' : `hay ${pendientes} acciones pendientes`}`);
    await sequelize.transaction(async (transaction) => {
      await i.update({ causaDefinitiva, conclusion: conclusion || null, estado: 'CERRADO', cerradoEn: new Date(), cerradoPorId: user.id, updatedBy: user.id }, { transaction });
      if (equipoOperativo && i.equipo?.estado === 'FUERA_SERVICIO') await i.equipo.update({ estado: 'OPERATIVO', updatedBy: user.id }, { transaction });
    });
    await avisar(i, [i.usuarioId, i.responsableId].filter((id) => id !== user.id), { titulo: `Se cerró el incidente N.° ${i.numero}`, intro: 'El incidente quedó cerrado con su causa y conclusión.' });
    return this.detalle(uuid, user);
  },

  async reabrir(uuid, user) {
    const i = await exigir(uuid, user, 'gestionar', 'Solo quien gestiona los incidentes los reabre');
    if (i.estado !== 'CERRADO') throw ApiError.badRequest('El incidente no está cerrado');
    await i.update({ estado: 'EN_INVESTIGACION', cerradoEn: null, cerradoPorId: null, updatedBy: user.id });
    return this.detalle(uuid, user);
  },

  async pdf(uuid, user) {
    const i = await accesible(uuid, user);
    const d = detalleDto(i, user);
    const visibles = new Set(d.adjuntos.map((a) => a.uuid));
    const fotos = [];
    for (const a of i.adjuntos.filter((x) => visibles.has(x.uuid) && /^image\/(jpeg|png)$/.test(x.mime || '')).slice(0, 12)) {
      try {
        fotos.push({ nombre: a.nombreOriginal, buffer: await leerDeDrive(a.idDrive) });
      } catch (error) {
        logger.error('No se pudo incluir una foto en el PDF del incidente', { message: error.message });
      }
    }
    const buffer = generarIncidentePdf({ incidente: d, tipo: TIPOS_INCIDENTE[d.tipo], gravedad: GRAVEDADES[d.gravedad], estado: ESTADOS_INCIDENTE[d.estado], fotos });
    return { numero: d.numero, buffer };
  },
};

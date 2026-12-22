import { sequelize } from '../connection.js';
import { logger } from '../../utils/logger.js';
import { usuarioActualId } from '../../utils/requestContext.js';
import { AspersionProgramacion } from './aspersionProgramacion.model.js';
import { AspersionProgramacionComponente } from './aspersionProgramacionComponente.model.js';

// Registra automáticamente en `aspersion_historial` cada cambio de una aspersión y de sus insumos.
// Campos que se siguen (los demás, como updated_at, no aportan).
export const CAMPOS_HISTORIAL = [
  'fecha', 'fincaId', 'hectareas', 'mezclaId', 'almacenId', 'medio', 'pistaId', 'tipo', 'cantidadCalculada', 'estado',
  'fechaEjecucion', 'observaciones', 'revisadoPorId', 'correoEnviadoEn', 'insumosDescontados', 'selloId', 'bloqueadaSello',
  'cicloUuid', 'representanteCorbanaNombre', 'administradorFincaNombre',
];

const valor = (v) => (v instanceof Date ? v.toISOString() : v === undefined ? null : v);
const igual = (a, b) => JSON.stringify(valor(a)) === JSON.stringify(valor(b)) || ((a !== null && a !== undefined) && (b !== null && b !== undefined) && String(a) === String(b));

function accionDe(cambios) {
  const c = Object.fromEntries(cambios.map((x) => [x.campo, x]));
  if (c.estado) return c.estado.nuevo === 'EJECUTADA' ? 'EJECUTADA' : c.estado.nuevo === 'CANCELADA' ? 'CANCELADA' : c.estado.anterior === 'EJECUTADA' ? 'EJECUCION_REVERTIDA' : 'ESTADO';
  if (c.revisadoPorId) return c.revisadoPorId.nuevo ? 'REVISADA' : 'REVISION_QUITADA';
  if (c.insumosDescontados) return c.insumosDescontados.nuevo ? 'PREPARADA' : 'PREPARACION_REVERTIDA';
  if (c.correoEnviadoEn && Object.keys(c).length === 1) return 'AVISO_ENVIADO';
  if (c.fecha && Object.keys(c).length <= 2) return 'REPROGRAMADA';
  return 'EDITADA';
}

async function guardar(aspersionId, accion, cambios, opts) {
  try {
    await sequelize.query(
      'INSERT INTO aspersion_historial (aspersion_programacion_id, usuario_id, accion, cambios) VALUES (?, ?, ?, ?)',
      { replacements: [aspersionId, usuarioActualId(), accion, cambios ? JSON.stringify(cambios) : null], transaction: opts?.transaction },
    );
  } catch (error) {
    // El historial nunca debe impedir el cambio.
    logger.error('No se pudo registrar el historial de la aspersión', { aspersionId, accion, message: error.message });
  }
}

AspersionProgramacion.addHook('afterCreate', (a, opts) =>
  guardar(a.id, 'CREADA', CAMPOS_HISTORIAL.filter((k) => (a.get(k) !== null && a.get(k) !== undefined)).map((k) => ({ campo: k, anterior: null, nuevo: valor(a.get(k)) })), opts),
);
AspersionProgramacion.addHook('afterUpdate', (a, opts) => {
  const cambios = CAMPOS_HISTORIAL.filter((k) => a.changed(k) && !igual(a.previous(k), a.get(k))).map((k) => ({ campo: k, anterior: valor(a.previous(k)), nuevo: valor(a.get(k)) }));
  if (a.changed('deletedAt') && a.get('deletedAt')) return guardar(a.id, 'ELIMINADA', null, opts);
  if (!cambios.length) return undefined;
  return guardar(a.id, accionDe(cambios), cambios, opts);
});
AspersionProgramacion.addHook('afterDestroy', (a, opts) => guardar(a.id, 'ELIMINADA', null, opts));

// Insumos: cantidad cambiada, insumo agregado o quitado.
const insumo = (c, anterior, nuevo) => [{ campo: 'insumo', articuloId: c.articuloId, adicional: Boolean(c.esAdicional), anterior, nuevo }];
AspersionProgramacionComponente.addHook('afterCreate', (c, opts) => {
  // Al crear la aspersión se crean todos sus insumos: ya quedan en «CREADA» (cantidad de mezcla); solo se registran los adicionales.
  if (!c.esAdicional) return undefined;
  return guardar(c.aspersionProgramacionId, 'INSUMO_AGREGADO', insumo(c, null, valor(c.cantidad)), opts);
});
AspersionProgramacionComponente.addHook('afterUpdate', (c, opts) => {
  if (!c.changed('cantidad') || igual(c.previous('cantidad'), c.cantidad)) return undefined;
  return guardar(c.aspersionProgramacionId, 'INSUMO_CAMBIADO', insumo(c, valor(c.previous('cantidad')), valor(c.cantidad)), opts);
});
AspersionProgramacionComponente.addHook('afterDestroy', (c, opts) => guardar(c.aspersionProgramacionId, 'INSUMO_QUITADO', insumo(c, valor(c.cantidad), null), opts));

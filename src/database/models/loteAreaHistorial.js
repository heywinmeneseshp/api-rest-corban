import { sequelize } from '../connection.js';
import { logger } from '../../utils/logger.js';
import { usuarioActualId } from '../../utils/requestContext.js';
import { Lote } from './lote.model.js';

// Registra en `lote_area_historial` cada cambio del área bruta (`area`) y del área de fumigación de un lote.
const CAMPOS = { area: 'BRUTA', areaFumigacion: 'FUMIGACION' };
const num = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100) / 100);

async function guardar(loteId, campo, anterior, nuevo, opts) {
  try {
    await sequelize.query('INSERT INTO lote_area_historial (lote_id, usuario_id, campo, anterior, nuevo) VALUES (?, ?, ?, ?, ?)', {
      replacements: [loteId, usuarioActualId(), campo, anterior, nuevo],
      transaction: opts?.transaction,
    });
  } catch (error) {
    // El historial nunca debe impedir el cambio.
    logger.error('No se pudo registrar el historial de área del lote', { loteId, campo, message: error.message });
  }
}

Lote.addHook('afterCreate', async (l, opts) => {
  for (const [k, campo] of Object.entries(CAMPOS)) if (num(l.get(k)) !== null) await guardar(l.id, campo, null, num(l.get(k)), opts);
});
Lote.addHook('afterUpdate', async (l, opts) => {
  for (const [k, campo] of Object.entries(CAMPOS)) {
    if (!l.changed(k)) continue;
    const antes = num(l.previous(k));
    const ahora = num(l.get(k));
    if (antes !== ahora) await guardar(l.id, campo, antes, ahora, opts);
  }
});

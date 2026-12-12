import { rechazoCorteRepository } from '../../repositories/agricola/rechazoCorte.repository.js';
import { cargarCatalogos, resolverProductosPorNombre, esSemanaAnterior, recalcularProduccionSemanal } from './programacionCorte.service.js';
import { Semana, Finca, RechazoCorte } from '../../database/associations.js';
import { sequelize } from '../../database/connection.js';
import { ApiError } from '../../utils/ApiError.js';
import { configuracionService } from '../sistema/configuracion.service.js';
import { logger } from '../../utils/logger.js';

// Recibe (vía webhook, ver requireApiKey.middleware.js) el listado completo
// de Rechazos ACTIVOS de una semana desde api-rest-banarica, y reemplaza por
// completo lo que Corbana tenía guardado de esa semana — mismo criterio que
// programacionCorteService.reemplazarFilasSemana: no tiene sentido "omitir",
// si Logística ya no tiene un rechazo que antes sí tenía (se eliminó,
// restauró o cambió de cantidad), el espejo debe reflejar eso tal cual.
//
// Solo se guarda si la semana ya existe en Corbana Y es igual o posterior a
// la primera semana a la que se le cargó Programación de Corte alguna vez
// (ver programacionCorteService.actualizarPrimeraSemanaSiAplica) — semanas
// más viejas quedaron fuera del seguimiento de Corbana desde antes de que
// existiera esta integración, y no tiene sentido empezar a rastrear sus
// rechazos ahora. En ambos casos de "no aplica" se responde OK sin guardar
// nada (silencioso, ver AskUserQuestion confirmado con el usuario).
// Clave de un rechazo para reconocerlo en la siguiente sincronización (no tiene id propio de Logística).
function claveRechazo(r) {
  return [r.semanaId, r.fechaRechazo, r.fechaCorte || '', r.fincaOriginalId || r.fincaId, r.productoId || '', r.cajas, r.motivo || ''].join('|');
}

async function syncSemanaWebhook(semanaCodigo, rechazos) {
  if (!semanaCodigo) throw ApiError.badRequest('Debes indicar la semana');
  if (!Array.isArray(rechazos)) throw ApiError.badRequest('Debes indicar el listado de rechazos');

  const semana = await Semana.findOne({ where: { codigo: semanaCodigo } });
  if (!semana) return { aplicado: false, motivo: 'Semana no encontrada en Corbana' };

  const primeraSemanaId = await configuracionService.getPrimeraSemanaProgramacionId();
  if (!primeraSemanaId) return { aplicado: false, motivo: 'Corbana todavía no tiene ninguna semana con Programación de Corte' };

  const primeraSemana = await Semana.findByPk(primeraSemanaId, { attributes: ['anio', 'numeroSemana'] });
  if (primeraSemana && esSemanaAnterior(semana, primeraSemana)) {
    return { aplicado: false, motivo: 'Semana anterior al inicio del seguimiento de Programación de Corte en Corbana' };
  }

  const { fincaPorCodigo } = await cargarCatalogos();

  const filasValidas = [];
  const omitidas = [];
  for (const r of rechazos) {
    const fincaCodigo = String(r.fincaCodigo || '').trim().toUpperCase();
    const fincaId = fincaPorCodigo.get(fincaCodigo);
    if (!fincaId) {
      omitidas.push({ fincaCodigo, motivo: 'Finca no encontrada en Corbana' });
      continue;
    }
    filasValidas.push({ ...r, fincaId });
  }

  const nombresProducto = [...new Set(filasValidas.map((f) => String(f.productoNombre || '').trim()).filter(Boolean))];
  const { porNombre: productoPorNombre } = await resolverProductosPorNombre(nombresProducto, null);

  const aInsertar = filasValidas
    .filter((f) => !Number.isNaN(new Date(f.fechaRechazo).getTime()))
    .map((f) => ({
      fechaRechazo: new Date(f.fechaRechazo).toISOString().slice(0, 10),
      // fechaCorte (fecha real de cosecha, viene como "fechaLlenado" del
      // lado de Logística — fecha de llenado del contenedor) puede no venir
      // si Logística no encontró el listado exacto de ese rechazo (ver
      // rechazo.service.js#_avisarCorbanaRechazos en api-rest-banarica).
      fechaCorte: f.fechaLlenado && !Number.isNaN(new Date(f.fechaLlenado).getTime())
        ? new Date(f.fechaLlenado).toISOString().slice(0, 10)
        : null,
      fincaId: f.fincaId,
      semanaId: semana.id,
      productoId: productoPorNombre.get(String(f.productoNombre || '').trim()) || null,
      cajas: Math.round(Number(f.cajas) || 0),
      motivo: f.motivo ? String(f.motivo).slice(0, 150) : null, // la columna es de 150
    }));

  // Ajustes manuales de finca guardados para esta semana: se vuelven a aplicar a los rechazos que coinciden.
  const ajustes = await sequelize.query('SELECT clave, finca_id AS fincaId FROM rechazo_corte_ajustes WHERE semana_id = :s', {
    replacements: { s: semana.id }, type: 'SELECT',
  });
  if (ajustes.length) {
    const porClave = new Map(ajustes.map((a) => [a.clave, a.fincaId]));
    for (const r of aInsertar) {
      const destino = porClave.get(claveRechazo(r));
      if (destino && destino !== r.fincaId) {
        r.fincaOriginalId = r.fincaId;
        r.fincaId = destino;
      }
    }
  }

  // Fincas con rechazos antes del reemplazo: también se recalculan (si ya no traen rechazo, su producción baja).
  const [previas] = await sequelize.query('SELECT DISTINCT finca_id AS fincaId FROM rechazos_corte WHERE semana_id = :s', { replacements: { s: semana.id } });
  await sequelize.transaction(async (transaction) => {
    await rechazoCorteRepository.deleteBySemana(semana.id, { transaction });
    if (aInsertar.length > 0) {
      await rechazoCorteRepository.bulkCreate(aInsertar, { transaction });
    }
  });

  // Producción semanal = programadas + rechazadas: se recalcula la semana para las fincas afectadas.
  const fincas = new Set([...previas.map((x) => x.fincaId), ...aInsertar.flatMap((x) => [x.fincaId, x.fincaOriginalId].filter(Boolean))]);
  await recalcularProduccionSemanal([...fincas].map((fincaId) => ({ fincaId, semanaId: semana.id })), null);

  if (omitidas.length > 0) {
    logger.warn('Rechazos de Logística con finca no encontrada en Corbana', { semanaCodigo, omitidas });
  }

  return { aplicado: true, creados: aInsertar.length, omitidos: omitidas.length };
}

export const rechazoCorteService = {
  syncSemanaWebhook,

  // Cambio manual de la finca de un rechazo. Queda guardado como ajuste para que la próxima sincronización lo respete.
  async cambiarFinca(uuid, fincaUuid, actorId) {
    const rechazo = await RechazoCorte.findOne({ where: { uuid } });
    if (!rechazo) throw ApiError.notFound('Rechazo no encontrado');
    const finca = await Finca.findOne({ where: { uuid: fincaUuid } });
    if (!finca) throw ApiError.notFound('Finca no encontrada');
    const original = rechazo.fincaOriginalId || rechazo.fincaId;
    const clave = claveRechazo({ ...rechazo.get(), fincaOriginalId: original });
    const anterior = rechazo.fincaId;
    if (finca.id === original) {
      await sequelize.query('DELETE FROM rechazo_corte_ajustes WHERE clave = :clave', { replacements: { clave } });
      await rechazo.update({ fincaId: original, fincaOriginalId: null });
    } else {
      await sequelize.query(
        `INSERT INTO rechazo_corte_ajustes (clave, semana_id, finca_id, created_by, updated_by, created_at, updated_at)
         VALUES (:clave, :semana, :finca, :actor, :actor, NOW(), NOW())
         ON DUPLICATE KEY UPDATE finca_id = VALUES(finca_id), updated_by = VALUES(updated_by), updated_at = NOW()`,
        { replacements: { clave, semana: rechazo.semanaId, finca: finca.id, actor: actorId ?? null } },
      );
      await rechazo.update({ fincaId: finca.id, fincaOriginalId: original });
    }
    // Producción semanal de las dos fincas (la que pierde y la que gana el rechazo).
    await recalcularProduccionSemanal([...new Set([anterior, finca.id])].map((fincaId) => ({ fincaId, semanaId: rechazo.semanaId })), actorId);
    return { uuid, fincaId: finca.id, fincaOriginalId: finca.id === original ? null : original };
  },

  async getResumenPorSemana(semanaUuid) {
    const semana = await Semana.findOne({ where: { uuid: semanaUuid } });
    if (!semana) throw ApiError.notFound('Semana no encontrada');
    const totales = await rechazoCorteRepository.sumarCajasPorFincaYSemana(semana.id);
    return totales.map((t) => ({ fincaId: t.fincaId, totalCajas: Number(t.totalCajas) }));
  },
};

export default rechazoCorteService;

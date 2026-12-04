'use strict';

// Histórico de los objetivos de evaluación: cada cambio (crear, cambiar cantidad / rango de edad, activar, desactivar, eliminar) deja una foto
// con la fecha desde la que rige. El cumplimiento de una semana pasada se mide contra los objetivos vigentes en esa semana.
// Se llena con lo que se sabe de los existentes: su valor actual desde que se crearon y, si están inactivos o eliminados, el cierre.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tablas.includes('objetivos_evaluacion_historial')) return;
    await queryInterface.createTable('objetivos_evaluacion_historial', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      objetivo_id: { type: Sequelize.INTEGER, allowNull: false },
      cantidad: { type: Sequelize.INTEGER, allowNull: false },
      edad_minima: { type: Sequelize.INTEGER, allowNull: true },
      edad_maxima: { type: Sequelize.INTEGER, allowNull: true },
      activo: { type: Sequelize.BOOLEAN, allowNull: false },
      desde: { type: Sequelize.DATE, allowNull: false },
      usuario_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('objetivos_evaluacion_historial', ['objetivo_id', 'desde'], { name: 'idx_obj_eval_hist_objetivo' });
    await queryInterface.sequelize.query(`
      INSERT INTO objetivos_evaluacion_historial (objetivo_id, cantidad, edad_minima, edad_maxima, activo, desde, usuario_id, created_at)
      SELECT id, cantidad, edad_minima, edad_maxima, 1, created_at, created_by, NOW() FROM objetivos_evaluacion`);
    await queryInterface.sequelize.query(`
      INSERT INTO objetivos_evaluacion_historial (objetivo_id, cantidad, edad_minima, edad_maxima, activo, desde, usuario_id, created_at)
      SELECT id, cantidad, edad_minima, edad_maxima, 0, COALESCE(deleted_at, updated_at), COALESCE(deleted_by, updated_by), NOW()
        FROM objetivos_evaluacion WHERE deleted_at IS NOT NULL OR estado = 0`);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('objetivos_evaluacion_historial');
  },
};

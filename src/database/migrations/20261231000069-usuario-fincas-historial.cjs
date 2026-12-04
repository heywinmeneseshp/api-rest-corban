'use strict';

// Histórico de las fincas asignadas a cada usuario (asignar / quitar con la fecha desde la que rige), para medir el cumplimiento de los
// objetivos de evaluación de cada analista frente a las fincas que tenía en cada semana. Como antes no había historia, las asignaciones actuales
// se toman como vigentes desde siempre (2000-01-01); de aquí en adelante cada cambio queda con su fecha.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tablas.includes('usuario_fincas_historial')) return;
    await queryInterface.createTable('usuario_fincas_historial', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      user_id: { type: Sequelize.INTEGER, allowNull: false },
      finca_id: { type: Sequelize.INTEGER, allowNull: false },
      asignada: { type: Sequelize.BOOLEAN, allowNull: false },
      desde: { type: Sequelize.DATE, allowNull: false },
      usuario_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('usuario_fincas_historial', ['user_id', 'finca_id', 'desde'], { name: 'idx_usuario_fincas_hist' });
    await queryInterface.sequelize.query(`
      INSERT INTO usuario_fincas_historial (user_id, finca_id, asignada, desde, usuario_id, created_at)
      SELECT user_id, finca_id, 1, '2000-01-01 00:00:00', created_by, NOW() FROM usuario_fincas`);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('usuario_fincas_historial');
  },
};

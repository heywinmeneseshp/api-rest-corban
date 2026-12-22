'use strict';

// Historial de cambios del área bruta y del área de fumigación de cada lote (el área en producción ya tiene su histórico
// semanal en lote_area_produccion). Lo llenan los hooks del modelo Lote (ver loteAreaHistorial.js).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('lote_area_historial', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      lote_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'lotes', key: 'id' }, onDelete: 'CASCADE' },
      usuario_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      campo: { type: Sequelize.STRING(20), allowNull: false },
      anterior: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      nuevo: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      created_at: { type: Sequelize.DATE(3), allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)') },
    });
    await queryInterface.addIndex('lote_area_historial', ['lote_id', 'created_at'], { name: 'lote_area_historial_lote_fecha' });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('lote_area_historial');
  },
};

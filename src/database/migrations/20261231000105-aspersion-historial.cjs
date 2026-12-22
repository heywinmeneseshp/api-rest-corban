'use strict';

// Historial de cambios de cada aspersión programada: quién cambió qué y cuándo (fecha, hectáreas, mezcla, estado,
// revisión, aviso, preparación, insumos...). Lo llenan los hooks de los modelos (ver aspersionHistorial.js).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('aspersion_historial', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      aspersion_programacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'aspersion_programaciones', key: 'id' }, onDelete: 'CASCADE' },
      usuario_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      accion: { type: Sequelize.STRING(40), allowNull: false },
      cambios: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE(3), allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)') },
    });
    await queryInterface.addIndex('aspersion_historial', ['aspersion_programacion_id', 'created_at'], { name: 'aspersion_historial_asp_fecha' });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('aspersion_historial');
  },
};

'use strict';

// Manejo (orgánico / convencional) de cada lote con vigencia por semana de embolse: cada registro rige desde `semana_id` hasta el siguiente.
// Sin registros = convencional. La clase de un racimo sale de su cinta, así que cambiar el lote no toca los racimos ya embolsados.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tablas.includes('lote_manejos')) return;
    await queryInterface.createTable('lote_manejos', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      lote_id: { type: Sequelize.INTEGER, allowNull: false },
      organico: { type: Sequelize.BOOLEAN, allowNull: false },
      semana_id: { type: Sequelize.INTEGER, allowNull: false },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('lote_manejos', ['lote_id', 'semana_id'], { name: 'lote_manejos_lote_semana', unique: true });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('lote_manejos');
  },
};

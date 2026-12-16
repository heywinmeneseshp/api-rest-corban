'use strict';

// Caja menor: observaciones del gasto.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('caja_menor_gastos');
    if (!cols.observacion) await queryInterface.addColumn('caja_menor_gastos', 'observacion', { type: Sequelize.STRING(500), allowNull: true, after: 'valor' });
  },
  async down() {},
};

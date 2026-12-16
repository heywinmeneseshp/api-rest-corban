'use strict';

// Caja menor: cada concepto de la factura lleva cantidad y valor unitario (valor = cantidad × valor unitario).
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('caja_menor_gasto_conceptos');
    if (!cols.cantidad) await queryInterface.addColumn('caja_menor_gasto_conceptos', 'cantidad', { type: Sequelize.DECIMAL(12, 3), allowNull: false, defaultValue: 1, after: 'concepto' });
    if (!cols.valor_unitario) {
      await queryInterface.addColumn('caja_menor_gasto_conceptos', 'valor_unitario', { type: Sequelize.DECIMAL(14, 2), allowNull: true, after: 'cantidad' });
      await queryInterface.sequelize.query('UPDATE caja_menor_gasto_conceptos SET valor_unitario = valor WHERE valor_unitario IS NULL');
    }
  },
  async down() {},
};

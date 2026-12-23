'use strict';

// Emisión foliar: las hojas totales admiten decimales (ej. 2.4 = 2 hojas y la candela en 0.4). En ese caso no se pide candela.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('emision_foliar', 'hojas_totales', { type: Sequelize.DECIMAL(6, 2), allowNull: false, defaultValue: 0 });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('emision_foliar', 'hojas_totales', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
  },
};

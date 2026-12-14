'use strict';

// Embolse prematuro: se hace en la semana N ("semana cero") pero se registra con la cinta/semana de embolse N+1.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('racimo_movimientos', 'prematuro', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      after: 'es_ajuste',
    });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('racimo_movimientos', 'prematuro');
  },
};

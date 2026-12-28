'use strict';

// Estimaciones enviadas después del límite de envío: quedan pendientes de aprobación como un «cambio» sin estimación vigente todavía
// (estimacion_id NULL, cajas_anterior NULL) y marcado fuera_de_plazo. Al aprobarse se crea la estimación.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('estimaciones_finca_cambios', 'estimacion_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.changeColumn('estimaciones_finca_cambios', 'cajas_anterior', { type: Sequelize.DECIMAL(10, 2), allowNull: true });
    await queryInterface.addColumn('estimaciones_finca_cambios', 'fuera_de_plazo', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.removeColumn('estimaciones_finca_cambios', 'fuera_de_plazo');
    await queryInterface.changeColumn('estimaciones_finca_cambios', 'cajas_anterior', { type: Sequelize.DECIMAL(10, 2), allowNull: false });
    await queryInterface.changeColumn('estimaciones_finca_cambios', 'estimacion_id', { type: Sequelize.INTEGER, allowNull: false });
  },
};

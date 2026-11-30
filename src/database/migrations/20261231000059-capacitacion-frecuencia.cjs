'use strict';

// Frecuencia de la capacitación para programarla: cada N días, semanas o meses (vacío = única vez). Al cerrarla se programa
// sola la siguiente. `frecuencia` (texto) queda como la descripción («Cada 6 meses») para el formato de registro.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('capacitaciones');
    if (!cols.frecuencia_cada) await queryInterface.addColumn('capacitaciones', 'frecuencia_cada', { type: Sequelize.INTEGER, allowNull: true });
    if (!cols.frecuencia_unidad) {
      await queryInterface.addColumn('capacitaciones', 'frecuencia_unidad', { type: Sequelize.ENUM('DIAS', 'SEMANAS', 'MESES'), allowNull: true });
    }
    if (!cols.origen_id) await queryInterface.addColumn('capacitaciones', 'origen_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    for (const c of ['origen_id', 'frecuencia_unidad', 'frecuencia_cada']) await queryInterface.removeColumn('capacitaciones', c);
  },
};

'use strict';

// Objetivos de evaluación: por defecto la cantidad de un objetivo de finca es por estación (meta = cantidad × estaciones). Con
// `objetivos_total_fijo` la cantidad es el total semanal de la finca (no se multiplica). Se configura desde Objetivos de Evaluación.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('fincas');
    if (!cols.objetivos_total_fijo) {
      await queryInterface.addColumn('fincas', 'objetivos_total_fijo', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('fincas', 'objetivos_total_fijo');
  },
};

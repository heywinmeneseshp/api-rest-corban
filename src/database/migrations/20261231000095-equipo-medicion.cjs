'use strict';

// Equipos: qué lectura usa cada uno (kilometraje, horas de uso, ambas o ninguna), para pedir solo esa al registrar mantenimientos.
// Las existentes se deducen de sus lecturas actuales.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('equipos');
    if (!cols.medicion) {
      await queryInterface.addColumn('equipos', 'medicion', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'AMBOS', after: 'kilometraje' });
      await queryInterface.sequelize.query(`
        UPDATE equipos SET medicion = CASE
          WHEN kilometraje > 0 AND horometro > 0 THEN 'AMBOS'
          WHEN kilometraje > 0 THEN 'KM'
          WHEN horometro > 0 THEN 'HORAS'
          ELSE 'NINGUNA' END`);
    }
  },
  async down() {},
};

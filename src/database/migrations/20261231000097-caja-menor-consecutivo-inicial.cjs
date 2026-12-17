'use strict';

// Caja menor: número con que empieza el consecutivo de sus legalizaciones (p. ej. para seguir la numeración que se llevaba en papel).
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('cajas_menores');
    if (!cols.consecutivo_inicial) await queryInterface.addColumn('cajas_menores', 'consecutivo_inicial', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 });
  },
  async down() {},
};

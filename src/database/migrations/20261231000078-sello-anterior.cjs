'use strict';

// Dron, ejecución parcial: lo que queda en el tanque se vuelve a sellar con un sello nuevo. `sello_anterior_id` enlaza ese sello
// con el anterior (para encontrar la entrada de la mezcla preparada al ejecutar la parte restante).
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('aspersion_sellos');
    if (cols.sello_anterior_id) return;
    await queryInterface.addColumn('aspersion_sellos', 'sello_anterior_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('aspersion_sellos', 'sello_anterior_id');
  },
};

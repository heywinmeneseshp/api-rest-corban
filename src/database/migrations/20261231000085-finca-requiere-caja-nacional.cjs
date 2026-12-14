'use strict';
// Fincas que deben registrar caja nacional cada semana: sin ese registro no pueden registrar racimos de la semana siguiente.
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('fincas');
    if (!t.requiere_caja_nacional) {
      await queryInterface.addColumn('fincas', 'requiere_caja_nacional', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('fincas', 'requiere_caja_nacional');
  },
};

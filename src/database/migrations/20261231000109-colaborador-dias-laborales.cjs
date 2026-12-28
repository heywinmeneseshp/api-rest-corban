'use strict';

// Informes de asistencia: días que cada colaborador debe trabajar (para el ausentismo) y si marca asistencia.
// dias_laborales: 7 caracteres lunes→domingo ('1' trabaja, '0' no). NULL = predeterminado lunes a sábado.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('colaboradores', 'dias_laborales', { type: Sequelize.STRING(7), allowNull: true });
    await queryInterface.addColumn('colaboradores', 'marca_asistencia', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('colaboradores', 'marca_asistencia');
    await queryInterface.removeColumn('colaboradores', 'dias_laborales');
  },
};

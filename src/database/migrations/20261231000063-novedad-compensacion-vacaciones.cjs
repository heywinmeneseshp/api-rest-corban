'use strict';

// Novedad «Compensación de vacaciones»: las vacaciones se pagan en dinero en vez de disfrutarse. Se registra la fecha de
// pago y los días hábiles compensados (`dias`), que se descuentan del saldo de vacaciones. No es una ausencia.
const TIPOS = [
  'VACACIONES',
  'COMPENSATORIO_GANADO',
  'COMPENSATORIO_TOMADO',
  'INCAPACIDAD',
  'PERMISO_REMUNERADO',
  'PERMISO_NO_REMUNERADO',
  'LICENCIA',
  'CALAMIDAD',
];

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('asistencia_novedades', 'tipo', { type: Sequelize.ENUM(...TIPOS, 'COMPENSACION_VACACIONES'), allowNull: false });
    const cols = await queryInterface.describeTable('asistencia_novedades');
    if (!cols.dias) await queryInterface.addColumn('asistencia_novedades', 'dias', { type: Sequelize.DECIMAL(6, 2), allowNull: true });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.removeColumn('asistencia_novedades', 'dias');
    await queryInterface.changeColumn('asistencia_novedades', 'tipo', { type: Sequelize.ENUM(...TIPOS), allowNull: false });
  },
};

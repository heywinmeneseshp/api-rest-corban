'use strict';

// Fecha del último cambio de contraseña: con la periodicidad configurada (Configuración → Contraseñas) se pide actualizarla.
// Los usuarios que ya existen arrancan con hoy, para que no se les pida a todos de golpe.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'password_actualizada_en', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.sequelize.query('UPDATE users SET password_actualizada_en = NOW()');
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('users', 'password_actualizada_en');
  },
};

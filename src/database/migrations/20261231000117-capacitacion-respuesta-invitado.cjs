'use strict';

// Respuesta del invitado a una capacitación (Aceptar / Rechazar). Mientras no responda, no haya marcado asistencia y la
// capacitación no esté cerrada, la invitación queda fija en la campana de la web.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('capacitacion_invitados');
    if (!cols.respuesta) await queryInterface.addColumn('capacitacion_invitados', 'respuesta', { type: Sequelize.ENUM('ACEPTADA', 'RECHAZADA'), allowNull: true });
    if (!cols.respondida_en) await queryInterface.addColumn('capacitacion_invitados', 'respondida_en', { type: Sequelize.DATE, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('capacitacion_invitados', 'respondida_en');
    await queryInterface.removeColumn('capacitacion_invitados', 'respuesta');
  },
};

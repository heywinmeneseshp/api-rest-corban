'use strict';

// Firma del colaborador dibujada en App Finca (trazos: { ancho, alto, trazos }). Se pide al marcar una capacitación si no la
// tiene (los colaboradores sin usuario no tienen firma de perfil) y sale en el registro de asistencia.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('colaboradores');
    if (!cols.firma_trazos) await queryInterface.addColumn('colaboradores', 'firma_trazos', { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('colaboradores', 'firma_trazos');
  },
};

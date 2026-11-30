'use strict';

// Firma del capacitador (se dibuja en App Finca al cerrar la capacitación). Se guardan los trazos (JSON: ancho, alto y la lista
// de trazos con sus puntos); la web los convierte en imagen para el formato de registro.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('capacitaciones');
    if (!cols.firma_capacitador) await queryInterface.addColumn('capacitaciones', 'firma_capacitador', { type: Sequelize.JSON, allowNull: true });
    if (!cols.firma_capacitador_en) await queryInterface.addColumn('capacitaciones', 'firma_capacitador_en', { type: Sequelize.DATE, allowNull: true });
    if (!cols.firma_capacitador_por) await queryInterface.addColumn('capacitaciones', 'firma_capacitador_por', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    for (const c of ['firma_capacitador_por', 'firma_capacitador_en', 'firma_capacitador']) await queryInterface.removeColumn('capacitaciones', c);
  },
};

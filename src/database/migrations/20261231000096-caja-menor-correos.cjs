'use strict';

// Caja menor: correos a los que se envía el PDF de cada legalización (el responsable y los usuarios autorizados van en copia)
// y cuándo / quién envió por última vez el correo de una legalización.
module.exports = {
  async up(queryInterface, Sequelize) {
    const caja = await queryInterface.describeTable('cajas_menores');
    if (!caja.correos_destino) await queryInterface.addColumn('cajas_menores', 'correos_destino', { type: Sequelize.TEXT, allowNull: true });
    const leg = await queryInterface.describeTable('caja_menor_legalizaciones');
    if (!leg.correo_enviado_en) await queryInterface.addColumn('caja_menor_legalizaciones', 'correo_enviado_en', { type: Sequelize.DATE, allowNull: true });
    if (!leg.correo_enviado_por_id) await queryInterface.addColumn('caja_menor_legalizaciones', 'correo_enviado_por_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down() {},
};

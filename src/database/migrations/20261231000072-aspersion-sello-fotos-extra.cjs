'use strict';

// Sello de la mezcla (dron): hasta 3 fotos por sello y por verificación. La primera sigue en id_drive/url_drive/nombre_drive; las
// adicionales van en `fotos_extra` ([{ idDrive, urlDrive, nombreDrive }]).
module.exports = {
  async up(queryInterface, Sequelize) {
    for (const tabla of ['aspersion_sellos', 'aspersion_sello_verificaciones']) {
      const cols = await queryInterface.describeTable(tabla);
      if (!cols.fotos_extra) await queryInterface.addColumn(tabla, 'fotos_extra', { type: Sequelize.JSON, allowNull: true });
    }
  },
  async down(queryInterface) {
    for (const tabla of ['aspersion_sellos', 'aspersion_sello_verificaciones']) await queryInterface.removeColumn(tabla, 'fotos_extra');
  },
};

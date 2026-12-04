'use strict';

// Aspersión terrestre (sin aeronave, piloto ni recorrido KML): nuevo valor del medio en programaciones y comprobantes.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query("ALTER TABLE aspersion_programaciones MODIFY medio ENUM('AVION','DRON','TERRESTRE') NULL");
    await queryInterface.sequelize.query("ALTER TABLE comprobantes_aspersion MODIFY medio ENUM('AVION','DRON','TERRESTRE') NULL");
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("UPDATE aspersion_programaciones SET medio = NULL WHERE medio = 'TERRESTRE'");
    await queryInterface.sequelize.query("UPDATE comprobantes_aspersion SET medio = NULL WHERE medio = 'TERRESTRE'");
    await queryInterface.sequelize.query("ALTER TABLE aspersion_programaciones MODIFY medio ENUM('AVION','DRON') NULL");
    await queryInterface.sequelize.query("ALTER TABLE comprobantes_aspersion MODIFY medio ENUM('AVION','DRON') NULL");
  },
};

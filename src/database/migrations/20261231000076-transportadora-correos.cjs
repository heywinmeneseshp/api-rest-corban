'use strict';

// Correos de cada transportadora (uno o varios) para enviarle su estimación de contenedores. Se llenan con el correo de
// Logística al sincronizar si están vacíos, y se pueden editar en Corbana.
module.exports = {
  async up(queryInterface, Sequelize) {
    const c = await queryInterface.describeTable('transportadoras');
    if (!c.correos) await queryInterface.addColumn('transportadoras', 'correos', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.sequelize.query("UPDATE transportadoras SET correos = JSON_ARRAY(LOWER(TRIM(email))) WHERE correos IS NULL AND email IS NOT NULL AND TRIM(email) <> ''");
  },
  async down() {},
};

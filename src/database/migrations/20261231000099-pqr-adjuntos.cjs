'use strict';

// Soportes de las PQR (fotos, PDF, Word, Excel) en Google Drive: de la PQR (mensaje_id null) o de un mensaje.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('pqr_adjuntos')) {
      await queryInterface.createTable('pqr_adjuntos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        pqr_id: { type: Sequelize.INTEGER, allowNull: false },
        mensaje_id: { type: Sequelize.INTEGER, allowNull: true },
        id_drive: { type: Sequelize.STRING(100), allowNull: false },
        url_drive: { type: Sequelize.STRING(500), allowNull: true },
        nombre_original: { type: Sequelize.STRING(255), allowNull: true },
        mime: { type: Sequelize.STRING(100), allowNull: true },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('pqr_adjuntos', ['pqr_id'], { name: 'pqr_adjuntos_pqr' });
    }
  },
  async down() {},
};

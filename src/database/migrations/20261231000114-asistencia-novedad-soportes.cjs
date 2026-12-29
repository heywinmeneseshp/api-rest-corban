'use strict';

// Soportes (incapacidad, permiso firmado...) de las novedades de asistencia, guardados en Google Drive.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = await queryInterface.showAllTables();
    if (tablas.includes('asistencia_novedad_soportes')) return;
    await queryInterface.createTable('asistencia_novedad_soportes', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      novedad_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'asistencia_novedades', key: 'id' }, onDelete: 'CASCADE' },
      id_drive: { type: Sequelize.STRING(100), allowNull: false },
      nombre_original: { type: Sequelize.STRING(255), allowNull: true },
      mime: { type: Sequelize.STRING(120), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('asistencia_novedad_soportes', ['novedad_id'], { name: 'idx_novedad_soportes_novedad' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('asistencia_novedad_soportes');
  },
};

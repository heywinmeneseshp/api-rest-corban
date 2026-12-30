'use strict';

// Permisos adicionales por usuario: se suman a los de sus roles (no los quitan).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('usuario_permisos', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      user_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
      permiso_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'permisos', key: 'id' }, onDelete: 'CASCADE' },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('usuario_permisos', ['user_id', 'permiso_id'], { unique: true });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('usuario_permisos');
  },
};

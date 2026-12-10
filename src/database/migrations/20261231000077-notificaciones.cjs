'use strict';

// Bandeja de notificaciones por usuario: cada aviso que se manda a la app móvil (push) queda guardado aquí para verlo en la web
// (campana del banner superior), aunque el usuario no tenga el celular registrado.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tablas.includes('notificaciones')) return;
    await queryInterface.createTable('notificaciones', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      user_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
      titulo: { type: Sequelize.STRING(200), allowNull: false },
      cuerpo: { type: Sequelize.STRING(500), allowNull: true },
      data: { type: Sequelize.JSON, allowNull: true },
      leida_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('notificaciones', ['user_id', 'created_at']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('notificaciones');
  },
};

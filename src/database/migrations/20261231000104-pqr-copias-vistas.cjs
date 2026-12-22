'use strict';

// PQR como en Logística: usuarios en copia (ven la PQR y escriben en su turno), la última vez que cada usuario
// abrió cada PQR y quién hizo el último cambio (para marcar las que tienen novedades sin ver).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('pqr_copias', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      pqr_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'pqrs', key: 'id' }, onDelete: 'CASCADE' },
      usuario_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      agregado_por_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('pqr_copias', ['pqr_id', 'usuario_id'], { unique: true, name: 'pqr_copias_pqr_usuario' });

    await queryInterface.createTable('pqr_vistas', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      pqr_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'pqrs', key: 'id' }, onDelete: 'CASCADE' },
      usuario_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      visto_en: { type: Sequelize.DATE(3), allowNull: false },
    });
    await queryInterface.addIndex('pqr_vistas', ['pqr_id', 'usuario_id'], { unique: true, name: 'pqr_vistas_pqr_usuario' });

    await queryInterface.addColumn('pqrs', 'actualizado_por_id', { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } });
    await queryInterface.addColumn('pqrs', 'actualizado_en', { type: Sequelize.DATE(3), allowNull: true });
    // Las existentes: el último cambio fue el último mensaje (o la creación).
    await queryInterface.sequelize.query(`
      UPDATE pqrs p SET
        actualizado_por_id = COALESCE((SELECT m.usuario_id FROM pqr_mensajes m WHERE m.pqr_id = p.id ORDER BY m.id DESC LIMIT 1), p.usuario_id),
        actualizado_en = COALESCE((SELECT MAX(m.created_at) FROM pqr_mensajes m WHERE m.pqr_id = p.id), p.created_at)`);
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('pqrs', 'actualizado_en');
    await queryInterface.removeColumn('pqrs', 'actualizado_por_id');
    await queryInterface.dropTable('pqr_vistas');
    await queryInterface.dropTable('pqr_copias');
  },
};

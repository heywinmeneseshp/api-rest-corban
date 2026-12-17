'use strict';

// PQR (peticiones, quejas, reclamos y sugerencias): cualquier usuario las envía y ve las suyas; quien tiene
// `pqr.gestionar` ve todas, las responde y les cambia el estado. La conversación va en pqr_mensajes.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('pqrs')) {
      await queryInterface.createTable('pqrs', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        numero: { type: Sequelize.INTEGER, allowNull: false },
        tipo: { type: Sequelize.STRING(20), allowNull: false },
        asunto: { type: Sequelize.STRING(200), allowNull: false },
        descripcion: { type: Sequelize.TEXT, allowNull: false },
        estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'ABIERTA' },
        usuario_id: { type: Sequelize.INTEGER, allowNull: false },
        cerrada_en: { type: Sequelize.DATE, allowNull: true },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        updated_by: { type: Sequelize.INTEGER, allowNull: true },
        deleted_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      });
      await queryInterface.addIndex('pqrs', ['usuario_id'], { name: 'pqrs_usuario' });
      await queryInterface.addIndex('pqrs', ['estado'], { name: 'pqrs_estado' });
    }
    if (!tablas.includes('pqr_mensajes')) {
      await queryInterface.createTable('pqr_mensajes', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        pqr_id: { type: Sequelize.INTEGER, allowNull: false },
        usuario_id: { type: Sequelize.INTEGER, allowNull: false },
        mensaje: { type: Sequelize.TEXT, allowNull: false },
        es_respuesta: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('pqr_mensajes', ['pqr_id'], { name: 'pqr_mensajes_pqr' });
    }
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), 'pqr.gestionar', 'Ver y responder todas las PQR', NOW(), NOW() FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'pqr.gestionar')`,
    );
  },
  async down() {},
};

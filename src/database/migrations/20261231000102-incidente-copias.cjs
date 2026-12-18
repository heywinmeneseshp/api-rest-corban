'use strict';

// Usuarios en copia de un incidente (lo ven y reciben el aviso) y permiso para ver todos sin gestionarlos.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('incidente_copias')) {
      await queryInterface.createTable('incidente_copias', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        incidente_id: { type: Sequelize.INTEGER, allowNull: false },
        user_id: { type: Sequelize.INTEGER, allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('incidente_copias', ['incidente_id', 'user_id'], { name: 'incidente_copias_unica', unique: true });
      await queryInterface.addIndex('incidente_copias', ['user_id'], { name: 'incidente_copias_user' });
    }
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), 'incidente.ver_todos', 'Ver todos los incidentes', NOW(), NOW() FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'incidente.ver_todos')`,
    );
  },
  async down() {},
};

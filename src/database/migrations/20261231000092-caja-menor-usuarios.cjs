'use strict';

// Caja menor: además del responsable (uno solo), otros usuarios pueden manejar la caja (registrar gastos, soportes y
// legalizaciones). Ven el módulo Caja menor igual que el responsable.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('caja_menor_usuarios')) {
      await queryInterface.createTable('caja_menor_usuarios', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        caja_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cajas_menores', key: 'id' }, onDelete: 'CASCADE' },
        user_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('caja_menor_usuarios', ['caja_id', 'user_id'], { unique: true });
      await queryInterface.addIndex('caja_menor_usuarios', ['user_id']);
    }
  },
  async down() {},
};

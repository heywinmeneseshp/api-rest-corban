'use strict';

// Caja menor: una factura puede traer varios conceptos. Cada gasto tiene sus conceptos con valor; el valor del gasto es
// la suma y `caja_menor_gastos.concepto` queda como resumen. Los gastos que ya existían pasan a tener un concepto.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('caja_menor_gasto_conceptos')) {
      await queryInterface.createTable('caja_menor_gasto_conceptos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        gasto_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'caja_menor_gastos', key: 'id' }, onDelete: 'CASCADE' },
        orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        concepto: { type: Sequelize.STRING(255), allowNull: false },
        valor: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('caja_menor_gasto_conceptos', ['gasto_id']);
    }
    await queryInterface.sequelize.query(
      `INSERT INTO caja_menor_gasto_conceptos (gasto_id, orden, concepto, valor, created_at, updated_at)
       SELECT g.id, 0, g.concepto, g.valor, NOW(), NOW() FROM caja_menor_gastos g
       WHERE NOT EXISTS (SELECT 1 FROM caja_menor_gasto_conceptos c WHERE c.gasto_id = g.id)`,
    );
  },
  async down() {},
};

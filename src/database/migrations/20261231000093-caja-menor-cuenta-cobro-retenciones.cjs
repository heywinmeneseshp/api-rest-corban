'use strict';

// Caja menor: el soporte puede ser factura o cuenta de cobro, y el gasto puede tener retenciones (retefuente, reteICA,
// reteIVA u otra). valor_bruto = suma de los conceptos; valor = lo que sale de la caja (bruto − retenciones).
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('caja_menor_gastos');
    if (!cols.tipo_documento) {
      await queryInterface.addColumn('caja_menor_gastos', 'tipo_documento', { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'FACTURA', after: 'nit' });
    }
    if (!cols.valor_bruto) {
      await queryInterface.addColumn('caja_menor_gastos', 'valor_bruto', { type: Sequelize.DECIMAL(14, 2), allowNull: true, after: 'numero_factura' });
      await queryInterface.sequelize.query('UPDATE caja_menor_gastos SET valor_bruto = valor WHERE valor_bruto IS NULL');
    }
    if (!cols.total_retenciones) {
      await queryInterface.addColumn('caja_menor_gastos', 'total_retenciones', { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0, after: 'valor_bruto' });
    }
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('caja_menor_gasto_retenciones')) {
      await queryInterface.createTable('caja_menor_gasto_retenciones', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        gasto_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'caja_menor_gastos', key: 'id' }, onDelete: 'CASCADE' },
        orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        tipo: { type: Sequelize.STRING(30), allowNull: false },
        descripcion: { type: Sequelize.STRING(100), allowNull: true },
        porcentaje: { type: Sequelize.DECIMAL(7, 4), allowNull: true },
        valor: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('caja_menor_gasto_retenciones', ['gasto_id']);
    }
  },
  async down() {},
};

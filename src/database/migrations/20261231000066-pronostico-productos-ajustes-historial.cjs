'use strict';

// Histórico de los ajustes a mano de Cajas por producto (Proyección semanal): cada cambio de una celda semana × producto.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = await queryInterface.showAllTables();
    if (
      !tablas
        .map((t) => (typeof t === 'string' ? t : t.tableName))
        .includes('pronostico_productos_ajustes_historial')
    ) {
      await queryInterface.createTable('pronostico_productos_ajustes_historial', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        semana_codigo: { type: Sequelize.STRING(12), allowNull: false },
        producto_uuid: { type: Sequelize.STRING(36), allowNull: false },
        cajas_antes: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
        cajas_nuevas: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
        origen: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'MANUAL' },
        usuario_id: { type: Sequelize.INTEGER, allowNull: true },
        usuario_nombre: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
      });
    }
    const indices = await queryInterface.showIndex('pronostico_productos_ajustes_historial');
    if (!indices.some((i) => i.name === 'idx_pron_ajustes_hist_celda')) {
      await queryInterface.addIndex(
        'pronostico_productos_ajustes_historial',
        ['semana_codigo', 'producto_uuid'],
        { name: 'idx_pron_ajustes_hist_celda' },
      );
    }
  },
  async down(queryInterface) {
    await queryInterface.dropTable('pronostico_productos_ajustes_historial');
  },
};

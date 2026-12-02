'use strict';

// Versiones de la Proyección semanal: un nombre (se escribe al guardar o enviar) y el resumen de Cajas por producto de ese momento
// ({ [semanaCodigo]: { total, porProducto: { [productoUuid]: cajas } } }) para comparar la tabla de productos contra la versión.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('pronostico_envios');
    if (!cols.nombre) await queryInterface.addColumn('pronostico_envios', 'nombre', { type: Sequelize.STRING(120), allowNull: true });
    if (!cols.productos) await queryInterface.addColumn('pronostico_envios', 'productos', { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('pronostico_envios', 'productos');
    await queryInterface.removeColumn('pronostico_envios', 'nombre');
  },
};

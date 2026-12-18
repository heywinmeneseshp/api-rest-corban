'use strict';

// El sitio del incidente pasa a ser texto libre (`lugar`). `finca_id` / `lugar_id` son ahora el destino: a qué finca o lugar
// se envía el caso para que lo gestione quien tiene el permiso y esa finca o lugar asignado. El lote ya no se usa.
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('incidentes');
    if (!columnas.lugar_id) {
      await queryInterface.addColumn('incidentes', 'lugar_id', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addIndex('incidentes', ['lugar_id'], { name: 'incidentes_lugar_id' });
    }
    if (columnas.lote_id) await queryInterface.removeColumn('incidentes', 'lote_id');
  },
  async down() {},
};

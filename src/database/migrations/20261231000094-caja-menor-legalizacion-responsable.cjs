'use strict';

// Caja menor: cada legalización guarda quién era el responsable de la caja al crearla, para que su PDF (nombre y firma)
// no cambie si después se cambia el responsable. Las existentes toman el responsable actual de su caja.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('caja_menor_legalizaciones');
    if (!cols.responsable_id) {
      await queryInterface.addColumn('caja_menor_legalizaciones', 'responsable_id', { type: Sequelize.INTEGER, allowNull: true, after: 'caja_id' });
      await queryInterface.sequelize.query(
        'UPDATE caja_menor_legalizaciones l JOIN cajas_menores c ON c.id = l.caja_id SET l.responsable_id = c.responsable_id WHERE l.responsable_id IS NULL',
      );
    }
  },
  async down() {},
};

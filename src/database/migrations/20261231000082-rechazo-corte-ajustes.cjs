'use strict';

// Ajustes manuales de rechazos (por ahora, la finca): cada sincronización borra y vuelve a crear los rechazos de la semana,
// así que el ajuste se guarda aparte por una «clave» del rechazo y se vuelve a aplicar al sincronizar.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('rechazo_corte_ajustes', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      clave: { type: Sequelize.STRING(500), allowNull: false, unique: true },
      semana_id: { type: Sequelize.INTEGER, allowNull: false },
      finca_id: { type: Sequelize.INTEGER, allowNull: false },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      updated_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addColumn('rechazos_corte', 'finca_original_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('rechazos_corte', 'finca_original_id');
    await queryInterface.dropTable('rechazo_corte_ajustes');
  },
};

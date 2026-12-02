'use strict';

// Envíos por correo de la Proyección semanal: quién, cuándo, a quién y las Cajas Proyectadas de cada finca y semana en ese
// momento. La tabla de la proyección compara lo que se ve contra el último envío (columnas Enviada y Dif.).
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tablas.includes('pronostico_envios')) return;
    await queryInterface.createTable('pronostico_envios', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      enviado_por: { type: Sequelize.INTEGER, allowNull: true },
      enviado_por_nombre: { type: Sequelize.STRING(255), allowNull: true },
      destinatarios: { type: Sequelize.JSON, allowNull: false },
      mensaje: { type: Sequelize.TEXT, allowNull: true },
      filtros: { type: Sequelize.JSON, allowNull: true },
      filas: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('pronostico_envios', ['created_at']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('pronostico_envios');
  },
};

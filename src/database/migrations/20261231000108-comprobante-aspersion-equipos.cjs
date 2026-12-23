'use strict';

// Aspersión con dron dividida entre varios equipos (cada uno: piloto, dron, hectáreas y asistentes) en un solo comprobante.
// Cada recorrido (KML) puede quedar ligado a su equipo.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('comprobante_aspersion_equipos', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      comprobante_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'comprobantes_aspersion', key: 'id' }, onDelete: 'CASCADE' },
      orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      piloto_colaborador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'colaboradores', key: 'id' } },
      piloto_visible_colaborador_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'colaboradores', key: 'id' } },
      aeronave: { type: Sequelize.STRING(150), allowNull: true },
      hectareas: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      asistentes_ids: { type: Sequelize.JSON, allowNull: true },
      // Clima y horario del vuelo de este equipo (las observaciones son del comprobante).
      temperatura_inicial: { type: Sequelize.DECIMAL(5, 1), allowNull: true },
      temperatura_final: { type: Sequelize.DECIMAL(5, 1), allowNull: true },
      velocidad_viento: { type: Sequelize.DECIMAL(6, 1), allowNull: true },
      humedad_relativa_final: { type: Sequelize.DECIMAL(5, 1), allowNull: true },
      hora_inicio: { type: Sequelize.STRING(5), allowNull: true },
      hora_final: { type: Sequelize.STRING(5), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('comprobante_aspersion_equipos', ['comprobante_id'], { name: 'comprobante_aspersion_equipos_comprobante' });
    await queryInterface.addColumn('comprobante_aspersion_kmls', 'equipo_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'comprobante_aspersion_equipos', key: 'id' },
      onDelete: 'SET NULL',
    });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('comprobante_aspersion_kmls', 'equipo_id');
    await queryInterface.dropTable('comprobante_aspersion_equipos');
  },
};

'use strict';

// Historial de cargues masivos de movimientos de racimos: cada movimiento recuerda de qué cargue vino, para poder revertirlo completo.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = await queryInterface.showAllTables();
    if (!tablas.includes('racimo_cargues')) await queryInterface.createTable('racimo_cargues', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      archivo: { type: Sequelize.STRING(255), allowNull: true },
      hash: { type: Sequelize.STRING(64), allowNull: true },
      total_filas: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      movimientos: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'ACTIVO' }, // ACTIVO | REVERTIDO
      revertido_at: { type: Sequelize.DATE, allowNull: true },
      revertido_por: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      created_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    const idx = await queryInterface.showIndex('racimo_cargues');
    if (!idx.some((i) => i.name === 'idx_racimo_cargues_hash')) await queryInterface.addIndex('racimo_cargues', ['hash'], { name: 'idx_racimo_cargues_hash' });
    // ALGORITHM=INSTANT: no reescribe la tabla (tiene filas antiguas con fecha 0000-00-00 que el modo estricto rechazaría al copiarla).
    // Sin llave foránea por lo mismo; el índice se crea en el sitio.
    const cols = await queryInterface.describeTable('racimo_movimientos');
    if (!cols.cargue_id) await queryInterface.sequelize.query('ALTER TABLE racimo_movimientos ADD COLUMN cargue_id INT NULL, ALGORITHM=INSTANT');
    const idxM = await queryInterface.showIndex('racimo_movimientos');
    if (!idxM.some((i) => i.name === 'idx_racimo_movimientos_cargue')) {
      await queryInterface.sequelize.query('ALTER TABLE racimo_movimientos ADD INDEX idx_racimo_movimientos_cargue (cargue_id), ALGORITHM=INPLACE, LOCK=NONE');
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE racimo_movimientos DROP INDEX idx_racimo_movimientos_cargue, DROP COLUMN cargue_id, ALGORITHM=INPLACE');
    await queryInterface.dropTable('racimo_cargues');
  },
};

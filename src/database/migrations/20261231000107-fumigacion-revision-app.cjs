'use strict';

// App móvil: revisión semanal del área de fumigación de las fincas asignadas. Cada semana se le pide al usuario (con el permiso
// area_lote.fumigacion_app) confirmar o corregir el área de fumigación de cada finca; aquí queda que ya la revisó esa semana.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('fumigacion_revisiones', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      usuario_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      finca_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'fincas', key: 'id' } },
      semana_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'semanas', key: 'id' } },
      lotes_cambiados: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('fumigacion_revisiones', ['usuario_id', 'finca_id', 'semana_id'], { unique: true, name: 'fumigacion_revisiones_usuario_finca_semana' });
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), 'area_lote.fumigacion_app', 'Revisar y actualizar el área de fumigación desde la app móvil (fincas asignadas)', NOW(), NOW() FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'area_lote.fumigacion_app')`,
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable('fumigacion_revisiones');
    await queryInterface.sequelize.query("DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE p.codigo = 'area_lote.fumigacion_app'").catch(() => {});
    await queryInterface.sequelize.query("DELETE FROM permisos WHERE codigo = 'area_lote.fumigacion_app'");
  },
};

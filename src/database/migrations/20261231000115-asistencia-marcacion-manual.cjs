'use strict';

// Marcaciones ingresadas a mano (quien olvidó marcar): quedan identificadas con `manual`, su motivo y quién las registró
// (created_by). Permiso nuevo «asistencia.marcacion_manual», dado a los roles que gestionan novedades o eliminan marcaciones.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('asistencia_marcaciones');
    if (!cols.manual) await queryInterface.addColumn('asistencia_marcaciones', 'manual', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    if (!cols.motivo) await queryInterface.addColumn('asistencia_marcaciones', 'motivo', { type: Sequelize.STRING(255), allowNull: true });
    const codigo = 'asistencia.marcacion_manual';
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), :codigo, 'Ingresar marcaciones manuales (entrada/salida de quien olvidó marcar)', NOW(), NOW() FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
      { replacements: { codigo } },
    );
    for (const origen of ['asistencia.novedades.gestionar', 'asistencia.eliminar']) {
      await queryInterface.sequelize.query(
        `INSERT INTO rol_permisos (role_id, permiso_id, created_at)
         SELECT DISTINCT rp.role_id, destino.id, NOW()
           FROM rol_permisos rp
           JOIN permisos o ON o.id = rp.permiso_id AND o.codigo = :origen
           JOIN permisos destino ON destino.codigo = :codigo
          WHERE NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.role_id = rp.role_id AND x.permiso_id = destino.id)`,
        { replacements: { codigo, origen } },
      );
    }
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query(`DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE p.codigo = 'asistencia.marcacion_manual'`);
    await queryInterface.sequelize.query(`DELETE FROM permisos WHERE codigo = 'asistencia.marcacion_manual'`);
    await queryInterface.removeColumn('asistencia_marcaciones', 'motivo');
    await queryInterface.removeColumn('asistencia_marcaciones', 'manual');
  },
};

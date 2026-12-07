'use strict';

// Conteo de inventario con aprobación: quien cuenta lo envía (POR_APROBAR) y solo quien tiene `inventario.conteos.aprobar`
// aplica los ajustes (o lo devuelve). El permiso se da a los roles que ya podían cerrar conteos.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tabla = 'conteos_inventario';
    const c = await queryInterface.describeTable(tabla);
    if (!c.enviado_at) await queryInterface.addColumn(tabla, 'enviado_at', { type: Sequelize.DATE, allowNull: true });
    if (!c.enviado_by) await queryInterface.addColumn(tabla, 'enviado_by', { type: Sequelize.INTEGER, allowNull: true });
    if (!c.rechazo) await queryInterface.addColumn(tabla, 'rechazo', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), 'inventario.conteos.aprobar', 'Aprobar conteos de inventario (aplicar los ajustes) o devolverlos', NOW(), NOW() FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'inventario.conteos.aprobar')`,
    );
    await queryInterface.sequelize.query(
      `INSERT INTO rol_permisos (role_id, permiso_id, created_at)
       SELECT DISTINCT rp.role_id, destino.id, NOW()
         FROM rol_permisos rp
         JOIN permisos o ON o.id = rp.permiso_id AND o.codigo = 'inventario.conteos.cerrar'
         JOIN permisos destino ON destino.codigo = 'inventario.conteos.aprobar'
        WHERE NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.role_id = rp.role_id AND x.permiso_id = destino.id)`,
    );
  },
  async down() {},
};

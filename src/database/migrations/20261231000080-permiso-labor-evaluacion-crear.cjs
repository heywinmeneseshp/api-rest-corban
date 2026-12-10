'use strict';

// Registrar evaluaciones de labores (app móvil). Antes el módulo se veía sin permiso; para no dejar sin acceso a quien ya lo usa,
// se da a los roles que hacen evaluaciones de campo o ven la evaluación de labores.
module.exports = {
  async up(queryInterface) {
    const codigo = 'labor_evaluacion.crear';
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), :codigo, 'Registrar evaluaciones de labores (app móvil)', NOW(), NOW() FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
      { replacements: { codigo } },
    );
    for (const origen of ['evaluacion.crear', 'labor_evaluacion.ver', 'menu.sanidad_vegetal.labores']) {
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
    await queryInterface.sequelize.query(`DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE p.codigo = 'labor_evaluacion.crear'`);
    await queryInterface.sequelize.query(`DELETE FROM permisos WHERE codigo = 'labor_evaluacion.crear'`);
  },
};

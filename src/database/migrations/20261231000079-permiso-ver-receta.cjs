'use strict';

// Ver la receta (insumos y cantidades) de una aspersión. Sin este permiso (p. ej. el piloto) solo se ve el nombre de la mezcla.
// Se da a los roles que programan, editan o revisan aspersiones y a los que ven las mezclas de Inventarios.
module.exports = {
  async up(queryInterface) {
    const codigo = 'sanidad_vegetal.aspersiones.ver_receta';
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), :codigo, 'Ver la receta (insumos y cantidades) de las aspersiones', NOW(), NOW() FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
      { replacements: { codigo } },
    );
    for (const origen of ['sanidad_vegetal.aspersiones.crear', 'sanidad_vegetal.aspersiones.editar', 'sanidad_vegetal.aspersiones.revisar', 'inventario.mezclas.ver']) {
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
    await queryInterface.sequelize.query(
      `DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE p.codigo = 'sanidad_vegetal.aspersiones.ver_receta'`,
    );
    await queryInterface.sequelize.query(`DELETE FROM permisos WHERE codigo = 'sanidad_vegetal.aspersiones.ver_receta'`);
  },
};

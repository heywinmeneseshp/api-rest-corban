'use strict';

// Aspersión con dron: la mezcla se PREPARA (sale de inventario) y se sella (serial, fecha, hora y foto del sello). Antes de ejecutar
// cada parte, alguien verifica el sello con una foto nueva (NORMAL / NOVEDAD). Una novedad bloquea la aspersión hasta que un
// supervisor la resuelve. El sello es del ciclo: la parte restante de una ejecución suspendida hereda el mismo.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = await queryInterface.showAllTables();
    const fotoCols = {
      id_drive: { type: Sequelize.STRING(100), allowNull: false },
      url_drive: { type: Sequelize.STRING(500), allowNull: true },
      nombre_drive: { type: Sequelize.STRING(255), allowNull: true },
    };
    if (!tablas.includes('aspersion_sellos')) {
      await queryInterface.createTable('aspersion_sellos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        aspersion_programacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'aspersion_programaciones', key: 'id' } },
        serial: { type: Sequelize.STRING(100), allowNull: false },
        fecha_sello: { type: Sequelize.DATEONLY, allowNull: false },
        hora_sello: { type: Sequelize.STRING(5), allowNull: false },
        ...fotoCols,
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
    }
    if (!tablas.includes('aspersion_sello_verificaciones')) {
      await queryInterface.createTable('aspersion_sello_verificaciones', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        aspersion_programacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'aspersion_programaciones', key: 'id' } },
        sello_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'aspersion_sellos', key: 'id' } },
        resultado: { type: Sequelize.ENUM('NORMAL', 'NOVEDAD'), allowNull: false },
        observacion: { type: Sequelize.TEXT, allowNull: true },
        ...fotoCols,
        resuelta_por_id: { type: Sequelize.INTEGER, allowNull: true },
        resuelta_en: { type: Sequelize.DATE, allowNull: true },
        resolucion: { type: Sequelize.TEXT, allowNull: true },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
    }
    const cols = await queryInterface.describeTable('aspersion_programaciones');
    if (!cols.sello_id) await queryInterface.addColumn('aspersion_programaciones', 'sello_id', { type: Sequelize.INTEGER, allowNull: true });
    if (!cols.preparado_por_id) await queryInterface.addColumn('aspersion_programaciones', 'preparado_por_id', { type: Sequelize.INTEGER, allowNull: true });
    if (!cols.preparado_en) await queryInterface.addColumn('aspersion_programaciones', 'preparado_en', { type: Sequelize.DATE, allowNull: true });
    if (!cols.bloqueada_sello) {
      await queryInterface.addColumn('aspersion_programaciones', 'bloqueada_sello', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    }
    // Permisos: preparar y verificar los reciben los roles que ya ejecutan aspersiones; resolver novedades, los que pueden revertir.
    const permisos = [
      ['sanidad_vegetal.aspersiones.preparar', 'Preparar y sellar la mezcla de aspersión con dron (descuenta del inventario)', 'sanidad_vegetal.aspersiones.ejecutar'],
      ['sanidad_vegetal.aspersiones.verificar_sello', 'Verificar el sello de la mezcla antes de asperjar con dron', 'sanidad_vegetal.aspersiones.ejecutar'],
      ['sanidad_vegetal.aspersiones.resolver_novedad', 'Resolver novedades del sello y ver las fotos de los sellos', 'sanidad_vegetal.aspersiones.revertir'],
    ];
    for (const [codigo, nombre, origen] of permisos) {
      await queryInterface.sequelize.query(
        `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
         SELECT UUID(), :codigo, :nombre, NOW(), NOW() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
        { replacements: { codigo, nombre } },
      );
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
    for (const c of ['sello_id', 'preparado_por_id', 'preparado_en', 'bloqueada_sello']) await queryInterface.removeColumn('aspersion_programaciones', c);
    await queryInterface.dropTable('aspersion_sello_verificaciones');
    await queryInterface.dropTable('aspersion_sellos');
  },
};

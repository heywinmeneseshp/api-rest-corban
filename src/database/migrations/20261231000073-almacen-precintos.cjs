'use strict';

// Protocolo de precinto de seguridad en almacenes (p. ej. un contenedor): al cerrar se pone un precinto (serial, fotos, firma);
// al abrir se revisa que sea el mismo. Solo para los almacenes con `usa_precinto`.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('almacenes');
    if (!cols.usa_precinto) await queryInterface.addColumn('almacenes', 'usa_precinto', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    const tablas = await queryInterface.showAllTables();
    if (!tablas.includes('almacen_precinto_eventos')) {
      await queryInterface.createTable('almacen_precinto_eventos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        almacen_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'almacenes', key: 'id' } },
        tipo: { type: Sequelize.ENUM('CIERRE', 'APERTURA'), allowNull: false },
        serial: { type: Sequelize.STRING(100), allowNull: false },
        serial_esperado: { type: Sequelize.STRING(100), allowNull: true },
        precinto_roto: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        resultado: { type: Sequelize.ENUM('NORMAL', 'NOVEDAD'), allowNull: true },
        observacion: { type: Sequelize.TEXT, allowNull: true },
        id_drive: { type: Sequelize.STRING(100), allowNull: false },
        fotos_extra: { type: Sequelize.JSON, allowNull: true },
        firma_drive_id: { type: Sequelize.STRING(100), allowNull: true },
        realizado_en: { type: Sequelize.DATE, allowNull: false },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
      await queryInterface.addIndex('almacen_precinto_eventos', ['almacen_id', 'realizado_en']);
    }
    const permisos = [
      ['inventario.almacenes.precinto_registrar', 'Registrar cierre y apertura con precinto de seguridad', 'inventario.almacenes.editar'],
      ['inventario.almacenes.precinto_ver', 'Ver la trazabilidad de los precintos de seguridad', 'inventario.almacenes.ver'],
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
    await queryInterface.dropTable('almacen_precinto_eventos');
    await queryInterface.removeColumn('almacenes', 'usa_precinto');
  },
};

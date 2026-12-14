'use strict';

// Caja nacional: maestro de cajas (nombre, peso bruto y neto) y registro de cajas nacionales por finca y fecha.
const PERMISOS = [
  ['caja_nacional.ver', 'Ver cajas nacionales (maestro)', 'producto.ver'],
  ['caja_nacional.crear', 'Crear cajas nacionales (maestro)', 'producto.crear'],
  ['caja_nacional.editar', 'Editar cajas nacionales (maestro)', 'producto.editar'],
  ['caja_nacional.eliminar', 'Eliminar cajas nacionales (maestro)', 'producto.eliminar'],
  ['menu.maestros.cajas_nacionales', 'Ver submenú Cajas nacionales', 'menu.maestros.productos'],
  ['registro_caja_nacional.ver', 'Ver registros de caja nacional', 'racimo_movimiento.crear'],
  ['registro_caja_nacional.crear', 'Registrar cajas nacionales', 'racimo_movimiento.crear'],
  ['registro_caja_nacional.eliminar', 'Eliminar registros de caja nacional', 'racimo_movimiento.crear'],
  ['menu.caja_nacional', 'Ver ítem de menú Caja nacional', 'menu.racimos'],
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    const audit = {
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      updated_by: { type: Sequelize.INTEGER, allowNull: true },
      deleted_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true },
    };
    if (!tablas.includes('cajas_nacionales')) {
      await queryInterface.createTable('cajas_nacionales', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        nombre: { type: Sequelize.STRING(120), allowNull: false },
        peso_bruto: { type: Sequelize.DECIMAL(8, 2), allowNull: false },
        peso_neto: { type: Sequelize.DECIMAL(8, 2), allowNull: false },
        estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        ...audit,
      });
    }
    if (!tablas.includes('registros_caja_nacional')) {
      await queryInterface.createTable('registros_caja_nacional', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        finca_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'fincas', key: 'id' } },
        semana_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'semanas', key: 'id' } },
        fecha: { type: Sequelize.DATEONLY, allowNull: false },
        caja_nacional_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cajas_nacionales', key: 'id' } },
        cantidad: { type: Sequelize.INTEGER, allowNull: false },
        // Pesos de la caja al momento del registro (si luego se cambia el maestro, el registro conserva los suyos).
        peso_bruto: { type: Sequelize.DECIMAL(8, 2), allowNull: false },
        peso_neto: { type: Sequelize.DECIMAL(8, 2), allowNull: false },
        observacion: { type: Sequelize.STRING(255), allowNull: true },
        ...audit,
      });
      await queryInterface.addIndex('registros_caja_nacional', ['finca_id', 'fecha'], { name: 'registros_caja_nacional_finca_fecha' });
    }
    for (const [codigo, nombre, origen] of PERMISOS) {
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
  async down() {},
};

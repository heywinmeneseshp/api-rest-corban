'use strict';

// Transportadoras (maestro sincronizado desde Logística), la transportadora de cada finca y los productos que cada finca
// puede o no hacer (correcciones a mano sobre lo aprendido de Programación de corte), para estimar contenedores por
// transportadora en la Proyección semanal.
const PERMISOS = [
  ['transportadora.ver', 'Ver transportadoras', 'producto.ver'],
  ['transportadora.sincronizar', 'Sincronizar transportadoras con Logística', 'producto.editar'],
  ['menu.maestros.transportadoras', 'Ver submenú Transportadoras', 'menu.maestros.productos'],
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    if (!tablas.includes('transportadoras')) {
      await queryInterface.createTable('transportadoras', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        id_logistica: { type: Sequelize.INTEGER, allowNull: false, unique: true },
        consecutivo: { type: Sequelize.STRING(30), allowNull: true },
        nombre: { type: Sequelize.STRING(200), allowNull: false },
        telefono: { type: Sequelize.STRING(60), allowNull: true },
        email: { type: Sequelize.STRING(150), allowNull: true },
        estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
    }
    const fincas = await queryInterface.describeTable('fincas');
    if (!fincas.transportadora_id) {
      await queryInterface.addColumn('fincas', 'transportadora_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'transportadoras', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      });
    }
    if (!tablas.includes('finca_productos')) {
      await queryInterface.createTable('finca_productos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        finca_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'fincas', key: 'id' }, onDelete: 'CASCADE' },
        producto_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'productos', key: 'id' }, onDelete: 'CASCADE' },
        permitido: { type: Sequelize.BOOLEAN, allowNull: false },
        updated_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('finca_productos', ['finca_id', 'producto_id'], { unique: true, name: 'finca_productos_unico' });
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

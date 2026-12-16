'use strict';

// Caja menor: cajas (fondo fijo asignado a un usuario responsable), sus gastos con soportes en Drive y las legalizaciones
// (grupos de gastos que se presentan para reembolso). El responsable ve el módulo por tener una caja asignada (no por rol).
const PERMISOS = [
  ['caja_menor.administrar', 'Administrar cajas menores (maestro, ver todas y reembolsar)'],
  ['menu.maestros.cajas_menores', 'Ver submenú Cajas menores (maestro)'],
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    const audit = () => ({
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      updated_by: { type: Sequelize.INTEGER, allowNull: true },
      deleted_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true },
    });
    if (!tablas.includes('cajas_menores')) {
      await queryInterface.createTable('cajas_menores', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        nombre: { type: Sequelize.STRING(120), allowNull: false },
        responsable_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
        finca_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'fincas', key: 'id' } },
        monto_fondo: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
        estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        ...audit(),
      });
    }
    if (!tablas.includes('caja_menor_legalizaciones')) {
      await queryInterface.createTable('caja_menor_legalizaciones', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        caja_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cajas_menores', key: 'id' } },
        numero: { type: Sequelize.INTEGER, allowNull: false },
        fecha: { type: Sequelize.DATEONLY, allowNull: false },
        total: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
        estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PENDIENTE' },
        observacion: { type: Sequelize.STRING(255), allowNull: true },
        reembolsado_por_id: { type: Sequelize.INTEGER, allowNull: true },
        reembolsado_en: { type: Sequelize.DATE, allowNull: true },
        ...audit(),
      });
      await queryInterface.addIndex('caja_menor_legalizaciones', ['caja_id', 'numero'], { name: 'caja_menor_legalizaciones_caja_numero' });
    }
    if (!tablas.includes('caja_menor_gastos')) {
      await queryInterface.createTable('caja_menor_gastos', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        caja_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cajas_menores', key: 'id' } },
        legalizacion_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'caja_menor_legalizaciones', key: 'id' } },
        fecha: { type: Sequelize.DATEONLY, allowNull: false },
        concepto: { type: Sequelize.STRING(255), allowNull: false },
        proveedor: { type: Sequelize.STRING(150), allowNull: true },
        nit: { type: Sequelize.STRING(30), allowNull: true },
        numero_factura: { type: Sequelize.STRING(50), allowNull: true },
        valor: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
        ...audit(),
      });
      await queryInterface.addIndex('caja_menor_gastos', ['caja_id', 'fecha'], { name: 'caja_menor_gastos_caja_fecha' });
    }
    if (!tablas.includes('caja_menor_soportes')) {
      await queryInterface.createTable('caja_menor_soportes', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        gasto_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'caja_menor_gastos', key: 'id' } },
        id_drive: { type: Sequelize.STRING(100), allowNull: false },
        url_drive: { type: Sequelize.STRING(500), allowNull: true },
        nombre_original: { type: Sequelize.STRING(255), allowNull: true },
        mime: { type: Sequelize.STRING(100), allowNull: true },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
    }
    for (const [codigo, nombre] of PERMISOS) {
      await queryInterface.sequelize.query(
        `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
         SELECT UUID(), :codigo, :nombre, NOW(), NOW() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
        { replacements: { codigo, nombre } },
      );
    }
  },
  async down() {},
};

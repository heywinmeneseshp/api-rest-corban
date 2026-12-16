'use strict';

// Caja menor: catálogo de conceptos (se llena solo al guardar gastos y se administra en Maestros → Cajas menores). Los
// proveedores de los gastos usan el catálogo general de proveedores. Se cargan con lo que ya hay en los gastos.
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    const comunes = {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
      estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    };
    if (!tablas.includes('caja_menor_conceptos')) {
      await queryInterface.createTable('caja_menor_conceptos', { ...comunes, nombre: { type: Sequelize.STRING(255), allowNull: false, unique: true } });
    }
    const q = (sql) => queryInterface.sequelize.query(sql);
    // NIT sin espacios, puntos ni guion, igual que como se guarda de aquí en adelante.
    await q(`UPDATE caja_menor_gastos SET nit = NULLIF(UPPER(REPLACE(REPLACE(REPLACE(nit, ' ', ''), '.', ''), '-', '')), '') WHERE nit IS NOT NULL`);
    await q(`INSERT INTO caja_menor_conceptos (uuid, nombre, estado, created_at, updated_at)
             SELECT UUID(), t.concepto, 1, NOW(), NOW() FROM (
               SELECT MIN(TRIM(c.concepto)) AS concepto FROM caja_menor_gasto_conceptos c JOIN caja_menor_gastos g ON g.id = c.gasto_id
               WHERE g.deleted_at IS NULL AND TRIM(c.concepto) <> '' GROUP BY TRIM(c.concepto)
             ) t WHERE NOT EXISTS (SELECT 1 FROM caja_menor_conceptos x WHERE x.nombre COLLATE utf8mb4_unicode_ci = t.concepto COLLATE utf8mb4_unicode_ci)`);
    // Proveedores de los gastos que no estén en el catálogo general de proveedores (Inventarios → Proveedores): por NIT y,
    // sin NIT, por nombre. El NIT va en `identificacion`.
    const NIT = "UPPER(REPLACE(REPLACE(REPLACE(COALESCE(p.identificacion, ''), ' ', ''), '.', ''), '-', ''))";
    await q(`INSERT INTO proveedores (uuid, nombre, identificacion, estado, created_at, updated_at)
             SELECT UUID(), t.nombre, t.nit, 1, NOW(), NOW() FROM (
               SELECT g.nit, SUBSTRING_INDEX(GROUP_CONCAT(TRIM(g.proveedor) ORDER BY g.id DESC SEPARATOR '\\n'), '\\n', 1) AS nombre
               FROM caja_menor_gastos g
               WHERE g.deleted_at IS NULL AND g.nit IS NOT NULL AND TRIM(COALESCE(g.proveedor, '')) <> ''
               GROUP BY g.nit
             ) t
             WHERE NOT EXISTS (SELECT 1 FROM proveedores p WHERE p.deleted_at IS NULL AND ${NIT} COLLATE utf8mb4_unicode_ci = t.nit COLLATE utf8mb4_unicode_ci)
               AND NOT EXISTS (SELECT 1 FROM proveedores p WHERE p.nombre COLLATE utf8mb4_unicode_ci = t.nombre COLLATE utf8mb4_unicode_ci)`);
    await q(`INSERT INTO proveedores (uuid, nombre, estado, created_at, updated_at)
             SELECT UUID(), t.nombre, 1, NOW(), NOW() FROM (
               SELECT MIN(TRIM(g.proveedor)) AS nombre FROM caja_menor_gastos g
               WHERE g.deleted_at IS NULL AND TRIM(COALESCE(g.proveedor, '')) <> '' GROUP BY TRIM(g.proveedor)
             ) t WHERE NOT EXISTS (SELECT 1 FROM proveedores p WHERE p.nombre COLLATE utf8mb4_unicode_ci = t.nombre COLLATE utf8mb4_unicode_ci)`);
  },
  async down() {},
};

'use strict';

// Caja menor en dos bolsillos: efectivo y cuenta bancaria.
// - Gastos: con qué se pagaron (medio_pago).
// - Reembolso de una legalización: a dónde llegó el dinero (reembolso_destino).
// - Movimientos internos: retiro (cuenta → efectivo) y consignación (efectivo → cuenta), con soporte opcional en Drive.
// - Punto de partida: desde `bolsillos_desde` se cuentan los movimientos; el saldo de cada caja a esa fecha queda en efectivo.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cajas = await queryInterface.describeTable('cajas_menores');
    if (!cajas.bolsillos_desde) {
      await queryInterface.addColumn('cajas_menores', 'bolsillos_desde', { type: Sequelize.DATE, allowNull: true });
      await queryInterface.addColumn('cajas_menores', 'saldo_inicial_efectivo', { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
      await queryInterface.addColumn('cajas_menores', 'saldo_inicial_banco', { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
      // Saldo de hoy = fondo − gastos sin reembolsar (sueltos o en legalización pendiente), todo en efectivo.
      await queryInterface.sequelize.query(`
        UPDATE cajas_menores c
           SET c.bolsillos_desde = NOW(),
               c.saldo_inicial_efectivo = c.monto_fondo - COALESCE((
                 SELECT SUM(g.valor) FROM caja_menor_gastos g
                   LEFT JOIN caja_menor_legalizaciones l ON l.id = g.legalizacion_id
                  WHERE g.caja_id = c.id AND g.deleted_at IS NULL AND (g.legalizacion_id IS NULL OR l.estado = 'PENDIENTE')
               ), 0)`);
    }
    const gastos = await queryInterface.describeTable('caja_menor_gastos');
    if (!gastos.medio_pago) await queryInterface.addColumn('caja_menor_gastos', 'medio_pago', { type: Sequelize.ENUM('EFECTIVO', 'BANCO'), allowNull: false, defaultValue: 'EFECTIVO' });
    const legs = await queryInterface.describeTable('caja_menor_legalizaciones');
    if (!legs.reembolso_destino) await queryInterface.addColumn('caja_menor_legalizaciones', 'reembolso_destino', { type: Sequelize.ENUM('EFECTIVO', 'BANCO'), allowNull: true });

    await queryInterface.createTable('caja_menor_movimientos', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.CHAR(36), allowNull: false, unique: true },
      caja_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cajas_menores', key: 'id' } },
      tipo: { type: Sequelize.ENUM('RETIRO', 'CONSIGNACION'), allowNull: false },
      valor: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      fecha: { type: Sequelize.DATEONLY, allowNull: false },
      observacion: { type: Sequelize.STRING(255), allowNull: true },
      soporte_id_drive: { type: Sequelize.STRING(100), allowNull: true },
      soporte_url: { type: Sequelize.STRING(500), allowNull: true },
      soporte_nombre: { type: Sequelize.STRING(255), allowNull: true },
      soporte_mime: { type: Sequelize.STRING(100), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      deleted_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true },
    });
    await queryInterface.addIndex('caja_menor_movimientos', ['caja_id', 'fecha']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('caja_menor_movimientos');
    await queryInterface.removeColumn('caja_menor_legalizaciones', 'reembolso_destino');
    await queryInterface.removeColumn('caja_menor_gastos', 'medio_pago');
    await queryInterface.removeColumn('cajas_menores', 'saldo_inicial_banco');
    await queryInterface.removeColumn('cajas_menores', 'saldo_inicial_efectivo');
    await queryInterface.removeColumn('cajas_menores', 'bolsillos_desde');
  },
};

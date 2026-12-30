'use strict';

// Cuándo se avisó (correo + notificación) la aprobación o el rechazo de una re-estimación. Las resueltas seguidas del mismo
// solicitante se avisan juntas; al quedar anotado en la base, un reinicio del servidor no pierde el aviso. Las ya resueltas
// se marcan como avisadas para no reenviarlas.
module.exports = {
  async up(queryInterface, Sequelize) {
    const cols = await queryInterface.describeTable('estimaciones_finca_cambios');
    if (!cols.aviso_enviado_at) {
      await queryInterface.addColumn('estimaciones_finca_cambios', 'aviso_enviado_at', { type: Sequelize.DATE, allowNull: true });
      await queryInterface.sequelize.query("UPDATE estimaciones_finca_cambios SET aviso_enviado_at = COALESCE(resuelto_at, NOW()) WHERE estado <> 'PENDIENTE'");
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('estimaciones_finca_cambios', 'aviso_enviado_at');
  },
};

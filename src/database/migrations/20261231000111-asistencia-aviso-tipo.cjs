'use strict';

// Avisos de asistencia por tipo: además de la jornada incompleta, la ausencia (día que debía trabajar sin marcaciones ni novedad).
// El correo puede faltar cuando el aviso solo se mandó como notificación en la app.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('asistencia_avisos_jornada', 'tipo', { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'INCOMPLETA', after: 'fecha' });
    await queryInterface.changeColumn('asistencia_avisos_jornada', 'email', { type: Sequelize.STRING(150), allowNull: true });
    await queryInterface.addIndex('asistencia_avisos_jornada', ['colaborador_id', 'fecha', 'tipo'], { unique: true, name: 'uq_aviso_jornada_colaborador_fecha_tipo' });
    await queryInterface.removeIndex('asistencia_avisos_jornada', 'uq_aviso_jornada_colaborador_fecha');
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('asistencia_avisos_jornada', { tipo: 'AUSENCIA' });
    await queryInterface.addIndex('asistencia_avisos_jornada', ['colaborador_id', 'fecha'], { unique: true, name: 'uq_aviso_jornada_colaborador_fecha' });
    await queryInterface.removeIndex('asistencia_avisos_jornada', 'uq_aviso_jornada_colaborador_fecha_tipo');
    await queryInterface.changeColumn('asistencia_avisos_jornada', 'email', { type: Sequelize.STRING(150), allowNull: false });
    await queryInterface.removeColumn('asistencia_avisos_jornada', 'tipo');
  },
};

'use strict';

// Preguntas calificables: en las de opciones se puede programar la respuesta correcta. Al marcar se califica cada respuesta y
// se guarda en el invitado cuántas acertó de las calificables.
module.exports = {
  async up(queryInterface, Sequelize) {
    const preg = await queryInterface.describeTable('capacitacion_preguntas');
    if (!preg.respuesta_correcta) await queryInterface.addColumn('capacitacion_preguntas', 'respuesta_correcta', { type: Sequelize.STRING(200), allowNull: true });
    const resp = await queryInterface.describeTable('capacitacion_respuestas');
    if (!resp.correcta) await queryInterface.addColumn('capacitacion_respuestas', 'correcta', { type: Sequelize.BOOLEAN, allowNull: true });
    const inv = await queryInterface.describeTable('capacitacion_invitados');
    if (!inv.aciertos) await queryInterface.addColumn('capacitacion_invitados', 'aciertos', { type: Sequelize.INTEGER, allowNull: true });
    if (!inv.calificables) await queryInterface.addColumn('capacitacion_invitados', 'calificables', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('capacitacion_invitados', 'calificables');
    await queryInterface.removeColumn('capacitacion_invitados', 'aciertos');
    await queryInterface.removeColumn('capacitacion_respuestas', 'correcta');
    await queryInterface.removeColumn('capacitacion_preguntas', 'respuesta_correcta');
  },
};

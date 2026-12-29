'use strict';

// Horario de trabajo (horas por día, lunes→domingo, JSON de 7 números) por finca, por lugar y, si hace falta, por colaborador.
// El colaborador usa el de su finca o lugar habitual salvo que tenga uno propio. Los días laborales propios que ya tenía un
// colaborador pasan a ser su horario propio, con 8 horas en cada día marcado (como se calculaba hasta ahora).
// ALGORITHM=INSTANT: no reescribe tablas grandes.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    for (const [tabla, col] of [['fincas', 'horario_asistencia'], ['asistencia_lugares', 'horario'], ['colaboradores', 'horario']]) {
      const cols = await queryInterface.describeTable(tabla);
      if (!cols[col]) await queryInterface.sequelize.query(`ALTER TABLE ${tabla} ADD COLUMN ${col} VARCHAR(80) NULL, ALGORITHM=INSTANT`);
    }
    const [filas] = await queryInterface.sequelize.query('SELECT id, dias_laborales FROM colaboradores WHERE dias_laborales IS NOT NULL AND horario IS NULL');
    for (const f of filas) {
      if (!/^[01]{7}$/.test(f.dias_laborales || '')) continue;
      const horas = JSON.stringify(f.dias_laborales.split('').map((d) => (d === '1' ? 8 : 0)));
      await queryInterface.sequelize.query('UPDATE colaboradores SET horario = :horas WHERE id = :id', { replacements: { horas, id: f.id } });
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE fincas DROP COLUMN horario_asistencia');
    await queryInterface.sequelize.query('ALTER TABLE asistencia_lugares DROP COLUMN horario');
    await queryInterface.sequelize.query('ALTER TABLE colaboradores DROP COLUMN horario');
  },
};

'use strict';

// Capacitaciones (Colaboradores): se programan en la web, se invita a usuarios y a colaboradores sin usuario; el creador
// habilita la marcación desde App Finca, donde los usuarios marcan respondiendo las preguntas (si las hay) y los demás se
// registran con reconocimiento facial. También agrega `colaboradores.sexo` (el formato de registro pide M/F) y el permiso
// `capacitacion.gestionar`.
const crypto = require('node:crypto');
const CODIGO = 'capacitacion.gestionar';

const auditoria = (Sequelize) => ({
  created_by: { type: Sequelize.INTEGER, allowNull: true },
  updated_by: { type: Sequelize.INTEGER, allowNull: true },
  created_at: { type: Sequelize.DATE, allowNull: false },
  updated_at: { type: Sequelize.DATE, allowNull: false },
});

module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));

    if (!tablas.includes('capacitaciones')) {
      await queryInterface.createTable('capacitaciones', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        tema: { type: Sequelize.STRING(200), allowNull: false },
        objetivos: { type: Sequelize.TEXT, allowNull: true },
        temas_tratados: { type: Sequelize.TEXT, allowNull: true },
        dirigida_a: { type: Sequelize.STRING(255), allowNull: true },
        fecha: { type: Sequelize.DATEONLY, allowNull: false },
        hora: { type: Sequelize.STRING(5), allowNull: true },
        duracion: { type: Sequelize.STRING(60), allowNull: true },
        competencias: { type: Sequelize.STRING(255), allowNull: true },
        frecuencia: { type: Sequelize.STRING(100), allowNull: true },
        material_didactico: { type: Sequelize.STRING(255), allowNull: true },
        entidad: { type: Sequelize.STRING(150), allowNull: true },
        capacitador_nombre: { type: Sequelize.STRING(150), allowNull: true },
        finca_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'fincas', key: 'id' } },
        lugar_id: { type: Sequelize.INTEGER, allowNull: true },
        estado: { type: Sequelize.ENUM('PROGRAMADA', 'ABIERTA', 'CERRADA'), allowNull: false, defaultValue: 'PROGRAMADA' },
        habilitada_en: { type: Sequelize.DATE, allowNull: true },
        cerrada_en: { type: Sequelize.DATE, allowNull: true },
        ...auditoria(Sequelize),
        deleted_by: { type: Sequelize.INTEGER, allowNull: true },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      });
      await queryInterface.addIndex('capacitaciones', ['fecha']);
      await queryInterface.addIndex('capacitaciones', ['estado']);
    }

    if (!tablas.includes('capacitacion_enlaces')) {
      await queryInterface.createTable('capacitacion_enlaces', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        capacitacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'capacitaciones', key: 'id' }, onDelete: 'CASCADE' },
        titulo: { type: Sequelize.STRING(200), allowNull: true },
        url: { type: Sequelize.STRING(1000), allowNull: false },
        orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        ...auditoria(Sequelize),
      });
    }

    if (!tablas.includes('capacitacion_preguntas')) {
      await queryInterface.createTable('capacitacion_preguntas', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        capacitacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'capacitaciones', key: 'id' }, onDelete: 'CASCADE' },
        texto: { type: Sequelize.STRING(500), allowNull: false },
        tipo: { type: Sequelize.ENUM('ABIERTA', 'OPCIONES'), allowNull: false, defaultValue: 'ABIERTA' },
        opciones: { type: Sequelize.JSON, allowNull: true },
        orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        ...auditoria(Sequelize),
      });
    }

    if (!tablas.includes('capacitacion_invitados')) {
      await queryInterface.createTable('capacitacion_invitados', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.UUID, allowNull: false, unique: true },
        capacitacion_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'capacitaciones', key: 'id' }, onDelete: 'CASCADE' },
        user_id: { type: Sequelize.INTEGER, allowNull: true },
        colaborador_id: { type: Sequelize.INTEGER, allowNull: true },
        asistio_en: { type: Sequelize.DATE, allowNull: true },
        metodo: { type: Sequelize.ENUM('APP', 'BIOMETRICO'), allowNull: true },
        registrado_por: { type: Sequelize.INTEGER, allowNull: true },
        distancia: { type: Sequelize.DECIMAL(8, 4), allowNull: true },
        ...auditoria(Sequelize),
      });
      await queryInterface.addIndex('capacitacion_invitados', ['capacitacion_id', 'user_id'], { unique: true, name: 'cap_inv_user_uq' });
      await queryInterface.addIndex('capacitacion_invitados', ['capacitacion_id', 'colaborador_id'], { unique: true, name: 'cap_inv_colab_uq' });
      await queryInterface.addIndex('capacitacion_invitados', ['user_id']);
    }

    if (!tablas.includes('capacitacion_respuestas')) {
      await queryInterface.createTable('capacitacion_respuestas', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        invitado_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'capacitacion_invitados', key: 'id' }, onDelete: 'CASCADE' },
        pregunta_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'capacitacion_preguntas', key: 'id' }, onDelete: 'CASCADE' },
        respuesta: { type: Sequelize.TEXT, allowNull: false },
        ...auditoria(Sequelize),
      });
      await queryInterface.addIndex('capacitacion_respuestas', ['invitado_id', 'pregunta_id'], { unique: true, name: 'cap_resp_uq' });
    }

    const colsColab = await queryInterface.describeTable('colaboradores');
    if (!colsColab.sexo) await queryInterface.addColumn('colaboradores', 'sexo', { type: Sequelize.ENUM('M', 'F'), allowNull: true });

    const [existe] = await queryInterface.sequelize.query('SELECT id FROM permisos WHERE codigo = :c', { replacements: { c: CODIGO } });
    if (!existe.length) {
      const now = new Date();
      await queryInterface.bulkInsert('permisos', [
        { uuid: crypto.randomUUID(), codigo: CODIGO, nombre: 'Programar capacitaciones, habilitar la marcación y tomar asistencia biométrica', created_at: now, updated_at: now },
      ]);
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE p.codigo = :c', { replacements: { c: CODIGO } });
    await queryInterface.bulkDelete('permisos', { codigo: CODIGO });
    await queryInterface.removeColumn('colaboradores', 'sexo');
    for (const t of ['capacitacion_respuestas', 'capacitacion_invitados', 'capacitacion_preguntas', 'capacitacion_enlaces', 'capacitaciones']) {
      await queryInterface.dropTable(t);
    }
  },
};

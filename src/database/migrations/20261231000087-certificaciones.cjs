'use strict';

// Certificaciones y auditorías: normas configurables (con su lista de chequeo), certificados por finca, auditorías
// (internas, externas o autoevaluaciones) con respuestas al checklist, hallazgos con acciones y archivos en Drive.
const PERMISOS = [
  ['certificacion.ver', 'Ver certificaciones y auditorías', 'finca.ver'],
  ['certificacion.crear', 'Crear certificados, auditorías y hallazgos', null],
  ['certificacion.editar', 'Editar certificados, auditorías, hallazgos y normas', null],
  ['certificacion.eliminar', 'Eliminar certificados, auditorías, hallazgos y normas', null],
  ['menu.certificaciones', 'Ver sección Certificaciones y auditorías', null],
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
    const base = () => ({ id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true }, uuid: { type: Sequelize.UUID, allowNull: false, unique: true } });
    const crear = async (nombre, cols) => {
      if (!tablas.includes(nombre)) await queryInterface.createTable(nombre, cols);
    };
    await crear('cert_normas', {
      ...base(),
      nombre: { type: Sequelize.STRING(120), allowNull: false },
      entidad: { type: Sequelize.STRING(150), allowNull: true },
      descripcion: { type: Sequelize.STRING(500), allowNull: true },
      dias_alerta: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 60 },
      estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      ...audit(),
    });
    await crear('cert_checklist_items', {
      ...base(),
      norma_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_normas', key: 'id' } },
      codigo: { type: Sequelize.STRING(30), allowNull: true },
      requisito: { type: Sequelize.STRING(500), allowNull: false },
      nivel: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'MENOR' },
      orden: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      estado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      ...audit(),
    });
    await crear('cert_certificados', {
      ...base(),
      norma_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_normas', key: 'id' } },
      finca_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'fincas', key: 'id' } },
      numero: { type: Sequelize.STRING(80), allowNull: true },
      ente_certificador: { type: Sequelize.STRING(150), allowNull: true },
      fecha_emision: { type: Sequelize.DATEONLY, allowNull: true },
      fecha_vencimiento: { type: Sequelize.DATEONLY, allowNull: false },
      alcance: { type: Sequelize.STRING(500), allowNull: true },
      observacion: { type: Sequelize.STRING(500), allowNull: true },
      ...audit(),
    });
    await crear('cert_auditorias', {
      ...base(),
      norma_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_normas', key: 'id' } },
      finca_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'fincas', key: 'id' } },
      tipo: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'INTERNA' },
      fecha_programada: { type: Sequelize.DATEONLY, allowNull: false },
      fecha_realizada: { type: Sequelize.DATEONLY, allowNull: true },
      auditor: { type: Sequelize.STRING(150), allowNull: true },
      estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PROGRAMADA' },
      resultado: { type: Sequelize.STRING(500), allowNull: true },
      puntaje: { type: Sequelize.DECIMAL(5, 2), allowNull: true },
      ...audit(),
    });
    await crear('cert_auditoria_respuestas', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      auditoria_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_auditorias', key: 'id' } },
      item_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_checklist_items', key: 'id' } },
      respuesta: { type: Sequelize.STRING(20), allowNull: false },
      observacion: { type: Sequelize.STRING(500), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      updated_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    if (!tablas.includes('cert_auditoria_respuestas')) {
      await queryInterface.addIndex('cert_auditoria_respuestas', ['auditoria_id', 'item_id'], { unique: true, name: 'cert_respuestas_auditoria_item' });
    }
    await crear('cert_hallazgos', {
      ...base(),
      auditoria_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'cert_auditorias', key: 'id' } },
      item_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'cert_checklist_items', key: 'id' } },
      tipo: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'MENOR' },
      descripcion: { type: Sequelize.STRING(1000), allowNull: false },
      accion: { type: Sequelize.STRING(1000), allowNull: true },
      responsable_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      fecha_limite: { type: Sequelize.DATEONLY, allowNull: true },
      estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'ABIERTO' },
      cierre_observacion: { type: Sequelize.STRING(1000), allowNull: true },
      cerrado_por_id: { type: Sequelize.INTEGER, allowNull: true },
      cerrado_en: { type: Sequelize.DATE, allowNull: true },
      ...audit(),
    });
    // Archivos en Drive de certificados (el PDF del certificado), auditorías (informe) y hallazgos (evidencias).
    await crear('cert_archivos', {
      ...base(),
      entidad: { type: Sequelize.STRING(20), allowNull: false },
      entidad_id: { type: Sequelize.INTEGER, allowNull: false },
      id_drive: { type: Sequelize.STRING(100), allowNull: false },
      url_drive: { type: Sequelize.STRING(500), allowNull: true },
      nombre_original: { type: Sequelize.STRING(255), allowNull: true },
      mime: { type: Sequelize.STRING(100), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    if (!tablas.includes('cert_archivos')) await queryInterface.addIndex('cert_archivos', ['entidad', 'entidad_id'], { name: 'cert_archivos_entidad' });

    for (const [codigo, nombre, origen] of PERMISOS) {
      await queryInterface.sequelize.query(
        `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
         SELECT UUID(), :codigo, :nombre, NOW(), NOW() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = :codigo)`,
        { replacements: { codigo, nombre } },
      );
    }
  },
  async down() {},
};

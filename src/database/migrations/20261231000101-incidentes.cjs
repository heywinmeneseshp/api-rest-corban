'use strict';

// Incidentes y accidentes: cualquier usuario reporta y ve los suyos; quien tiene `incidente.gestionar` ve todos, asigna
// la investigación, las acciones y los cierra. Los archivos van a Google Drive (incidente_adjuntos).
module.exports = {
  async up(queryInterface, Sequelize) {
    const tablas = (await queryInterface.showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName));
    const { INTEGER, UUID, STRING, TEXT, BOOLEAN, DATE, DATEONLY } = Sequelize;
    const base = () => ({ id: { type: INTEGER, autoIncrement: true, primaryKey: true }, uuid: { type: UUID, allowNull: false, unique: true } });
    const fechas = () => ({ created_at: { type: DATE, allowNull: false }, updated_at: { type: DATE, allowNull: false } });
    const texto = (largo) => ({ type: largo ? STRING(largo) : TEXT, allowNull: true });
    const entero = () => ({ type: INTEGER, allowNull: true });
    const no = () => ({ type: BOOLEAN, allowNull: false, defaultValue: false });
    if (!tablas.includes('incidentes')) {
      await queryInterface.createTable('incidentes', {
        ...base(),
        numero: { type: INTEGER, allowNull: false, unique: true },
        tipo: { type: STRING(20), allowNull: false },
        gravedad: { type: STRING(10), allowNull: false },
        fecha: { type: DATEONLY, allowNull: false },
        hora: texto(5),
        finca_id: entero(),
        lote_id: entero(),
        lugar: texto(200),
        titulo: { type: STRING(200), allowNull: false },
        descripcion: { type: TEXT, allowNull: false },
        personas: texto(),
        hay_lesionados: no(),
        lesionados: texto(),
        danos: texto(),
        atencion_inmediata: texto(),
        equipo_id: entero(),
        equipo_fuera_servicio: no(),
        orden_id: entero(),
        estado: { type: STRING(20), allowNull: false, defaultValue: 'REPORTADO' },
        responsable_id: entero(),
        causa_preliminar: texto(),
        causa_definitiva: texto(),
        conclusion: texto(),
        usuario_id: { type: INTEGER, allowNull: false },
        cerrado_en: { type: DATE, allowNull: true },
        cerrado_por_id: entero(),
        created_by: entero(),
        updated_by: entero(),
        deleted_by: entero(),
        ...fechas(),
        deleted_at: { type: DATE, allowNull: true },
      });
      for (const c of ['usuario_id', 'responsable_id', 'equipo_id', 'finca_id', 'estado']) {
        await queryInterface.addIndex('incidentes', [c], { name: `incidentes_${c}` });
      }
    }
    if (!tablas.includes('incidente_acciones')) {
      await queryInterface.createTable('incidente_acciones', {
        ...base(),
        incidente_id: { type: INTEGER, allowNull: false },
        descripcion: { type: STRING(1000), allowNull: false },
        responsable_id: entero(),
        // Responsable que no es usuario del sistema (p. ej. un taller).
        responsable_externo: texto(150),
        fecha_limite: { type: DATEONLY, allowNull: true },
        estado: { type: STRING(12), allowNull: false, defaultValue: 'PENDIENTE' },
        observacion: texto(1000),
        cumplida_en: { type: DATE, allowNull: true },
        cumplida_por_id: entero(),
        created_by: entero(),
        ...fechas(),
      });
      await queryInterface.addIndex('incidente_acciones', ['incidente_id'], { name: 'incidente_acciones_incidente' });
      await queryInterface.addIndex('incidente_acciones', ['responsable_id'], { name: 'incidente_acciones_responsable' });
    }
    if (!tablas.includes('incidente_adjuntos')) {
      await queryInterface.createTable('incidente_adjuntos', {
        ...base(),
        incidente_id: { type: INTEGER, allowNull: false },
        id_drive: { type: STRING(100), allowNull: false },
        url_drive: texto(500),
        nombre_original: texto(255),
        mime: texto(150),
        created_by: entero(),
        ...fechas(),
      });
      await queryInterface.addIndex('incidente_adjuntos', ['incidente_id'], { name: 'incidente_adjuntos_incidente' });
    }
    await queryInterface.sequelize.query(
      `INSERT INTO permisos (uuid, codigo, nombre, created_at, updated_at)
       SELECT UUID(), 'incidente.gestionar', 'Ver, investigar y cerrar todos los incidentes', NOW(), NOW() FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'incidente.gestionar')`,
    );
    // El Administrador ya puede todo, pero los avisos se envían a los roles que tienen el permiso asignado.
    await queryInterface.sequelize.query(
      `INSERT INTO rol_permisos (role_id, permiso_id, created_at)
       SELECT r.id, p.id, NOW() FROM roles r JOIN permisos p ON p.codigo = 'incidente.gestionar'
        WHERE r.nombre = 'Administrador'
          AND NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.role_id = r.id AND x.permiso_id = p.id)`,
    );
  },
  async down() {},
};

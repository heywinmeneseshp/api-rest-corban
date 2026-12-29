'use strict';

// Simplifica los permisos de asistencia:
// 1) «asistencia.registrar» queda solo para crear y enrolar colaboradores nuevos; marcar a otros es «asistencia.marcar_cuadrilla».
//    Quien tenía registrar (que también marcaba a otros) recibe además marcar_cuadrilla para no perder lo que hacía.
// 2) «asistencia.resumen_jornadas» se reemplaza por Configuración de avisos (Jornadas incompletas): los roles que lo tenían se
//    agregan a esa lista y el permiso se quita de los roles. Los informes semanal y mensual se fijan antes con su lista actual
//    para que no hereden los roles agregados.
const CLAVE = 'asistencia_alertas_destinatarios';

module.exports = {
  async up(queryInterface) {
    const q = (sql, replacements = {}) => queryInterface.sequelize.query(sql, { replacements });
    await q(
      `INSERT INTO rol_permisos (role_id, permiso_id, created_at)
       SELECT DISTINCT rp.role_id, destino.id, NOW()
         FROM rol_permisos rp
         JOIN permisos o ON o.id = rp.permiso_id AND o.codigo = 'asistencia.registrar'
         JOIN permisos destino ON destino.codigo = 'asistencia.marcar_cuadrilla'
        WHERE NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.role_id = rp.role_id AND x.permiso_id = destino.id)`,
    );

    const [roles] = await q(
      `SELECT DISTINCT r.uuid FROM roles r JOIN rol_permisos rp ON rp.role_id = r.id JOIN permisos p ON p.id = rp.permiso_id
        WHERE p.codigo = 'asistencia.resumen_jornadas'`,
    );
    if (roles.length) {
      const [filas] = await q('SELECT valor FROM configuraciones WHERE clave = :c', { c: CLAVE });
      let g = {};
      try {
        g = filas[0]?.valor ? JSON.parse(filas[0].valor) : {};
      } catch {
        g = {};
      }
      const j = g.jornadaIncompleta || {};
      const base = { rolesUuids: j.rolesUuids || [], usuariosUuids: j.usuariosUuids || [] };
      if (!g.informeSemanal) g.informeSemanal = { ...base };
      if (!g.informeMensual) g.informeMensual = { ...base };
      g.jornadaIncompleta = { ...j, rolesUuids: [...new Set([...(j.rolesUuids || []), ...roles.map((r) => r.uuid)])], usuariosUuids: j.usuariosUuids || [] };
      const valor = JSON.stringify(g);
      if (filas.length) await q('UPDATE configuraciones SET valor = :v, updated_at = NOW() WHERE clave = :c', { v: valor, c: CLAVE });
      else await q('INSERT INTO configuraciones (clave, valor, created_at, updated_at) VALUES (:c, :v, NOW(), NOW())', { v: valor, c: CLAVE });
    }

    await q(
      `DELETE rp FROM rol_permisos rp JOIN permisos p ON p.id = rp.permiso_id
        WHERE p.codigo = 'asistencia.resumen_jornadas'`,
    );
  },

  async down() {
    // Sin reversión automática: restaurar desde el respaldo previo si hiciera falta.
  },
};

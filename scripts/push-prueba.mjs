// Envía notificaciones de muestra a los celulares registrados de un usuario (por defecto «admin").
// Uso: node scripts/push-prueba.mjs [usuario]
import { QueryTypes } from 'sequelize';
import { sequelize } from '../src/database/connection.js';

const usuario = process.argv[2] || 'admin';
const tokens = await sequelize.query(
  `SELECT pt.token FROM push_tokens pt JOIN users u ON u.id = pt.user_id WHERE u.usuario = :usuario AND pt.activo = 1`,
  { replacements: { usuario }, type: QueryTypes.SELECT },
);
if (!tokens.length) {
  console.log(`«${usuario}» no tiene celulares registrados (inicia sesión en la app con ese usuario).`);
  process.exit(1);
}
const mensajes = [
  { title: 'Nuevo comprobante CMP-0099', body: 'Se ejecutó la aspersión ASP-0123 en BANAFE (43.5 ha). (prueba)', data: { tipo: 'COMPROBANTE_ASPERSION' } },
  { title: 'KML cargado en CMP-0099', body: 'Se montó el recorrido del comprobante CMP-0099 (BANAFE). (prueba)', data: { tipo: 'COMPROBANTE_ASPERSION_KML' } },
];
const res = await fetch('https://exp.host/--/api/v2/push/send', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: JSON.stringify(tokens.flatMap(({ token }) => mensajes.map((m) => ({ to: token, sound: 'default', channelId: 'default', priority: 'high', ...m })))),
});
console.log(JSON.stringify(await res.json(), null, 2));
process.exit(0);

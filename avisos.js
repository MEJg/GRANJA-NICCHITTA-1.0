// Envía a las 7:00 los avisos pendientes de Granja NICCHITTA. Lo ejecuta GitHub Actions.
const webpush = require('web-push');
const API_KEY = 'AIzaSyDFGD2u-XoHcvFilW1hDZx-jhVxXXYzpeU';
const DB = 'https://granja-nicchitta-default-rtdb.firebaseio.com';
const { AVISOS_CORREO: email, AVISOS_CLAVE: password, PRUEBA } = process.env;

const pedir = async (url, opt) => {
  const r = await fetch(url, opt), j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && (j.error.message || j.error)) || r.status);
  return j;
};
const fmt = f => f.split('-').reverse().join('/');

async function main() {
  if (!email || !password) throw new Error('Faltan los secretos AVISOS_CORREO y AVISOS_CLAVE en GitHub.');
  const s = await pedir(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    { method: 'POST', body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }) });
  const url = p => `${DB}/granja/${p}.json?auth=${s.idToken}`;
  let agenda, llaves, equipos;
  try {
    [agenda, llaves, equipos] = await Promise.all(['agenda', 'config/vapid', 'push'].map(p => pedir(url(p))));
  } catch (e) {
    throw new Error(e.message === 'Permission denied' ? 'La cuenta de avisos no está aprobada en la app.' : e.message);
  }
  if (!llaves || !equipos) return console.log('Ningún teléfono ha activado los avisos todavía.');

  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(new Date());
  const dias = f => Math.round((Date.parse(f) - Date.parse(hoy)) / 864e5);
  const lineas = (agenda || []).filter(t => t.desde <= hoy).map(t => {
    const d = dias(t.f);
    const cuando = d === 0 ? 'hoy' : d === 1 ? 'mañana' : d > 1 ? `faltan ${d} días (${fmt(t.f)})` : `atrasada desde ${fmt(t.f)}`;
    return `${t.quien}: ${t.txt} - ${cuando}`;
  });
  if (!lineas.length && !PRUEBA) return console.log('Hoy no hay tareas pendientes.');
  const cuerpo = lineas.length
    ? lineas.slice(0, 8).join('\n') + (lineas.length > 8 ? `\n… y ${lineas.length - 8} más en la app` : '')
    : 'Prueba: los avisos con la app cerrada funcionan.';

  webpush.setVapidDetails('https://mejg.github.io/GRANJA-NICCHITTA-1.0/', llaves.publica, llaves.privada);
  let bien = 0, mal = 0;
  for (const [id, e] of Object.entries(equipos)) {
    try {
      await webpush.sendNotification(e.sub, JSON.stringify({ titulo: '🐷 Avisos de la granja', cuerpo }), { TTL: 43200, urgency: 'high' });
      bien++;
    } catch (err) {
      mal++;
      if (err.statusCode === 404 || err.statusCode === 410) await pedir(url('push/' + id), { method: 'DELETE' });
    }
  }
  // El repositorio es público: en el registro solo se anotan cantidades
  console.log(`Avisos enviados: ${bien}. No entregados: ${mal}. Tareas: ${lineas.length}.`);
  if (!bien && mal) throw new Error('No se pudo enviar a ningún teléfono.');
}
main().catch(e => { console.error(e.message); process.exit(1); });

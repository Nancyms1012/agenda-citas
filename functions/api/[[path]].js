// API de Agenda de Citas (Cloudflare Worker + Workers KV), VARIAS CUENTAS.
// Binding KV: AGENDA_KV · Secreto: CLAVE_EDICION (clave de administradora)
// Opcionales: RESEND_API_KEY (correo para recuperar contraseña), CORREO_REMITENTE.
//
// Datos de cada cuenta bajo el prefijo  u:<uid>:  (agenda, foto:, ubic:, sol:, fsol:, caltoken)
// Índices globales: user:<uid>, email:<correo>, slug:<enlace>, ses:<token>, inv:<código>,
//   tok:<token de cita> -> uid, cal:<token calendario> -> uid, reset:<token> -> uid, intentos:<x>
// Las fotos vencen solas (expiración de KV) 30 días después de la fecha de la cita.
//
// Cuenta (sin sesión): POST /api/auth/registro | login | olvido | restablecer
// Cuenta (Authorization: Bearer <sesión>): POST /api/auth/salir, GET /api/cuenta,
//   PUT /api/cuenta/enlace, POST /api/cuenta/clave, POST /api/cuenta/vaciar {confirmar:'BORRAR'}, y todo lo de la agenda:
//   POST /api/cuenta/recordatorio-prueba (correo de prueba con las citas de hoy),
//   GET|PUT /api/data, GET|DELETE /api/fotos/:token[/:id], GET /api/solicitudes,
//   GET /api/solicitudes/:id/fotos, DELETE /api/solicitudes/:id, POST /api/solicitudes/:id/convertir,
//   DELETE /api/ubicacion/:token, GET /api/calendario, POST /api/calendario/regenerar
// Público: GET /api/cita/:token, POST /api/cita/:token/fotos|ubicacion, GET /api/cita/:token/ics,
//   GET /api/publico/:enlace, POST /api/solicitud/:enlace, GET /api/feed/:caltoken.ics
// Administradora (x-clave: CLAVE_EDICION): /api/admin/...

const MAX_FOTOS = 8;
const MAX_FOTO_CHARS = 900000; // ~650 KB en base64
const DIAS_FOTOS = 30;         // las fotos se borran 30 días después de la cita
const RE_TOKEN = /^[a-f0-9]{24}$/;
const RE_FOTO_ID = /^[0-9]{10,15}-[a-z0-9]{4,10}$/;
const RE_UID = /^[a-f0-9]{16}$/;
const RE_SES = /^[a-f0-9]{48}$/;
const RE_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const RE_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const RESERVADOS = new Set(['api', 'admin', 'icons', 'index', 's', 'c', 'app', 'agenda', 'login', 'cuenta', 'www', 'manifest', 'soporte', 'ayuda']);
const SESION_DIAS = 60;
const PBKDF2_ITER = 100000; // máximo que permite Workers

const J = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function igual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
function hexAleatorio(bytes) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function limpiarTexto(v, max) {
  return String(v == null ? '' : v).slice(0, max);
}
async function leerJSON(request) {
  try { return (await request.json()) || {}; } catch { return null; }
}

/* ---------- almacén con prefijo (datos de una cuenta) ---------- */
function almacen(env, prefijo) {
  const KV = env.AGENDA_KV;
  return {
    prefijo,
    get: (k) => KV.get(prefijo + k),
    put: (k, v, o) => KV.put(prefijo + k, v, o),
    delete: (k) => KV.delete(prefijo + k),
    async claves(pre, limite) {
      const out = [];
      let cursor;
      do {
        const r = await KV.list({ prefix: prefijo + pre, cursor, limit: limite ? Math.min(1000, limite - out.length) : 1000 });
        for (const x of r.keys) out.push(x.name.slice(prefijo.length));
        cursor = r.list_complete ? undefined : r.cursor;
      } while (cursor && (!limite || out.length < limite));
      return out;
    },
  };
}
/* Borra una lista de claves sin caerse: el KV real tarda hasta ~1 minuto en reflejar un borrado (la lista puede devolver
   claves ya borradas) y limita a 1 escritura por segundo por clave; un error en una clave no debe frenar las demás. */
async function borrarClaves(kv, lista) {
  let bien = 0;
  for (const k of lista) { try { await kv.delete(k); bien++; } catch (e) { /* ya borrada o hay que esperar: se reintenta en la próxima tanda */ } }
  return bien;
}
/* KV solo admite 1 escritura por segundo por clave (429 si se pasa). Para la agenda, que se guarda en cada cambio,
   se espera un poco y se reintenta en vez de fallar. */
async function escribirConReintento(kv, k, v, opciones) {
  for (let intento = 0; ; intento++) {
    try { return await kv.put(k, v, opciones); }
    catch (e) { if (intento >= 2) throw e; await new Promise((r) => setTimeout(r, 1100)); }
  }
}
async function claves(env, pre, limite) { return almacen(env, '').claves(pre, limite); }
async function leerDoc(kv) {
  const raw = await kv.get('agenda');
  return raw ? JSON.parse(raw) : null;
}

/* ---------- vencimiento de fotos ---------- */
const ahoraS = () => Math.floor(Date.now() / 1000);
function venceFoto(fecha) { // fin del día de la cita en CR + 30 días, en segundos
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return ahoraS() + DIAS_FOTOS * 86400;
  const [y, m, d] = fecha.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d + 1 + DIAS_FOTOS) / 1000) + 6 * 3600;
}
function opcVence(exp) { return exp > ahoraS() + 120 ? { expiration: exp } : null; } // null = ya venció

async function contarFotos(kv, token) { return (await kv.claves(`foto:${token}:`)).length; }
async function conteoTodas(kv) {
  const out = {};
  for (const k of await kv.claves('foto:')) { const t = k.split(':')[1]; out[t] = (out[t] || 0) + 1; }
  return out;
}
async function reExpirarFotos(kv, token, fecha) { // al cambiar la fecha de una cita
  const opc = opcVence(venceFoto(fecha));
  for (const k of await kv.claves(`foto:${token}:`)) {
    if (!opc) { await kv.delete(k); continue; }
    const v = await kv.get(k);
    if (v) await kv.put(k, v, opc);
  }
}
// Ubicación enviada por la clienta: enlace de Waze/Google Maps/Apple Maps o coordenadas.
const HOSTS_MAPA = /^(www\.)?(waze\.com|ul\.waze\.com|maps\.app\.goo\.gl|goo\.gl|maps\.google\.[a-z.]+|google\.[a-z.]+|maps\.apple\.com)$/i;
function validarUbicacion(body) {
  const out = { ts: Date.now() };
  const lat = Number(body.lat), lng = Number(body.lng);
  if (body.lat != null && body.lng != null) {
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    out.lat = Math.round(lat * 1e6) / 1e6; out.lng = Math.round(lng * 1e6) / 1e6;
  }
  if (body.link) {
    let u;
    try { u = new URL(String(body.link).trim()); } catch { return null; }
    if (u.protocol !== 'https:' || !HOSTS_MAPA.test(u.hostname)) return null;
    if (/^(www\.)?google\./i.test(u.hostname) && !u.pathname.startsWith('/maps')) return null;
    out.link = u.href.slice(0, 600);
  }
  if (out.lat == null && !out.link) return null;
  out.referencias = limpiarTexto(body.referencias, 300);
  return out;
}


async function todasUbicaciones(kv) {
  const out = {};
  for (const k of await kv.claves('ubic:')) {
    const raw = await kv.get(k);
    if (raw) out[k.slice(5)] = JSON.parse(raw);
  }
  return out;
}

async function tokenCalendario(env, kv, uid, nuevo) {
  let t = await kv.get('caltoken');
  if (t && !nuevo) return t;
  if (t) await env.AGENDA_KV.delete('cal:' + t);
  t = hexAleatorio(16);
  await kv.put('caltoken', t);
  await env.AGENDA_KV.put('cal:' + t, uid);
  return t;
}

// ---------- Página pública: banner y solicitudes ----------
const MAX_OPCIONES = 3;
const DIAS_MAX = 120;            // hasta cuántos días adelante se puede pedir
const MAX_SOLICITUDES = 60;      // tope de solicitudes pendientes por cuenta (evita abuso)
const MAX_FOTOS_SOL = 5;         // fotos que se pueden mandar junto con la solicitud
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_SOL_ID = /^[0-9]{10,15}-[a-z0-9]{4,10}$/;

function hoyCR(sumarDias) { // fecha AAAA-MM-DD en Costa Rica (UTC-6)
  return new Date(Date.now() - 6 * 3600000 + (sumarDias || 0) * 86400000).toISOString().slice(0, 10);
}
function perfilPublico(config) {
  const c = config || {};
  const p = c.perfil || {};
  const hex = (v, def) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : def);
  const color = hex(p.color, '#f2f2f2');
  const foto = typeof p.foto === 'string' && p.foto.startsWith('data:image/jpeg;base64,') && p.foto.length < 300000 ? p.foto : '';
  const ig = String(p.instagram || '').replace(/^@/, '').trim();
  return {
    negocio: limpiarTexto(c.negocio, 80) || 'Agenda de Citas',
    titulo: limpiarTexto(p.titulo, 80),
    subtitulo: limpiarTexto(p.subtitulo, 160),
    telefono: limpiarTexto(p.telefono, 20),
    instagram: /^[A-Za-z0-9._]{1,30}$/.test(ig) ? ig : '',
    zona: limpiarTexto(p.zona, 120),
    color, foto,
    colorTexto: hex(p.colorTexto, '#222222'),   // letras del banner
    fondo: hex(p.fondo, '#f7f7f7'),             // fondo de la página
    tarjeta: hex(p.tarjeta, '#ffffff'),         // fondo de los recuadros
    letras: hex(p.letras, '#222222'),           // letras de la página
    acento: hex(p.acento, '#333333'),           // botones (por defecto gris oscuro; ya no depende del banner)
  };
}
async function listarSolicitudes(kv) {
  const out = [];
  for (const k of await kv.claves('sol:')) {
    const raw = await kv.get(k);
    if (raw) out.push(JSON.parse(raw));
  }
  const fotos = {};
  for (const k of await kv.claves('fsol:')) { const id = k.split(':')[1]; fotos[id] = (fotos[id] || 0) + 1; }
  out.forEach((x) => { x.fotos = fotos[x.id] || 0; });
  return out.sort((x, y) => x.ts - y.ts);
}
function fotoValida(f) {
  return typeof f === 'string' && f.startsWith('data:image/jpeg;base64,') && f.length <= MAX_FOTO_CHARS;
}

/* ---------- cuentas ---------- */
async function hashClave(clave, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, llave, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function claveValida(c) { return typeof c === 'string' && c.length >= 8 && c.length <= 200; }
function normEmail(e) { return String(e || '').trim().toLowerCase().slice(0, 254); }
function normSlug(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}
async function leerUsuario(env, uid) {
  if (!RE_UID.test(uid || '')) return null;
  const raw = await env.AGENDA_KV.get('user:' + uid);
  return raw ? JSON.parse(raw) : null;
}
/* ¿Está ocupado este correo o enlace? Se comprueba que la cuenta a la que apunta el índice TODAVÍA exista, esté activa o
   suspendida (no en borrado) y siga usando ese valor. Si no, el índice quedó huérfano (por un borrado a medias) y se
   considera libre: se sobrescribe al registrar. `exceptoUid` es la propia cuenta (para cambiar su correo/enlace). */
async function indiceOcupado(env, tipo, valor, exceptoUid) {
  const uid = await env.AGENDA_KV.get(tipo + ':' + valor);
  if (!uid || uid === exceptoUid) return false;
  const u = await leerUsuario(env, uid);
  return !!u && u.estado !== 'borrando' && u[tipo === 'email' ? 'email' : 'slug'] === valor;
}
async function guardarUsuario(env, u) { await env.AGENDA_KV.put('user:' + u.uid, JSON.stringify(u)); }
function publicoUsuario(u) { return { uid: u.uid, email: u.email, enlace: u.slug, negocio: u.negocio, estado: u.estado, creado: u.creado }; }
async function nuevaSesion(env, uid) {
  const t = hexAleatorio(24);
  await env.AGENDA_KV.put('ses:' + t, JSON.stringify({ uid, creado: Date.now() }), { expirationTtl: SESION_DIAS * 86400 });
  return t;
}
async function usuarioDeSesion(env, request) {
  const m = /^Bearer ([a-f0-9]{48})$/.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const raw = await env.AGENDA_KV.get('ses:' + m[1]);
  if (!raw) return null;
  const u = await leerUsuario(env, JSON.parse(raw).uid);
  if (!u || u.estado !== 'activo') return null;
  u._ses = m[1];
  return u;
}
// Límite de intentos fallidos (contraseña y clave de administradora)
async function bloqueado(env, quien) { return (+(await env.AGENDA_KV.get('intentos:' + quien)) || 0) >= 10; }
async function fallo(env, quien) {
  const n = (+(await env.AGENDA_KV.get('intentos:' + quien)) || 0) + 1;
  try { await env.AGENDA_KV.put('intentos:' + quien, String(n), { expirationTtl: 900 }); } catch (e) { /* 429: varios intentos en el mismo segundo; con uno que cuente basta */ }
}
async function enviarCorreo(env, para, asunto, html) {
  if (!env.RESEND_API_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.CORREO_REMITENTE || 'Agenda de Citas <noreply@raceclubhub.com>', to: [para], subject: asunto, html }),
  });
  return r.ok;
}
async function crearReset(env, uid) {
  const t = hexAleatorio(24);
  await env.AGENDA_KV.put('reset:' + t, uid, { expirationTtl: 3600 });
  return t;
}

/* Cuenta dueña de una cita (por el token del enlace). Mientras no se migre, los datos viejos
   (sin prefijo) siguen respondiendo para que los enlaces ya enviados no se rompan. */
async function cuentaDeToken(env, token) {
  const uid = await env.AGENDA_KV.get('tok:' + token);
  if (uid) {
    const u = await leerUsuario(env, uid);
    return u && u.estado === 'activo' ? { kv: almacen(env, `u:${uid}:`), u } : null;
  }
  if (!(await env.AGENDA_KV.get('migrado')) && (await env.AGENDA_KV.get('agenda'))) return { kv: almacen(env, ''), u: null };
  return null;
}
async function cuentaDeSlug(env, slug) {
  if (!RE_SLUG.test(slug || '')) return null;
  const uid = await env.AGENDA_KV.get('slug:' + slug);
  const u = uid && (await leerUsuario(env, uid));
  return u && u.estado === 'activo' ? { kv: almacen(env, `u:${uid}:`), u } : null;
}
// ---------- Calendario (.ics) ----------
// Horas en zona de Costa Rica (UTC-6, sin horario de verano).
const TZID = 'America/Costa_Rica';
const VTIMEZONE = ['BEGIN:VTIMEZONE', 'TZID:America/Costa_Rica', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
  'TZOFFSETFROM:-0600', 'TZOFFSETTO:-0600', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'];
const RE_CALTOKEN = /^[a-f0-9]{32}$/;

function icsTexto(v) {
  return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
}
function icsPlegar(linea) { // máximo 75 octetos por línea (RFC 5545)
  const enc = new TextEncoder();
  if (enc.encode(linea).length <= 75) return linea;
  const out = []; let actual = '', bytes = 0;
  for (const ch of linea) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(actual); actual = ''; bytes = 0; }
    actual += ch; bytes += b;
  }
  out.push(actual);
  return out.join('\r\n ');
}
function icsLocal(fecha, hora, sumarMin) {
  const [y, mo, d] = fecha.split('-').map(Number);
  const [h, mi] = hora.split(':').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi + (sumarMin || 0)));
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`;
}
function icsAhora() { return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function icsEvento(c, { resumen, descripcion, lugar, alarmaMin, url }) {
  const L = ['BEGIN:VEVENT', `UID:${c.token}@agenda-citas`, `DTSTAMP:${icsAhora()}`,
    `DTSTART;TZID=${TZID}:${icsLocal(c.fecha, c.hora)}`,
    `DTEND;TZID=${TZID}:${icsLocal(c.fecha, c.hora, +c.duracion || 60)}`,
    `SUMMARY:${icsTexto(resumen)}`];
  if (descripcion) L.push(`DESCRIPTION:${icsTexto(descripcion)}`);
  if (lugar) L.push(`LOCATION:${icsTexto(lugar)}`);
  if (url) L.push(`URL:${url}`);
  if (c.estado === 'cancelada') L.push('STATUS:CANCELLED');
  if (alarmaMin) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsTexto(resumen)}`, `TRIGGER:-PT${alarmaMin}M`, 'END:VALARM');
  L.push('END:VEVENT');
  return L;
}
function icsCalendario(nombre, eventos) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda de Citas//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsTexto(nombre)}`, `X-WR-TIMEZONE:${TZID}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H', ...VTIMEZONE];
  for (const e of eventos) L.push(...e);
  L.push('END:VCALENDAR');
  return L.map(icsPlegar).join('\r\n') + '\r\n';
}
function respIcs(texto, archivo) {
  return new Response(texto, { headers: {
    'content-type': 'text/calendar; charset=utf-8',
    'content-disposition': `inline; filename="${archivo}"`,
    'cache-control': 'no-store',
  } });
}
function hora12(h) { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a >= 12 ? 'p. m.' : 'a. m.'}`; }

/* ======================= Recordatorios por correo =======================
   Los dispara el cron de Cloudflare (cada 10 min, ver wrangler.toml y worker.js `scheduled`).
   - Diario: `minutosAntes` (60 por defecto) antes de la PRIMERA cita del día, con todas las citas de hoy.
   - Semanal: los lunes a `horaSemanal` (07:00), con las citas de lunes a domingo.
   Config por cuenta: config.recordatorios = { diario, minutosAntes, semanal, horaSemanal } (por defecto todo activo).
   Se evitan repetidos con marcas `rec:d:<fecha>` y `rec:w:<lunes>` (vencen solas). Hora de Costa Rica (UTC-6). */
const DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function ahoraCR(ms) {
  const d = new Date(ms - 6 * 3600000);
  return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() };
}
function sumarDiasISO(f, n) { const [y, m, d] = f.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function fechaLargaES(f) { const [y, m, d] = f.split('-').map(Number); return `${DIAS_ES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MESES_ES[m - 1]}`; }
function aMin(h) { const [a, b] = h.split(':').map(Number); return a * 60 + b; }
function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function configRecordatorios(cfg) {
  const r = (cfg && cfg.recordatorios) || {};
  const min = Math.round(+r.minutosAntes);
  return {
    diario: r.diario !== false,
    minutosAntes: min >= 15 && min <= 240 ? min : 60,
    semanal: r.semanal !== false,
    horaSemanal: RE_HORA.test(r.horaSemanal || '') ? r.horaSemanal : '07:00',
  };
}
function estiloCorreo(titulo, cuerpo, pie) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:560px;margin:0 auto;padding:16px">
<h2 style="margin:0 0 12px;font-size:18px">${esc(titulo)}</h2>${cuerpo}
<p style="margin:18px 0 0;font-size:12px;color:#777">${pie}</p></div>`;
}
function lineaCita(c, ubic) {
  const fin = (() => { const t = aMin(c.hora) + (+c.duracion || 0); return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; })();
  const mapa = ubic ? (ubic.lat != null ? `https://www.google.com/maps/search/?api=1&query=${ubic.lat},${ubic.lng}` : ubic.link) : '';
  const partes = [];
  if (c.telefono) partes.push('Tel. ' + esc(c.telefono));
  if (c.domicilio) partes.push('Domicilio: ' + esc(c.domicilio));
  else if (c.aDomicilio) partes.push('A domicilio');
  if (mapa && /^https:\/\//.test(mapa)) partes.push(`<a href="${esc(mapa)}">Abrir ubicación</a>`);
  if (c.notas) partes.push('Notas: ' + esc(c.notas));
  return `<div style="border-left:4px solid #333;padding:6px 10px;margin:0 0 8px;background:#f5f5f5">
<div><b>${hora12(c.hora)} – ${hora12(fin)}</b> · ${esc(c.nombre)}</div>
<div style="color:#555">${esc(c.servicio)}${c.precio ? ' · ₡' + Number(c.precio).toLocaleString('es-CR') : ''}</div>
${partes.length ? `<div style="font-size:13px;color:#555">${partes.join(' · ')}</div>` : ''}</div>`;
}
const PIE_RECORDATORIO = 'Recibís este correo porque tenés activados los recordatorios. Podés cambiarlo en Ajustes de la agenda.';
function citasDelDia(doc, fecha) {
  return ((doc && doc.citas) || []).filter((c) => c.fecha === fecha && c.estado !== 'cancelada' && RE_HORA.test(c.hora || '')).sort((a, b) => a.hora.localeCompare(b.hora));
}
async function correoDia(kv, u, doc, fecha, origen, opciones) {
  const citas = citasDelDia(doc, fecha);
  const negocio = (doc.config && doc.config.negocio) || u.negocio;
  const filas = [];
  for (const c of citas) filas.push(lineaCita(c, JSON.parse((await kv.get('ubic:' + c.token)) || 'null')));
  const enlace = origen ? `<p><a href="${esc(origen)}/">Abrir la agenda</a></p>` : '';
  if (!citas.length) return { n: 0, asunto: 'Prueba: hoy no tenés citas', html: estiloCorreo(negocio, `<p>Hoy (${fechaLargaES(fecha)}) no tenés citas agendadas.</p>${opciones && opciones.prueba ? '<p>Este es un correo de prueba: así llegan los recordatorios.</p>' : ''}${enlace}`, PIE_RECORDATORIO) };
  const primera = citas[0].hora;
  const asunto = `${opciones && opciones.prueba ? 'Prueba: ' : ''}Hoy: ${citas.length} ${citas.length === 1 ? 'cita' : 'citas'} · la primera a las ${hora12(primera)}`;
  const intro = opciones && opciones.prueba ? '<p>Este es un correo de prueba: así llegan los recordatorios.</p>' : `<p>Tu primera cita del día: <b>${hora12(primera)}</b></p>`;
  return { n: citas.length, asunto, html: estiloCorreo(`${negocio} · ${fechaLargaES(fecha)}`, intro + filas.join('') + enlace, PIE_RECORDATORIO) };
}
async function correoSemana(kv, u, doc, lunes, origen) {
  const negocio = (doc.config && doc.config.negocio) || u.negocio;
  let total = 0, cuerpo = '';
  for (let i = 0; i < 7; i++) {
    const f = sumarDiasISO(lunes, i);
    const citas = citasDelDia(doc, f);
    if (!citas.length) continue;
    total += citas.length;
    const filas = [];
    for (const c of citas) filas.push(lineaCita(c, JSON.parse((await kv.get('ubic:' + c.token)) || 'null')));
    cuerpo += `<h3 style="margin:16px 0 6px;font-size:15px;text-transform:capitalize">${esc(fechaLargaES(f))} · ${citas.length} ${citas.length === 1 ? 'cita' : 'citas'}</h3>${filas.join('')}`;
  }
  if (!total) return { n: 0 };
  const fin = sumarDiasISO(lunes, 6);
  const enlace = origen ? `<p><a href="${esc(origen)}/">Abrir la agenda</a></p>` : '';
  return { n: total, asunto: `Tu semana: ${total} ${total === 1 ? 'cita' : 'citas'} (${fechaLargaES(lunes)} a ${fechaLargaES(fin)})`, html: estiloCorreo(`${negocio} · tu semana`, cuerpo + enlace, PIE_RECORDATORIO) };
}

/* Revisa todas las cuentas y manda lo que toque en este momento. Devuelve un resumen (para pruebas). */
export async function recordatorios(env, ahoraMs) {
  const res = { enviados: 0, omitidos: 0, errores: 0 };
  if (!env.AGENDA_KV || !env.RESEND_API_KEY) { res.sinCorreo = true; return res; }
  const ahora = ahoraCR(ahoraMs == null ? Date.now() : ahoraMs);
  const origen = (await env.AGENDA_KV.get('origen')) || env.SITIO_URL || '';
  for (const k of await claves(env, 'user:')) {
    try {
      const u = await leerUsuario(env, k.slice(5));
      if (!u || u.estado !== 'activo' || !RE_EMAIL.test(u.email || '')) { res.omitidos++; continue; }
      const kv = almacen(env, `u:${u.uid}:`);
      const doc = await leerDoc(kv);
      if (!doc || !(doc.citas || []).length) { res.omitidos++; continue; }
      const r = configRecordatorios(doc.config);
      // --- resumen del día: X minutos antes de la primera cita
      if (r.diario) {
        const marca = 'rec:d:' + ahora.fecha;
        const citas = citasDelDia(doc, ahora.fecha);
        if (citas.length && !(await kv.get(marca))) {
          const inicio = aMin(citas[0].hora);
          if (ahora.min >= inicio - r.minutosAntes && ahora.min < inicio) {
            const c = await correoDia(kv, u, doc, ahora.fecha, origen);
            if (await enviarCorreo(env, u.email, c.asunto, c.html)) { await kv.put(marca, '1', { expirationTtl: 3 * 86400 }); res.enviados++; } else res.errores++;
          }
        }
      }
      // --- resumen de la semana: lunes a la hora configurada
      if (r.semanal && ahora.dow === 1 && ahora.min >= aMin(r.horaSemanal)) {
        const marca = 'rec:w:' + ahora.fecha;
        if (!(await kv.get(marca))) {
          const c = await correoSemana(kv, u, doc, ahora.fecha, origen);
          if (!c.n) await kv.put(marca, '0', { expirationTtl: 3 * 86400 }); // semana vacía: no se manda nada ni se vuelve a revisar
          else if (await enviarCorreo(env, u.email, c.asunto, c.html)) { await kv.put(marca, '1', { expirationTtl: 3 * 86400 }); res.enviados++; } else res.errores++;
        }
      }
    } catch (e) { res.errores++; }
  }
  return res;
}

export async function onRequest({ request, env, params }) {
  try {
    if (!env.AGENDA_KV) return J({ error: 'Falta el binding AGENDA_KV en Cloudflare.' }, 500);
    if (!env.CLAVE_EDICION) return J({ error: 'Falta el secreto CLAVE_EDICION en Cloudflare.' }, 500);

    const partes = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
    const [recurso, a, b] = partes;
    const m = request.method;
    const KV = env.AGENDA_KV;
    const origen = new URL(request.url).origin;

    // ======================= Cuentas: registro, entrada, contraseña =======================
    if (recurso === 'auth' && m === 'POST') {
      const body = (a === 'salir') ? {} : await leerJSON(request);
      if (!body) return J({ error: 'Datos inválidos.' }, 400);

      if (a === 'registro') {
        const codigo = String(body.codigo || '').trim().toUpperCase();
        const email = normEmail(body.email);
        const slug = normSlug(body.enlace);
        const negocio = limpiarTexto(body.negocio, 60).trim();
        if (!/^[A-Z0-9]{6,12}$/.test(codigo)) return J({ error: 'Código de invitación inválido.' }, 400);
        if (await bloqueado(env, 'inv')) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
        const inv = await KV.get('inv:' + codigo);
        if (!inv) { await fallo(env, 'inv'); return J({ error: 'Ese código de invitación no existe o ya se usó.' }, 400); }
        if (!RE_EMAIL.test(email)) return J({ error: 'Escribí un correo válido.' }, 400);
        if (!claveValida(body.clave)) return J({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
        if (negocio.length < 2) return J({ error: 'Escribí el nombre de tu negocio.' }, 400);
        if (!RE_SLUG.test(slug) || RESERVADOS.has(slug)) return J({ error: 'Elegí otro enlace: de 3 a 30 letras, números o guiones.' }, 400);
        if (await indiceOcupado(env, 'email', email)) return J({ error: 'Ya existe una cuenta con ese correo. Si la acabás de borrar, esperá un minuto y probá de nuevo.' }, 409);
        if (await indiceOcupado(env, 'slug', slug)) return J({ error: 'Ese enlace ya lo usa otra persona. Elegí otro. (Si era de una cuenta que acabás de borrar, esperá un minuto.)' }, 409);
        const uid = hexAleatorio(8), salt = hexAleatorio(16);
        const u = { uid, email, slug, negocio, salt, hash: await hashClave(body.clave, salt), estado: 'activo', creado: Date.now(), invitacion: JSON.parse(inv).nota || '' };
        await guardarUsuario(env, u);
        await KV.put('email:' + email, uid);
        await KV.put('slug:' + slug, uid);
        await KV.delete('inv:' + codigo); // un solo uso
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }

      if (a === 'login') {
        const email = normEmail(body.email);
        if (await bloqueado(env, 'e:' + email)) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
        const uid = await KV.get('email:' + email);
        const u0 = uid && (await leerUsuario(env, uid));
        const u = u0 && u0.email === email ? u0 : null; // un índice viejo no da acceso
        if (!u || typeof body.clave !== 'string' || !igual(await hashClave(body.clave, u.salt), u.hash)) {
          await fallo(env, 'e:' + email);
          return J({ error: 'Correo o contraseña incorrectos.' }, 401);
        }
        if (u.estado !== 'activo') return J({ error: 'Esta cuenta está suspendida. Escribile a la administradora.' }, 403);
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }

      if (a === 'olvido') {
        const email = normEmail(body.email);
        if (!env.RESEND_API_KEY) return J({ ok: true, sinCorreo: true });
        if (await bloqueado(env, 'o:' + email)) return J({ ok: true });
        await fallo(env, 'o:' + email); // máximo 10 correos cada 15 minutos
        const uid = await KV.get('email:' + email);
        const u = uid && (await leerUsuario(env, uid));
        if (u && u.estado === 'activo') {
          const t = await crearReset(env, uid);
          const enlace = `${origen}/?reset=${t}`;
          await enviarCorreo(env, email, 'Cambiar tu contraseña de la agenda',
            `<p>Hola,</p><p>Para elegir una contraseña nueva tocá este enlace (vence en 1 hora):</p><p><a href="${enlace}">${enlace}</a></p><p>Si no lo pediste, ignorá este correo.</p>`);
        }
        return J({ ok: true }); // misma respuesta exista o no la cuenta
      }

      if (a === 'restablecer') {
        if (!/^[a-f0-9]{48}$/.test(body.token || '')) return J({ error: 'Enlace inválido.' }, 400);
        if (!claveValida(body.clave)) return J({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
        const uid = await KV.get('reset:' + body.token);
        const u = uid && (await leerUsuario(env, uid));
        if (!u) return J({ error: 'El enlace venció o ya se usó. Pedí uno nuevo.' }, 400);
        u.salt = hexAleatorio(16); u.hash = await hashClave(body.clave, u.salt);
        await guardarUsuario(env, u);
        await KV.delete('reset:' + body.token);
        await KV.delete('intentos:e:' + u.email);
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }

      if (a === 'salir') {
        const mm = /^Bearer ([a-f0-9]{48})$/.exec(request.headers.get('authorization') || '');
        if (mm) await KV.delete('ses:' + mm[1]);
        return J({ ok: true });
      }
      return J({ error: 'No encontrado.' }, 404);
    }

    // ======================= Público: página de la cita =======================
    if (recurso === 'cita' && RE_TOKEN.test(a || '')) {
      const ctx = await cuentaDeToken(env, a);
      const doc = ctx && (await leerDoc(ctx.kv));
      const cita = doc && (doc.citas || []).find((c) => c.token === a);
      if (!cita) return J({ error: 'Cita no encontrada.' }, 404);
      const kv = ctx.kv;

      if (m === 'GET' && !b) {
        return J({
          negocio: limpiarTexto(doc.config && doc.config.negocio, 80),
          nombre: limpiarTexto(cita.nombre, 80).split(' ')[0],
          servicio: limpiarTexto(cita.servicio, 80),
          fecha: cita.fecha,
          hora: cita.hora,
          estado: cita.estado,
          aDomicilio: !!(cita.aDomicilio || cita.domicilio),
          duracion: +cita.duracion || 60,
          fotos: await contarFotos(kv, a),
          max: MAX_FOTOS,
          perfil: perfilPublico(doc.config),
          ubicacion: JSON.parse((await kv.get('ubic:' + a)) || 'null'),
        });
      }

      if (m === 'POST' && b === 'fotos') {
        if (cita.estado === 'cancelada') return J({ error: 'Esta cita fue cancelada.' }, 409);
        const opc = opcVence(venceFoto(cita.fecha));
        if (!opc) return J({ error: `Esta cita fue hace más de ${DIAS_FOTOS} días.` }, 409);
        const body = await leerJSON(request);
        const lista = body && Array.isArray(body.fotos) ? body.fotos : [];
        if (!lista.length) return J({ error: 'No se recibieron fotos.' }, 400);
        const actuales = await contarFotos(kv, a);
        if (actuales + lista.length > MAX_FOTOS)
          return J({ error: `Máximo ${MAX_FOTOS} fotos por cita (ya hay ${actuales}).` }, 409);
        if (!lista.every(fotoValida)) return J({ error: 'Una de las fotos no es válida o es muy pesada.' }, 400);
        const nota = limpiarTexto(body.nota, 500);
        const ts = Date.now();
        let i = 0;
        for (const f of lista) {
          const id = `${ts + i}-${Math.random().toString(36).slice(2, 8)}`;
          i++;
          await kv.put(`foto:${a}:${id}`, JSON.stringify({ data: f, nota, ts: ts + i }), opc);
        }
        return J({ ok: true, fotos: actuales + lista.length });
      }
      if (m === 'GET' && b === 'ics') {
        const negocio = limpiarTexto(doc.config && doc.config.negocio, 80) || 'Agenda de Citas';
        const ev = icsEvento(cita, {
          resumen: `${limpiarTexto(cita.servicio, 80)} · ${negocio}`,
          descripcion: `Tu cita de ${limpiarTexto(cita.servicio, 80)} a las ${hora12(cita.hora)}.\nDetalles y fotos: ${origen}/c.html?t=${a}`,
          url: `${origen}/c.html?t=${a}`,
          alarmaMin: 60,
        });
        return respIcs(icsCalendario(negocio, [ev]), 'cita.ics');
      }
      if (m === 'POST' && b === 'ubicacion') {
        if (cita.estado === 'cancelada') return J({ error: 'Esta cita fue cancelada.' }, 409);
        const body = await leerJSON(request);
        const u = body && validarUbicacion(body);
        if (!u) return J({ error: 'Pegá un enlace de Waze o Google Maps, o usá tu ubicación actual.' }, 400);
        await kv.put('ubic:' + a, JSON.stringify(u));
        return J({ ok: true, ubicacion: u });
      }
      return J({ error: 'No encontrado.' }, 404);
    }

    // ======================= Público: página para pedir cita =======================
    if ((recurso === 'publico' && m === 'GET') || (recurso === 'solicitud' && m === 'POST')) {
      const ctx = await cuentaDeSlug(env, a);
      if (!ctx) return J({ error: 'Este enlace no existe. Revisá que esté bien escrito.' }, 404);
      const kv = ctx.kv;
      const doc = (await leerDoc(kv)) || { citas: [], config: {} };
      const cfg = doc.config || {};
      const desde = hoyCR(0), hasta = hoyCR(DIAS_MAX);

      if (recurso === 'publico') {
        return J({
          perfil: perfilPublico(Object.assign({ negocio: ctx.u.negocio }, cfg)),
          activas: cfg.solicitudesActivas !== false,
          servicios: (cfg.servicios || []).map((x) => ({ id: limpiarTexto(x.id, 40), nombre: limpiarTexto(x.nombre, 80), duracion: +x.duracion || 60 })),
          horario: cfg.horario || {},
          intervalo: +cfg.intervalo || 30,
          // Solo horas ocupadas, sin datos de las clientas.
          ocupados: (doc.citas || []).filter((c) => c.estado !== 'cancelada' && c.fecha >= desde && c.fecha <= hasta)
            .map((c) => ({ fecha: c.fecha, hora: c.hora, duracion: +c.duracion || 60 })),
          hoy: desde, hasta, maxOpciones: MAX_OPCIONES, maxFotos: MAX_FOTOS_SOL,
        });
      }

      if (cfg.solicitudesActivas === false) return J({ error: 'Por ahora no se reciben solicitudes en línea.' }, 403);
      const body = await leerJSON(request);
      if (!body) return J({ error: 'Datos inválidos.' }, 400);
      if (body.sitio) return J({ ok: true }); // campo trampa para robots
      const nombre = limpiarTexto(body.nombre, 80).trim();
      const telefono = limpiarTexto(body.telefono, 20).trim();
      if (nombre.length < 2) return J({ error: 'Escribí tu nombre.' }, 400);
      if (telefono.replace(/\D/g, '').length < 8) return J({ error: 'Escribí un número de WhatsApp válido.' }, 400);
      const srv = (cfg.servicios || []).find((x) => x.id === body.servicioId);
      const opciones = [];
      for (const o of Array.isArray(body.opciones) ? body.opciones.slice(0, MAX_OPCIONES) : []) {
        if (!o || !RE_FECHA.test(o.fecha || '') || !RE_HORA.test(o.hora || '')) return J({ error: 'Alguna fecha u hora no es válida.' }, 400);
        if (o.fecha < desde || o.fecha > hasta) return J({ error: 'Las fechas deben ser desde hoy y hasta ' + DIAS_MAX + ' días adelante.' }, 400);
        if (!opciones.some((x) => x.fecha === o.fecha && x.hora === o.hora)) opciones.push({ fecha: o.fecha, hora: o.hora });
      }
      if (!opciones.length) return J({ error: 'Elegí al menos una fecha y hora.' }, 400);
      const fotos = Array.isArray(body.fotos) ? body.fotos : [];
      if (fotos.length > MAX_FOTOS_SOL) return J({ error: `Máximo ${MAX_FOTOS_SOL} fotos.` }, 400);
      if (!fotos.every(fotoValida)) return J({ error: 'Una de las fotos no es válida o es muy pesada.' }, 400);
      let ubicacion = null;
      if (body.aDomicilio && body.ubicacion && (body.ubicacion.link || body.ubicacion.lat != null)) {
        ubicacion = validarUbicacion(body.ubicacion);
        if (!ubicacion) return J({ error: 'La ubicación no es válida. Pegá un enlace de Waze o Google Maps, o usá tu ubicación actual.' }, 400);
      }
      if ((await kv.claves('sol:')).length >= MAX_SOLICITUDES)
        return J({ error: 'En este momento hay muchas solicitudes pendientes. Escribí por WhatsApp, por favor.' }, 429);
      const ts = Date.now();
      const id = `${ts}-${Math.random().toString(36).slice(2, 8)}`;
      const sol = {
        id, ts, nombre, telefono,
        servicioId: srv ? srv.id : '',
        servicio: srv ? limpiarTexto(srv.nombre, 80) : 'Sin especificar',
        opciones,
        aDomicilio: !!body.aDomicilio,
        domicilio: body.aDomicilio ? limpiarTexto(body.domicilio, 300).trim() : '',
        notas: limpiarTexto(body.notas, 500).trim(),
        ubicacion,
      };
      // Las fotos de una solicitud sin agendar también se borran a los 30 días.
      const opc = { expiration: ahoraS() + DIAS_FOTOS * 86400 };
      let i = 0;
      for (const f of fotos) {
        await kv.put(`fsol:${id}:${ts + i}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({ data: f, nota: sol.notas, ts: ts + i }), opc);
        i++;
      }
      await kv.put('sol:' + id, JSON.stringify(sol));
      return J({ ok: true });
    }

    // ======================= Público: calendario de suscripción =======================
    if (recurso === 'feed' && m === 'GET') {
      const t = String(a || '').replace(/\.ics$/, '');
      if (!/^[a-f0-9]{32}$/.test(t)) return new Response('No encontrado', { status: 404 });
      let kv = null;
      const uid = await KV.get('cal:' + t);
      if (uid) { const u = await leerUsuario(env, uid); if (u && u.estado === 'activo') kv = almacen(env, `u:${uid}:`); }
      else if (!(await KV.get('migrado')) && igual(t, (await KV.get('caltoken')) || '')) kv = almacen(env, '');
      if (!kv) return new Response('No encontrado', { status: 404 });
      const doc = (await leerDoc(kv)) || { citas: [], config: {} };
      const ubic = await todasUbicaciones(kv);
      const desde = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
      const negocio = limpiarTexto(doc.config && doc.config.negocio, 80) || 'Agenda de Citas';
      const eventos = (doc.citas || []).filter((c) => c.estado !== 'cancelada' && c.fecha >= desde && /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) && /^\d{2}:\d{2}$/.test(c.hora)).map((c) => {
        const u = ubic[c.token];
        const mapa = u ? (u.lat != null ? `https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}` : u.link) : '';
        const desc = [
          c.telefono ? 'Teléfono: ' + c.telefono : '',
          c.precio ? 'Precio: ₡' + Number(c.precio).toLocaleString('es-CR') : '',
          c.domicilio ? 'Domicilio: ' + c.domicilio : (c.aDomicilio ? 'A domicilio' : ''),
          mapa ? 'Ubicación: ' + mapa : '',
          u && u.referencias ? 'Señas: ' + u.referencias : '',
          c.notas ? 'Notas: ' + c.notas : '',
          c.estado === 'realizada' ? 'Estado: realizada' : '',
        ].filter(Boolean).join('\n');
        return icsEvento(c, {
          resumen: `${limpiarTexto(c.nombre, 80)} · ${limpiarTexto(c.servicio, 80)}`,
          descripcion: desc, lugar: c.domicilio || '', alarmaMin: 30, url: origen + '/',
        });
      });
      return respIcs(icsCalendario(negocio, eventos), 'agenda.ics');
    }

    // ======================= Administradora =======================
    if (recurso === 'admin') return await rutaAdmin(request, env, partes.slice(1), origen);

    // ======================= Cuenta con sesión =======================
    const yo = await usuarioDeSesion(env, request);
    if (!yo) return J({ error: 'Tu sesión venció. Entrá de nuevo.' }, 401);
    const kv = almacen(env, `u:${yo.uid}:`);

    if (recurso === 'cuenta') {
      if (m === 'GET' && !a) return J(publicoUsuario(yo));
      if (m === 'POST' && a === 'correo') {
        const body = await leerJSON(request);
        if (!body || typeof body.clave !== 'string' || !igual(await hashClave(body.clave, yo.salt), yo.hash)) return J({ error: 'La contraseña no es correcta.' }, 400);
        const nuevo = normEmail(body.email);
        if (!RE_EMAIL.test(nuevo)) return J({ error: 'Escribí un correo válido.' }, 400);
        if (nuevo === yo.email) return J({ ok: true, email: nuevo });
        if (await indiceOcupado(env, 'email', nuevo, yo.uid)) return J({ error: 'Ese correo ya lo usa otra cuenta.' }, 409);
        await KV.put('email:' + nuevo, yo.uid);
        await KV.delete('email:' + yo.email);
        yo.email = nuevo; delete yo._ses; await guardarUsuario(env, yo);
        return J({ ok: true, email: nuevo });
      }
      if (m === 'PUT' && a === 'enlace') {
        const body = await leerJSON(request);
        const slug = normSlug(body && body.enlace);
        if (!RE_SLUG.test(slug) || RESERVADOS.has(slug)) return J({ error: 'Elegí otro enlace: de 3 a 30 letras, números o guiones.' }, 400);
        if (slug === yo.slug) return J({ ok: true, enlace: slug });
        if (await indiceOcupado(env, 'slug', slug, yo.uid)) return J({ error: 'Ese enlace ya lo usa otra persona.' }, 409);
        await KV.put('slug:' + slug, yo.uid);
        await KV.delete('slug:' + yo.slug);
        yo.slug = slug; delete yo._ses; await guardarUsuario(env, yo);
        return J({ ok: true, enlace: slug });
      }
      // Borra citas, fotos, solicitudes y ubicaciones; conserva servicios, banner, colores y horario. Por tandas.
      if (m === 'POST' && a === 'vaciar') {
        const body = await leerJSON(request);
        if (!body || body.confirmar !== 'BORRAR') return J({ error: 'Para borrar, escribí BORRAR.' }, 400);
        const doc = await leerDoc(kv);
        // Los enlaces (tok:) pendientes se llevan en memoria; solo se guarda 'limpiar' si sobran para la próxima tanda
        // (KV no deja escribir y borrar la misma clave dentro de un mismo segundo).
        let pend, habiaPendientes = false;
        if (doc && (doc.citas || []).length) {
          pend = doc.citas.map((c) => c.token);
          await escribirConReintento(kv, 'agenda', JSON.stringify({ rev: (doc.rev || 0) + 1, config: doc.config, citas: [] }));
        } else {
          const raw = await kv.get('limpiar');
          habiaPendientes = !!raw; pend = JSON.parse(raw || '[]');
        }
        const lote = pend.splice(0, 150);
        await borrarClaves({ delete: (k) => KV.delete(k) }, lote.map((t) => 'tok:' + t));
        if (pend.length) await kv.put('limpiar', JSON.stringify(pend)); else if (habiaPendientes) await kv.delete('limpiar');
        let borradas = lote.length;
        for (const pre of ['foto:', 'fsol:', 'ubic:', 'sol:']) {
          if (borradas >= 300) break;
          borradas += await borrarClaves(kv, await kv.claves(pre, 300 - borradas));
        }
        let pendiente = pend.length > 0;
        for (const pre of ['foto:', 'fsol:', 'ubic:', 'sol:']) if (!pendiente && (await kv.claves(pre, 1)).length) pendiente = true;
        return J({ ok: true, pendiente, borradas });
      }
      // Manda ahora un correo de prueba con las citas de hoy (para comprobar que los recordatorios llegan)
      if (m === 'POST' && a === 'recordatorio-prueba') {
        if (!env.RESEND_API_KEY) return J({ error: 'El envío de correos todavía no está activado. Pedile a la administradora que agregue RESEND_API_KEY en Cloudflare.' }, 409);
        if (await bloqueado(env, 'rp:' + yo.uid)) return J({ error: 'Ya mandaste varias pruebas. Esperá unos minutos.' }, 429);
        await fallo(env, 'rp:' + yo.uid);
        const doc = (await leerDoc(kv)) || { citas: [], config: {} };
        const c = await correoDia(kv, yo, doc, hoyCR(0), origen, { prueba: true });
        if (!(await enviarCorreo(env, yo.email, c.asunto, c.html))) return J({ error: 'No se pudo enviar el correo. Revisá la clave de Resend o el dominio verificado.' }, 502);
        return J({ ok: true, correo: yo.email, citas: c.n });
      }
      if (m === 'POST' && a === 'clave') {
        const body = await leerJSON(request);
        if (!body || typeof body.actual !== 'string' || !igual(await hashClave(body.actual, yo.salt), yo.hash)) return J({ error: 'La contraseña actual no es correcta.' }, 400);
        if (!claveValida(body.nueva)) return J({ error: 'La contraseña nueva debe tener al menos 8 caracteres.' }, 400);
        yo.salt = hexAleatorio(16); yo.hash = await hashClave(body.nueva, yo.salt);
        delete yo._ses; await guardarUsuario(env, yo);
        return J({ ok: true });
      }
    }

    if (recurso === 'data') {
      if (m === 'GET') {
        const doc = await leerDoc(kv);
        if ((await KV.get('origen')) !== origen) await KV.put('origen', origen); // para los enlaces de los correos programados
        const extra = { fotos: await conteoTodas(kv), ubicaciones: await todasUbicaciones(kv), solicitudes: await listarSolicitudes(kv), cuenta: publicoUsuario(yo), correoActivo: !!env.RESEND_API_KEY };
        if (!doc) return J(Object.assign({ vacio: true, rev: 0 }, extra));
        return J(Object.assign({ rev: doc.rev || 0, config: doc.config, citas: doc.citas || [] }, extra));
      }
      if (m === 'PUT') {
        const body = await leerJSON(request);
        if (!body || typeof body.config !== 'object' || !body.config || !Array.isArray(body.citas))
          return J({ error: 'Formato inválido.' }, 400);
        for (const c of body.citas) {
          if (!c || !RE_TOKEN.test(c.token || '')) return J({ error: 'Cita con token inválido.' }, 400);
        }
        const actual = await leerDoc(kv);
        const revActual = actual ? actual.rev || 0 : 0;
        if ((body.rev | 0) !== revActual)
          return J({ error: 'Los datos cambiaron en otro dispositivo. Recargá la página.', rev: revActual }, 409);
        const antes = new Map((actual ? actual.citas || [] : []).map((c) => [c.token, c]));
        const nuevos = body.citas.filter((c) => !antes.has(c.token));
        if (nuevos.length > 300) return J({ error: 'Son demasiadas citas nuevas de una vez. Importá el respaldo en partes.' }, 413);
        // Cada token de cita apunta a su dueña (para los enlaces públicos). Nadie puede usar el token de otra.
        for (const c of nuevos) {
          const dueña = await KV.get('tok:' + c.token);
          if (dueña && dueña !== yo.uid) return J({ error: 'Una cita tiene un identificador repetido. Recargá la página.' }, 400);
        }
        const nuevo = { rev: revActual + 1, config: body.config, citas: body.citas };
        const texto = JSON.stringify(nuevo);
        if (texto.length > 4000000) return J({ error: 'Demasiados datos.' }, 413);
        await escribirConReintento(kv, 'agenda', texto);
        for (const c of nuevos) await KV.put('tok:' + c.token, yo.uid);
        const tokensNuevos = new Set(body.citas.map((c) => c.token));
        for (const [t, c] of antes) if (!tokensNuevos.has(t)) await KV.delete('tok:' + t);
        // Si una cita cambió de fecha, sus fotos vencen según la fecha nueva.
        for (const c of body.citas) { const v = antes.get(c.token); if (v && v.fecha !== c.fecha) await reExpirarFotos(kv, c.token, c.fecha); }
        return J({ ok: true, rev: nuevo.rev });
      }
    }

    if (recurso === 'fotos' && RE_TOKEN.test(a || '')) {
      if (m === 'GET' && !b) {
        const fotos = [];
        for (const k of await kv.claves(`foto:${a}:`)) {
          const raw = await kv.get(k);
          if (raw) { const v = JSON.parse(raw); fotos.push({ id: k.split(':')[2], data: v.data, nota: v.nota || '', ts: v.ts }); }
        }
        return J({ fotos });
      }
      if (m === 'DELETE' && b) {
        if (!RE_FOTO_ID.test(b)) return J({ error: 'Id inválido.' }, 400);
        await kv.delete(`foto:${a}:${b}`);
        return J({ ok: true });
      }
      if (m === 'DELETE' && !b) {
        for (const k of await kv.claves(`foto:${a}:`)) await kv.delete(k);
        return J({ ok: true });
      }
    }

    if (recurso === 'solicitudes') {
      if (m === 'GET' && !a) return J({ solicitudes: await listarSolicitudes(kv) });
      if (m === 'GET' && RE_SOL_ID.test(a || '') && b === 'fotos') {
        const fotos = [];
        for (const k of await kv.claves(`fsol:${a}:`)) {
          const raw = await kv.get(k);
          if (raw) { const v = JSON.parse(raw); fotos.push({ id: k.split(':')[2], data: v.data, nota: v.nota || '', ts: v.ts }); }
        }
        return J({ fotos });
      }
      if (m === 'DELETE' && RE_SOL_ID.test(a || '') && !b) {
        for (const k of await kv.claves(`fsol:${a}:`)) await kv.delete(k);
        await kv.delete('sol:' + a);
        return J({ ok: true });
      }
      // Al agendar: las fotos y la ubicación pasan a la cita nueva
      if (m === 'POST' && RE_SOL_ID.test(a || '') && b === 'convertir') {
        const body = await leerJSON(request);
        const token = body && body.token;
        if (!RE_TOKEN.test(token || '')) return J({ error: 'Token inválido.' }, 400);
        const raw = await kv.get('sol:' + a);
        const sol = raw ? JSON.parse(raw) : null;
        const opc = opcVence(venceFoto(body.fecha));
        let movidas = 0;
        for (const k of await kv.claves(`fsol:${a}:`)) {
          const v = await kv.get(k);
          if (v && opc) { await kv.put(`foto:${token}:${k.split(':')[2]}`, v, opc); movidas++; }
          await kv.delete(k);
        }
        if (sol && sol.ubicacion) await kv.put('ubic:' + token, JSON.stringify(sol.ubicacion));
        await kv.delete('sol:' + a);
        return J({ ok: true, fotos: movidas, ubicacion: sol ? sol.ubicacion || null : null });
      }
    }

    if (recurso === 'calendario') {
      if (m === 'GET' && !a) return J({ token: await tokenCalendario(env, kv, yo.uid, false) });
      if (m === 'POST' && a === 'regenerar') return J({ token: await tokenCalendario(env, kv, yo.uid, true) });
    }

    if (recurso === 'ubicacion' && RE_TOKEN.test(a || '') && m === 'DELETE') {
      await kv.delete('ubic:' + a);
      return J({ ok: true });
    }

    return J({ error: 'No encontrado.' }, 404);
  } catch (e) {
    return J({ error: 'Error del servidor: ' + (e && e.message ? e.message : e) }, 500);
  }
}

/* ======================= Rutas de la administradora =======================
   GET    /api/admin/estado                     cuentas, invitaciones, datos viejos por migrar
   POST   /api/admin/invitaciones {nota}        crea un código de un solo uso
   DELETE /api/admin/invitaciones/:codigo
   POST   /api/admin/usuarios/:uid/estado {estado: activo|suspendido}
   POST   /api/admin/usuarios/:uid/reset        enlace para elegir contraseña nueva (1 hora)
   POST   /api/admin/usuarios/:uid/borrar {confirmar: correo}   por tandas: repetir mientras pendiente
   POST   /api/admin/borrar-antes {confirmar}    borra para siempre la agenda de antes y su respaldo, por tandas
   POST   /api/admin/migrar {uid}               pasa los datos de antes (una sola agenda) a una cuenta, por tandas */
const LETRAS_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I
function nuevoCodigo() {
  const a = new Uint8Array(8); crypto.getRandomValues(a);
  return [...a].map((x) => LETRAS_CODIGO[x % LETRAS_CODIGO.length]).join('');
}
async function rutaAdmin(request, env, partes, origen) {
  const KV = env.AGENDA_KV;
  const [r1, r2, r3] = partes;
  const m = request.method;
  if (await bloqueado(env, 'admin')) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
  if (!igual((request.headers.get('x-clave') || '').trim(), String(env.CLAVE_EDICION).trim())) {
    await fallo(env, 'admin');
    return J({ error: 'Clave incorrecta.' }, 401);
  }

  if (r1 === 'estado' && m === 'GET') {
    const usuarios = [];
    for (const k of await claves(env, 'user:')) {
      const u = await leerUsuario(env, k.slice(5));
      if (!u) continue;
      const kv = almacen(env, `u:${u.uid}:`);
      const doc = await leerDoc(kv);
      usuarios.push(Object.assign(publicoUsuario(u), {
        citas: doc ? (doc.citas || []).length : 0,
        solicitudes: (await kv.claves('sol:')).length,
        fotos: (await kv.claves('foto:')).length + (await kv.claves('fsol:')).length,
      }));
    }
    const invitaciones = [];
    for (const k of await claves(env, 'inv:')) {
      const raw = await KV.get(k);
      if (raw) invitaciones.push(Object.assign({ codigo: k.slice(4) }, JSON.parse(raw)));
    }
    // Las listas de KV tardan hasta ~1 minuto en mostrar claves NUEVAS: los códigos que la página acaba de crear
    // se piden aparte (?codigos=A,B) y se leen directo, que sí es inmediato.
    const pedidos = (new URL(request.url).searchParams.get('codigos') || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9]{6,12}$/.test(x)).slice(0, 20);
    for (const c of pedidos) {
      if (invitaciones.some((i) => i.codigo === c)) continue;
      const raw = await KV.get('inv:' + c);
      if (raw) invitaciones.push(Object.assign({ codigo: c }, JSON.parse(raw)));
    }
    const viejo = await leerDoc(almacen(env, ''));
    return J({
      usuarios: usuarios.sort((x, y) => x.creado - y.creado),
      invitaciones: invitaciones.sort((x, y) => x.creado - y.creado),
      legado: { hay: !!viejo, respaldo: !!(await KV.get('respaldo:agenda-antes-de-cuentas')), citas: viejo ? (viejo.citas || []).length : 0, negocio: viejo && viejo.config ? viejo.config.negocio || '' : '', migrado: await KV.get('migrado'), enCurso: JSON.parse((await KV.get('mig')) || 'null') },
      correo: !!env.RESEND_API_KEY,
    });
  }

  if (r1 === 'invitaciones') {
    if (m === 'POST' && !r2) {
      const body = (await leerJSON(request)) || {};
      const codigo = nuevoCodigo();
      await KV.put('inv:' + codigo, JSON.stringify({ nota: limpiarTexto(body.nota, 80).trim(), creado: Date.now() }));
      return J({ ok: true, codigo });
    }
    if (m === 'DELETE' && /^[A-Z0-9]{6,12}$/.test(r2 || '')) { await KV.delete('inv:' + r2); return J({ ok: true }); }
  }

  if (r1 === 'usuarios' && RE_UID.test(r2 || '') && m === 'POST') {
    const u = await leerUsuario(env, r2);
    if (!u) return J({ error: 'Esa cuenta no existe.' }, 404);
    if (r3 === 'estado') {
      const body = (await leerJSON(request)) || {};
      if (!['activo', 'suspendido'].includes(body.estado) || u.estado === 'borrando') return J({ error: 'Estado inválido.' }, 400);
      u.estado = body.estado; await guardarUsuario(env, u);
      return J({ ok: true });
    }
    if (r3 === 'correo') {
      const body = (await leerJSON(request)) || {};
      const nuevo = normEmail(body.email);
      if (!RE_EMAIL.test(nuevo)) return J({ error: 'Escribí un correo válido.' }, 400);
      if (nuevo === u.email) return J({ ok: true, email: nuevo });
      if (u.estado === 'borrando') return J({ error: 'Esa cuenta se está borrando.' }, 409);
      if (await indiceOcupado(env, 'email', nuevo, u.uid)) return J({ error: 'Ese correo ya lo usa otra cuenta.' }, 409);
      await KV.put('email:' + nuevo, u.uid);
      await KV.delete('email:' + u.email);
      await KV.delete('intentos:e:' + u.email);
      u.email = nuevo; await guardarUsuario(env, u);
      return J({ ok: true, email: nuevo });
    }
    if (r3 === 'reset') {
      const t = await crearReset(env, u.uid);
      return J({ ok: true, enlace: `${origen}/?reset=${t}` });
    }
    if (r3 === 'borrar') {
      const body = (await leerJSON(request)) || {};
      if (String(body.confirmar || '').trim() !== 'BORRAR' && normEmail(body.confirmar) !== u.email) return J({ error: 'Para borrar, escribí BORRAR.' }, 400);
      const kv = almacen(env, `u:${u.uid}:`);
      if (u.estado !== 'borrando') { // primera tanda: quitar índices para que nada nuevo llegue
        u.estado = 'borrando'; await guardarUsuario(env, u);
        await KV.delete('email:' + u.email); await KV.delete('slug:' + u.slug);
        const doc = await leerDoc(kv);
        for (const c of doc ? doc.citas || [] : []) await KV.delete('tok:' + c.token);
        const cal = await kv.get('caltoken'); if (cal) await KV.delete('cal:' + cal);
        return J({ ok: true, pendiente: true, borradas: 0 });
      }
      const lote = await kv.claves('', 300);
      const hechas = await borrarClaves(kv, lote);
      if (lote.length) return J({ ok: true, pendiente: true, borradas: hechas });
      for (const k of ['email:' + u.email, 'slug:' + u.slug]) { try { if ((await KV.get(k)) === u.uid) await KV.delete(k); } catch (e) { /* ya borrado */ } }
      await KV.delete('user:' + u.uid);
      return J({ ok: true, pendiente: false });
    }
  }

  // Borra para siempre la agenda de antes de las cuentas (y su respaldo). Por tandas. No toca las cuentas.
  if (r1 === 'borrar-antes' && m === 'POST') {
    const body = (await leerJSON(request)) || {};
    if (body.confirmar !== 'BORRAR') return J({ error: 'Para borrar, escribí BORRAR.' }, 400);
    if (await KV.get('mig')) return J({ error: 'Hay un traspaso a una cuenta empezado. Terminalo primero.' }, 409);
    const viejoKV = almacen(env, '');
    let borradas = 0;
    for (const pre of ['foto:', 'fsol:', 'ubic:', 'sol:']) {
      if (borradas >= 300) break;
      borradas += await borrarClaves(viejoKV, await viejoKV.claves(pre, 300 - borradas));
    }
    let pendiente = false;
    for (const pre of ['foto:', 'fsol:', 'ubic:', 'sol:']) if (!pendiente && (await viejoKV.claves(pre, 1)).length) pendiente = true;
    if (!pendiente) for (const k of ['agenda', 'caltoken', 'respaldo:agenda-antes-de-cuentas']) await KV.delete(k);
    return J({ ok: true, pendiente, borradas });
  }

  if (r1 === 'migrar' && m === 'POST') {
    const body = (await leerJSON(request)) || {};
    if (await KV.get('migrado')) return J({ error: 'Los datos de antes ya se pasaron a una cuenta.' }, 409);
    const viejoKV = almacen(env, '');
    let mig = JSON.parse((await KV.get('mig')) || 'null');
    if (!mig) { // primera tanda: la agenda, los enlaces de las citas y el calendario
      const u = await leerUsuario(env, body.uid);
      if (!u || u.estado !== 'activo') return J({ error: 'Elegí una cuenta activa.' }, 400);
      const viejo = await leerDoc(viejoKV);
      if (!viejo) return J({ error: 'No hay datos de antes para pasar.' }, 404);
      const kv = almacen(env, `u:${u.uid}:`);
      const suyo = await leerDoc(kv);
      if (suyo && (suyo.citas || []).length) return J({ error: 'Esa cuenta ya tiene citas. Elegí una cuenta nueva o vacía.' }, 409);
      if ((viejo.citas || []).length > 800) return J({ error: 'Hay demasiadas citas para pasar de una vez.' }, 413);
      await kv.put('agenda', JSON.stringify({ rev: (suyo ? suyo.rev || 0 : 0) + 1, config: viejo.config, citas: viejo.citas || [] }));
      for (const c of viejo.citas || []) await KV.put('tok:' + c.token, u.uid);
      const cal = await KV.get('caltoken');
      if (cal) { await kv.put('caltoken', cal); await KV.put('cal:' + cal, u.uid); }
      mig = { uid: u.uid, inicio: Date.now() };
      await KV.put('mig', JSON.stringify(mig));
      return J({ ok: true, pendiente: true, movidas: 0 });
    }
    // siguientes tandas: fotos, ubicaciones y solicitudes (se mueven, no se copian)
    const kv = almacen(env, `u:${mig.uid}:`);
    const doc = (await leerDoc(kv)) || { citas: [] };
    const fechas = new Map((doc.citas || []).map((c) => [c.token, c.fecha]));
    let movidas = 0;
    for (const pre of ['foto:', 'fsol:', 'ubic:', 'sol:']) {
      for (const k of await viejoKV.claves(pre, 80 - movidas)) {
        const v = await viejoKV.get(k);
        let opc;
        if (pre === 'foto:') { const f = fechas.get(k.split(':')[1]); opc = f ? opcVence(venceFoto(f)) : null; }
        else if (pre === 'fsol:') opc = { expiration: ahoraS() + DIAS_FOTOS * 86400 };
        else opc = undefined;
        if (v && opc !== null) await kv.put(k, v, opc || undefined); // fotos ya vencidas o sin cita no se pasan
        try { await viejoKV.delete(k); } catch (e) { /* ya borrada o hay que esperar */ }
        movidas++;
      }
      if (movidas >= 80) break;
    }
    if (movidas) return J({ ok: true, pendiente: true, movidas });
    // final: la agenda vieja queda guardada como respaldo
    const viejoRaw = await KV.get('agenda');
    if (viejoRaw) await KV.put('respaldo:agenda-antes-de-cuentas', viejoRaw);
    await KV.delete('agenda'); await KV.delete('caltoken'); await KV.delete('mig');
    await KV.put('migrado', mig.uid);
    return J({ ok: true, pendiente: false });
  }

  return J({ error: 'No encontrado.' }, 404);
}

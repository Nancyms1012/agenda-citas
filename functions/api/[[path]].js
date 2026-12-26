// API de Agenda de Citas (Cloudflare Pages Functions + Workers KV)
// Binding KV requerido: AGENDA_KV   |   Secreto requerido: CLAVE_EDICION
//
// Privado (header x-clave):
//   GET    /api/data                      -> { rev, config, citas, fotos:{token:n} }
//   PUT    /api/data                      -> guarda { rev, config, citas } (409 si rev viejo)
//   GET    /api/fotos/:token              -> fotos de una cita
//   DELETE /api/fotos/:token              -> borra todas las fotos de una cita
//   DELETE /api/fotos/:token/:id          -> borra una foto
// Público (el token del enlace es la llave):
//   GET    /api/cita/:token               -> datos mínimos de la cita
//   POST   /api/cita/:token/fotos         -> { fotos:[dataURL jpeg], nota }
//   POST   /api/cita/:token/ubicacion     -> { link } o { lat, lng }, + referencias
//   GET    /api/cita/:token/ics           -> evento .ics para la clienta
//   GET    /api/feed/:caltoken.ics        -> calendario de suscripción de la prestadora (token secreto)
//   GET    /api/publico                   -> banner, servicios, horario y horas ocupadas (sin datos de clientas)
//   POST   /api/solicitud                 -> { nombre, telefono, servicioId, opciones:[{fecha,hora}] (máx 3), aDomicilio, domicilio, notas }
//          (+ fotos:[dataURL jpeg] máx 5, ubicacion:{link}|{lat,lng}+referencias si es a domicilio)
// Privado extra: GET /api/solicitudes, GET /api/solicitudes/:id/fotos, DELETE /api/solicitudes/:id,
//   POST /api/solicitudes/:id/convertir {token} (mueve fotos y ubicación a la cita), DELETE /api/ubicacion/:token, GET /api/calendario, POST /api/calendario/regenerar

const MAX_FOTOS = 8;
const MAX_FOTO_CHARS = 900000; // ~650 KB en base64
const RE_TOKEN = /^[a-f0-9]{24}$/;
const RE_FOTO_ID = /^[0-9]{10,15}-[a-z0-9]{4,10}$/;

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

async function leerDoc(env) {
  const raw = await env.AGENDA_KV.get('agenda');
  return raw ? JSON.parse(raw) : null;
}

async function contarFotos(env, token) {
  let n = 0, cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix: `foto:${token}:`, cursor });
    n += r.keys.length;
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return n;
}

async function conteoTodas(env) {
  const out = {};
  let cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix: 'foto:', cursor });
    for (const k of r.keys) {
      const t = k.name.split(':')[1];
      out[t] = (out[t] || 0) + 1;
    }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return out;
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

async function todasUbicaciones(env) {
  const out = {};
  let cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix: 'ubic:', cursor });
    for (const k of r.keys) {
      const raw = await env.AGENDA_KV.get(k.name);
      if (raw) out[k.name.slice(5)] = JSON.parse(raw);
    }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return out;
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
async function tokenCalendario(env, nuevo) {
  let t = nuevo ? null : await env.AGENDA_KV.get('caltoken');
  if (!t) {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    t = [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
    await env.AGENDA_KV.put('caltoken', t);
  }
  return t;
}

// ---------- Página pública: banner y solicitudes ----------
const MAX_OPCIONES = 3;
const DIAS_MAX = 120;            // hasta cuántos días adelante se puede pedir
const MAX_SOLICITUDES = 60;      // tope de solicitudes pendientes (evita abuso)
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
  const color = hex(p.color, '#d6336c');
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
    // Tema de las páginas públicas
    colorTexto: hex(p.colorTexto, '#ffffff'),   // letras del banner
    fondo: hex(p.fondo, '#fff8fa'),             // fondo de la página
    tarjeta: hex(p.tarjeta, '#ffffff'),         // fondo de los recuadros
    letras: hex(p.letras, '#2b2430'),           // letras de la página
    acento: hex(p.acento, color),               // botones
  };
}
async function listarSolicitudes(env) {
  const out = [];
  let cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix: 'sol:', cursor });
    for (const k of r.keys) {
      const raw = await env.AGENDA_KV.get(k.name);
      if (raw) out.push(JSON.parse(raw));
    }
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  const fotos = {};
  for (const k of await listarClaves(env, 'fsol:')) { const id = k.split(':')[1]; fotos[id] = (fotos[id] || 0) + 1; }
  out.forEach((x) => { x.fotos = fotos[x.id] || 0; });
  return out.sort((x, y) => x.ts - y.ts);
}
async function listarClaves(env, prefix) {
  const out = [];
  let cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix, cursor });
    for (const k of r.keys) out.push(k.name);
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return out;
}
function fotoValida(f) {
  return typeof f === 'string' && f.startsWith('data:image/jpeg;base64,') && f.length <= MAX_FOTO_CHARS;
}
async function contarSolicitudes(env) {
  let n = 0, cursor;
  do {
    const r = await env.AGENDA_KV.list({ prefix: 'sol:', cursor });
    n += r.keys.length;
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return n;
}

function limpiarTexto(v, max) {
  return String(v == null ? '' : v).slice(0, max);
}

export async function onRequest({ request, env, params }) {
  try {
    if (!env.AGENDA_KV) return J({ error: 'Falta el binding AGENDA_KV en Cloudflare.' }, 500);
    if (!env.CLAVE_EDICION) return J({ error: 'Falta el secreto CLAVE_EDICION en Cloudflare.' }, 500);

    const partes = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
    const [recurso, a, b] = partes;
    const m = request.method;

    // ---------- Público ----------
    if (recurso === 'cita' && RE_TOKEN.test(a || '')) {
      const doc = await leerDoc(env);
      const cita = doc && (doc.citas || []).find((c) => c.token === a);
      if (!cita) return J({ error: 'Cita no encontrada.' }, 404);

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
          fotos: await contarFotos(env, a),
          max: MAX_FOTOS,
          perfil: perfilPublico(doc.config),
          ubicacion: JSON.parse((await env.AGENDA_KV.get('ubic:' + a)) || 'null'),
        });
      }

      if (m === 'POST' && b === 'fotos') {
        if (cita.estado === 'cancelada') return J({ error: 'Esta cita fue cancelada.' }, 409);
        let body;
        try { body = await request.json(); } catch { return J({ error: 'Datos inválidos.' }, 400); }
        const lista = Array.isArray(body.fotos) ? body.fotos : [];
        if (!lista.length) return J({ error: 'No se recibieron fotos.' }, 400);
        const actuales = await contarFotos(env, a);
        if (actuales + lista.length > MAX_FOTOS)
          return J({ error: `Máximo ${MAX_FOTOS} fotos por cita (ya hay ${actuales}).` }, 409);
        for (const f of lista) {
          if (typeof f !== 'string' || !f.startsWith('data:image/jpeg;base64,') || f.length > MAX_FOTO_CHARS)
            return J({ error: 'Una de las fotos no es válida o es muy pesada.' }, 400);
        }
        const nota = limpiarTexto(body.nota, 500);
        const ts = Date.now();
        let i = 0;
        for (const f of lista) {
          const id = `${ts + i}-${Math.random().toString(36).slice(2, 8)}`;
          i++;
          await env.AGENDA_KV.put(`foto:${a}:${id}`, JSON.stringify({ data: f, nota, ts: ts + i }));
        }
        return J({ ok: true, fotos: actuales + lista.length });
      }
      if (m === 'GET' && b === 'ics') {
        const negocio = limpiarTexto(doc.config && doc.config.negocio, 80) || 'Agenda de Citas';
        const origen = new URL(request.url).origin;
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
        let body;
        try { body = await request.json(); } catch { return J({ error: 'Datos inválidos.' }, 400); }
        const u = validarUbicacion(body || {});
        if (!u) return J({ error: 'Pegá un enlace de Waze o Google Maps, o usá tu ubicación actual.' }, 400);
        await env.AGENDA_KV.put('ubic:' + a, JSON.stringify(u));
        return J({ ok: true, ubicacion: u });
      }
      return J({ error: 'No encontrado.' }, 404);
    }

    if (recurso === 'publico' && m === 'GET' && !a) {
      const doc = (await leerDoc(env)) || { citas: [], config: {} };
      const cfg = doc.config || {};
      const desde = hoyCR(0), hasta = hoyCR(DIAS_MAX);
      return J({
        perfil: perfilPublico(cfg),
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

    if (recurso === 'solicitud' && m === 'POST' && !a) {
      const doc = (await leerDoc(env)) || { citas: [], config: {} };
      const cfg = doc.config || {};
      if (cfg.solicitudesActivas === false) return J({ error: 'Por ahora no se reciben solicitudes en línea.' }, 403);
      let body;
      try { body = await request.json(); } catch { return J({ error: 'Datos inválidos.' }, 400); }
      body = body || {};
      if (body.sitio) return J({ ok: true }); // campo trampa para robots
      const nombre = limpiarTexto(body.nombre, 80).trim();
      const telefono = limpiarTexto(body.telefono, 20).trim();
      if (nombre.length < 2) return J({ error: 'Escribí tu nombre.' }, 400);
      if (telefono.replace(/\D/g, '').length < 8) return J({ error: 'Escribí un número de WhatsApp válido.' }, 400);
      const srv = (cfg.servicios || []).find((x) => x.id === body.servicioId);
      const desde = hoyCR(0), hasta = hoyCR(DIAS_MAX);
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
      if ((await contarSolicitudes(env)) >= MAX_SOLICITUDES)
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
      let i = 0;
      for (const f of fotos) {
        await env.AGENDA_KV.put(`fsol:${id}:${ts + i}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({ data: f, nota: sol.notas, ts: ts + i }));
        i++;
      }
      await env.AGENDA_KV.put('sol:' + id, JSON.stringify(sol));
      return J({ ok: true });
    }

    if (recurso === 'feed' && m === 'GET') {
      const t = String(a || '').replace(/\.ics$/, '');
      const guardado = await env.AGENDA_KV.get('caltoken');
      if (!RE_CALTOKEN.test(t) || !guardado || !igual(t, guardado)) return new Response('No encontrado', { status: 404 });
      const doc = (await leerDoc(env)) || { citas: [], config: {} };
      const ubic = await todasUbicaciones(env);
      const origen = new URL(request.url).origin;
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

    // ---------- Privado ----------
    if (!igual((request.headers.get('x-clave') || '').trim(), String(env.CLAVE_EDICION).trim())) return J({ error: 'Clave incorrecta.' }, 401);

    if (recurso === 'data') {
      if (m === 'GET') {
        const doc = await leerDoc(env);
        const fotos = await conteoTodas(env);
        const ubicaciones = await todasUbicaciones(env);
        const solicitudes = await listarSolicitudes(env);
        if (!doc) return J({ vacio: true, rev: 0, fotos, ubicaciones, solicitudes });
        return J({ rev: doc.rev || 0, config: doc.config, citas: doc.citas || [], fotos, ubicaciones, solicitudes });
      }
      if (m === 'PUT') {
        let body;
        try { body = await request.json(); } catch { return J({ error: 'Datos inválidos.' }, 400); }
        if (!body || typeof body.config !== 'object' || !Array.isArray(body.citas))
          return J({ error: 'Formato inválido.' }, 400);
        for (const c of body.citas) {
          if (!c || !RE_TOKEN.test(c.token || '')) return J({ error: 'Cita con token inválido.' }, 400);
        }
        const actual = await leerDoc(env);
        const revActual = actual ? actual.rev || 0 : 0;
        if ((body.rev | 0) !== revActual)
          return J({ error: 'Los datos cambiaron en otro dispositivo. Recargá la página.', rev: revActual }, 409);
        const nuevo = { rev: revActual + 1, config: body.config, citas: body.citas };
        const texto = JSON.stringify(nuevo);
        if (texto.length > 4000000) return J({ error: 'Demasiados datos.' }, 413);
        await env.AGENDA_KV.put('agenda', texto);
        return J({ ok: true, rev: nuevo.rev });
      }
    }

    if (recurso === 'fotos' && RE_TOKEN.test(a || '')) {
      if (m === 'GET' && !b) {
        const fotos = [];
        let cursor;
        do {
          const r = await env.AGENDA_KV.list({ prefix: `foto:${a}:`, cursor });
          for (const k of r.keys) {
            const raw = await env.AGENDA_KV.get(k.name);
            if (!raw) continue;
            const v = JSON.parse(raw);
            fotos.push({ id: k.name.split(':')[2], data: v.data, nota: v.nota || '', ts: v.ts });
          }
          cursor = r.list_complete ? undefined : r.cursor;
        } while (cursor);
        return J({ fotos });
      }
      if (m === 'DELETE' && b) {
        if (!RE_FOTO_ID.test(b)) return J({ error: 'Id inválido.' }, 400);
        await env.AGENDA_KV.delete(`foto:${a}:${b}`);
        return J({ ok: true });
      }
      if (m === 'DELETE' && !b) {
        let cursor;
        do {
          const r = await env.AGENDA_KV.list({ prefix: `foto:${a}:`, cursor });
          for (const k of r.keys) await env.AGENDA_KV.delete(k.name);
          cursor = r.list_complete ? undefined : r.cursor;
        } while (cursor);
        return J({ ok: true });
      }
    }

    if (recurso === 'solicitudes') {
      if (m === 'GET' && !a) return J({ solicitudes: await listarSolicitudes(env) });
      if (m === 'GET' && RE_SOL_ID.test(a || '') && b === 'fotos') {
        const fotos = [];
        for (const k of await listarClaves(env, `fsol:${a}:`)) {
          const raw = await env.AGENDA_KV.get(k);
          if (raw) { const v = JSON.parse(raw); fotos.push({ id: k.split(':')[2], data: v.data, nota: v.nota || '', ts: v.ts }); }
        }
        return J({ fotos });
      }
      if (m === 'DELETE' && RE_SOL_ID.test(a || '') && !b) {
        for (const k of await listarClaves(env, `fsol:${a}:`)) await env.AGENDA_KV.delete(k);
        await env.AGENDA_KV.delete('sol:' + a);
        return J({ ok: true });
      }
      // Al agendar: las fotos y la ubicación pasan a la cita nueva
      if (m === 'POST' && RE_SOL_ID.test(a || '') && b === 'convertir') {
        let body;
        try { body = await request.json(); } catch { return J({ error: 'Datos inválidos.' }, 400); }
        const token = body && body.token;
        if (!RE_TOKEN.test(token || '')) return J({ error: 'Token inválido.' }, 400);
        const raw = await env.AGENDA_KV.get('sol:' + a);
        const sol = raw ? JSON.parse(raw) : null;
        let movidas = 0;
        for (const k of await listarClaves(env, `fsol:${a}:`)) {
          const v = await env.AGENDA_KV.get(k);
          if (v) { await env.AGENDA_KV.put(`foto:${token}:${k.split(':')[2]}`, v); movidas++; }
          await env.AGENDA_KV.delete(k);
        }
        if (sol && sol.ubicacion) await env.AGENDA_KV.put('ubic:' + token, JSON.stringify(sol.ubicacion));
        await env.AGENDA_KV.delete('sol:' + a);
        return J({ ok: true, fotos: movidas, ubicacion: sol ? sol.ubicacion || null : null });
      }
    }

    if (recurso === 'calendario') {
      if (m === 'GET' && !a) return J({ token: await tokenCalendario(env, false) });
      if (m === 'POST' && a === 'regenerar') return J({ token: await tokenCalendario(env, true) });
    }

    if (recurso === 'ubicacion' && RE_TOKEN.test(a || '') && m === 'DELETE') {
      await env.AGENDA_KV.delete('ubic:' + a);
      return J({ ok: true });
    }

    return J({ error: 'No encontrado.' }, 404);
  } catch (e) {
    return J({ error: 'Error del servidor: ' + (e && e.message ? e.message : e) }, 500);
  }
}

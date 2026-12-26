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
          fotos: await contarFotos(env, a),
          max: MAX_FOTOS,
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
      return J({ error: 'No encontrado.' }, 404);
    }

    // ---------- Privado ----------
    if (!igual((request.headers.get('x-clave') || '').trim(), String(env.CLAVE_EDICION).trim())) return J({ error: 'Clave incorrecta.' }, 401);

    if (recurso === 'data') {
      if (m === 'GET') {
        const doc = await leerDoc(env);
        const fotos = await conteoTodas(env);
        if (!doc) return J({ vacio: true, rev: 0, fotos });
        return J({ rev: doc.rev || 0, config: doc.config, citas: doc.citas || [], fotos });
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

    return J({ error: 'No encontrado.' }, 404);
  } catch (e) {
    return J({ error: 'Error del servidor: ' + (e && e.message ? e.message : e) }, 500);
  }
}

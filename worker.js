// Worker de Agenda de Citas.
// Los archivos de public/ se sirven solos como assets; este Worker atiende /api/* y los enlaces cortos.
import { onRequest, recordatorios } from './functions/api/[[path]].js';

const RE_ENLACE = /^\/([a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9]))\/?$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean);
      return onRequest({ request, env, params: { path } });
    }
    // Enlace corto de cada cuenta: /laura -> página para pedir cita de Laura
    const m = RE_ENLACE.exec(url.pathname);
    if (m) return Response.redirect(`${url.origin}/s.html?u=${m[1]}`, 302);
    return new Response('No encontrado', { status: 404 });
  },
  // Cron de Cloudflare (cada 10 minutos, ver wrangler.toml): recordatorios de citas por correo
  async scheduled(event, env, ctx) {
    ctx.waitUntil(recordatorios(env));
  },
};

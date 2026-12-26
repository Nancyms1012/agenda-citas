// Worker de Agenda de Citas.
// Los archivos de public/ se sirven solos como assets; este Worker solo atiende /api/*.
import { onRequest } from './functions/api/[[path]].js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean);
      return onRequest({ request, env, params: { path } });
    }
    return new Response('No encontrado', { status: 404 });
  },
};

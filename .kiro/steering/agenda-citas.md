# Contexto del proyecto Agenda de Citas (Nancy)

Leer primero `HANDOFF.md` (arquitectura, datos, API, reglas críticas, estado y pendientes). La guía para las usuarias es `GUIA_USUARIOS.md` (se convierte en `public/ayuda.html`).

## Sobre Nancy y cómo trabajar
- Nancy (Nancyms1012) habla español; la interfaz va en español con voseo ("Ingresá", "Tocá"). Moneda ₡, formato es-CR. En la app ella es la **administradora**; las profesionales (uñas, pestañas, pelo…) son las usuarias.
- No puede instalar software: todo se hace por git push y dashboards web. Ella configura Cloudflare desde el panel y manda capturas.
- Pide cambios pequeños e iterativos y a veces manda un pedido nuevo mientras se trabaja: terminar lo que está en curso, publicarlo y después atender lo nuevo.
- Tras cada publicación, decirle que espere 1-2 minutos y recargue con Ctrl+Shift+R.
- Explicarle los pasos de Cloudflare con los nombres exactos de los menús (Settings > Variables and Secrets, etc.).
- Cuando algo le falla en producción, **pedir el mensaje exacto que sale en pantalla**; mis suposiciones sobre la causa ya fallaron una vez (borrar cuenta).
- Consultar antes de cambios de alcance grande (API de WhatsApp de Meta, notificaciones push, cobros).
- No inventar que algo "se ve bien" si no se pudo ver: decir qué se probó (jsdom/simulación) y qué no.

## Reglas técnicas (detalle y motivos en HANDOFF sección 7)
- Es un **Worker con assets**, no Pages. Sin paso de build. `functions/api/[[path]].js` es un módulo que importa `worker.js` (exporta `onRequest` y `recordatorios`).
- Push a `main` = deploy automático. Commit con autor Kiro.
- Subir `?v=N` del archivo que cambie (`styles.css`, `app.js`, `admin.js`, `banner.js`, `c.js`, `s.js`, `modo.js`, `ver-clave.js`) en TODOS los HTML que lo usan.
- Secretos: `CLAVE_EDICION` (administradora) y `RESEND_API_KEY`; solo tipo **Secret** en el panel de Cloudflare. Nunca en el repo, la memoria ni el chat. El KV se declara en `wrangler.toml`.
- **El KV real no es un Map**: 1 escritura por segundo por clave, listas atrasadas hasta 1 minuto (también con claves nuevas). Mostrar lo recién creado desde la respuesta del servidor; borrados y migraciones por tandas con pausa; todo cambio que escriba/borre en bucle debe pasar `pruebas/kv-real.mjs`.
- Datos de cuenta siempre bajo `u:<uid>:` (`almacen(env, prefijo)`). Un índice `email:`/`slug:` no prueba que algo esté ocupado: usar `indiceOcupado()`.
- Fotos nuevas con `opcVence(venceFoto(fecha))` (30 días después de la cita).
- Páginas públicas (`c.html`, `s.html`) nunca exponen teléfono, domicilio, precio ni datos de otras citas. Todo texto de clientas va escapado; el banner se pinta con nodos DOM.
- **Sin color por defecto** (grises): defaults en `banner.js TEMA_DEFECTO`, `perfilPublico()` y `:root` (los tres iguales). No volver a poner rosa. Variables nuevas del panel: definirlas también en el bloque `html[data-modo="oscuro"]`.
- **Si se cambia un texto o botón de la interfaz**, actualizar `GUIA_USUARIOS.md`, regenerar (`python3 tools/generar-ayuda.py`) y correr `pruebas/guia-dom.mjs`.
- Campos nuevos de cita: `abrirCita`, submit (`datos`), tarjeta (`pintarDia`) y, si aplica, feed `.ics` y correos.

## Cómo probar en el sandbox
- Node solo con `bash -lc 'node ...'`; validar con `node --check`. Suites en `pruebas/` (lista y comandos en HANDOFF sección 10). jsdom no está en el repo: instalarlo en una carpeta temporal y enlazar `pruebas/node_modules`.
- Antes de las pruebas de API: `cp "functions/api/[[path]].js" pruebas/api.mjs`.
- Wrangler: `bash -lc 'source /root/.nvm/nvm.sh; export XDG_CONFIG_HOME=/tmp/wc; npx --yes wrangler@4 deploy --dry-run --outdir /tmp/wd'`.
- El navegador Playwright del sandbox llegó a quedar bloqueado ("Browser is already in use") y no se puede liberar desde el chat; si funciona: capturas solo en `/projects/sandbox/.kiro/artifacts/screenshots/`, HTML incrustado en el script, `app.js` envuelto en función, `localStorage`/`fetch` simulados, y reemplazar `confirm/prompt/alert` (traban la herramienta).

# Contexto del proyecto Agenda de Citas (Nancy)

Leer también `HANDOFF.md` en la raíz del repo: tiene la arquitectura, los datos, la API, lo hecho y lo pendiente.

## Sobre Nancy y cómo trabajar
- Nancy (Nancyms1012) habla español; la interfaz va en español con voseo ("Ingresá", "Tocá"). Moneda ₡, formato es-CR.
- No puede instalar software: todo se hace por git push y dashboards web. Ella configura Cloudflare desde el panel y manda capturas.
- Pide cambios pequeños e iterativos; a veces manda nuevos pedidos mientras se trabaja: terminar lo que está en curso, publicarlo y después atender lo nuevo.
- Tras cada publicación, decirle que espere 1-2 minutos y recargue con Ctrl+Shift+R.
- Explicarle pasos de Cloudflare con nombres exactos de menús (Settings > Variables and Secrets, etc.).
- Consultar antes de cambios de alcance grande (p. ej. API de WhatsApp de Meta, multiusuario).

## Reglas técnicas
- Es un **Worker con assets**, no Pages. No agregar build. `functions/api/[[path]].js` es solo un módulo que importa `worker.js`; Pages Functions no se usa.
- Push a `main` = deploy automático. Commit con autor Kiro.
- Subir `?v=N` de `styles.css`, `app.js` y `c.js` en `index.html` / `c.html` en cada cambio de esos archivos.
- Nunca guardar la clave `CLAVE_EDICION` (clave de administradora) ni `RESEND_API_KEY` en el repo ni en memoria.
- VARIAS CUENTAS: todo dato de una cuenta va bajo el prefijo `u:<uid>:` usando `almacen(env, prefijo)`; nunca leer/escribir datos de cuenta sin prefijo (solo la compatibilidad con la agenda de antes lo hace). Cualquier ruta nueva con sesión usa `kv` de `usuarioDeSesion`. Operaciones largas (borrar, migrar) van por tandas: KV permite 1.000 operaciones por solicitud.
- Fotos nuevas siempre con `opcVence(venceFoto(fecha))` (vencen 30 días después de la cita).
- Bindings/variables nuevos: KV se declara en `wrangler.toml`; secretos en el panel como tipo **Secret** (`keep_vars = true` ya está).
- Las páginas públicas (c.html y s.html) nunca deben exponer teléfono, domicilio, precio ni datos de otras citas. `/api/publico` solo manda horas ocupadas. Textos del banner se pintan con nodos DOM (banner.js), no innerHTML.
- Campos nuevos de cita: agregarlos en `abrirCita` (cargar), en el submit (`datos`), en la tarjeta (`pintarDia`) y, si aplica, en el feed (`/api/feed`).

## Cómo probar en el sandbox
- Node solo con `bash -lc 'node ...'`. Validar con `node --check`.
- API: `cp "functions/api/[[path]].js" pruebas/api.mjs && bash -lc 'node pruebas/cuentas.mjs'` (70 pruebas con KV simulado que respeta vencimientos). Agregar pruebas ahí para cada cambio de la API.
- Wrangler: `bash -lc 'source /root/.nvm/nvm.sh; export XDG_CONFIG_HOME=/tmp/wc; npx --yes wrangler@4 deploy --dry-run --outdir /tmp/wd'`.
- Hay un generador de pruebas de navegador en el historial (gen.py): arma HTML con CSS/JS en línea y mocks de fetch para panel, s.html y c.html.
- Navegador: las ventanas confirm/prompt traban `browser_run_code_unsafe`: en el HTML de prueba reemplazar `window.confirm`/`prompt`/`alert`. Si queda una ventana abierta, cerrar con `browser_close`.
- Navegador: Playwright `browser_run_code_unsafe` con archivo en `/projects/sandbox/.kiro/artifacts/screenshots/` (única carpeta permitida); no hay `require` ni `import`, así que el HTML se incrusta en el script con CSS/JS en línea. En `about:blank`: envolver app.js en `(function(){...})()` (Playwright ya define `$`), simular `localStorage` y `fetch`, no usar `history.replaceState` (reemplazar el token de `c.js` en el texto), esperar ~500 ms antes de capturas por la animación de la página temporal.

- Colores: la app parte SIN color (grises). No volver a poner rosa por defecto; defaults en `banner.js` `TEMA_DEFECTO`, `perfilPublico()` y `:root` (los tres iguales). Detalle en HANDOFF sección 6a.

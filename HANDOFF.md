# HANDOFF · Agenda de Citas

Leer este archivo y `.kiro/steering/agenda-citas.md` antes de tocar el código. Última actualización: 26 dic 2026 (commit `cabfde6` y el de esta documentación).

## 1. Qué es

App para agendar citas de una manicurista (genérica: sirve para cualquier persona que dé servicios). La usa **solo la prestadora** en un panel con clave. Cada cita genera un **enlace único para la clienta**, que se manda por WhatsApp, donde la clienta ve su cita, sube fotos de diseños, envía su ubicación (si es a domicilio) y agrega la cita a su calendario.

- Repo: `Nancyms1012/agenda-citas`, rama `main`, push directo.
- Hosting: **Cloudflare Worker con static assets** (NO Pages), proyecto `agenda-citas`, conectado a GitHub: cada push a `main` corre `npx wrangler deploy` solo.
- URL: la de `workers.dev` del proyecto (o dominio propio si Nancy lo agrega; pendiente confirmar cuál usa).
- UI en español con voseo, moneda ₡ (es-CR), horas de calendario en zona America/Costa_Rica (UTC-6 fijo).

## 2. Archivos

```
wrangler.toml              Worker + [assets] ./public + binding KV AGENDA_KV + keep_vars = true
worker.js                  entrada: /api/* -> functions/api/[[path]].js ; lo demás lo sirven los assets
functions/api/[[path]].js  toda la API (se llama onRequest({request, env, params:{path}}))
public/index.html, app.js  panel de la prestadora
public/c.html, c.js        página de la clienta (c.html?t=<token>)
public/styles.css          estilos compartidos (rosa #d6336c)
public/_headers            nosniff, no-referrer, noindex en c.html
README.md                  descripción y despliegue
```

Versiones de caché actuales: `styles.css?v=8`, `app.js?v=9`, `c.js?v=4`. **Subirlas en cada cambio** de esos archivos.

## 3. Configuración de Cloudflare (ya hecha)

- KV namespace `AGENDA_KV`, ID `0c7aa316b62047a49b9be074bf286271` (declarado en `wrangler.toml`; un binding hecho a mano en el panel se borra al desplegar).
- Secreto `CLAVE_EDICION` (tipo **Secret**, en Settings > Variables and Secrets). Es la clave del panel. `keep_vars = true` evita que el deploy borre variables del panel (ya pasó una vez cuando se guardó como Text).
- La API recorta espacios de la clave (de ambos lados) porque pegarla en Cloudflare a veces agrega un salto de línea.

## 4. Datos en KV

| Clave | Contenido |
|---|---|
| `agenda` | `{ rev, config, citas[] }`. `rev` se incrementa en cada PUT; si el cliente manda un rev viejo -> 409 ("los datos cambiaron en otro dispositivo, recargá"). |
| `foto:<token>:<id>` | `{ data: dataURL JPEG, nota, ts }`, una por foto. Máx 8 por cita, ~650 KB c/u. |
| `ubic:<token>` | `{ lat?, lng?, link?, referencias, ts }` enviada por la clienta. |
| `caltoken` | 32 hex, secreto del feed de calendario de la prestadora. |

`config`: `negocio`, `intervalo` (15/30/60), `horario` {0..6: {abierto, desde, hasta}} (0 = domingo), `servicios[]` {id, nombre, precio, duracion}, `plantilla` (WhatsApp, variables {nombre} {servicio} {fecha} {hora} {enlace}).

`cita`: `id, token (24 hex), nombre, telefono, servicioId, servicio, fecha (AAAA-MM-DD), hora (HH:MM), duracion, precio, estado (pendiente|realizada|cancelada), notas, aDomicilio (bool), domicilio`.

En el navegador (localStorage): `agenda_clave`, `agenda_vista` (dia|semana|mes), `agenda_vistas` (fotos ya vistas por token, para el aviso 📷 "nuevas").

## 5. API

Pública (el token de la cita es la llave):
- `GET /api/cita/:token` -> negocio, primer nombre, servicio, fecha, hora, duracion, estado, aDomicilio, fotos (conteo), max, ubicacion. **No** devuelve teléfono, domicilio ni precio.
- `POST /api/cita/:token/fotos` `{fotos:[dataURL jpeg], nota}`.
- `POST /api/cita/:token/ubicacion` `{lat,lng}` o `{link}` + `referencias`. Solo acepta https de waze.com, ul.waze.com, maps.app.goo.gl, goo.gl, google.*/maps, maps.google.*, maps.apple.com.
- `GET /api/cita/:token/ics` -> evento .ics (recordatorio 60 min).
- `GET /api/feed/:caltoken.ics` -> calendario de suscripción de la prestadora (citas desde 60 días atrás, sin canceladas, con teléfono, precio, domicilio, ubicación, señas y notas; alarma 30 min).

Privada (header `x-clave`):
- `GET/PUT /api/data`, `GET /api/fotos/:token`, `DELETE /api/fotos/:token[/:id]`, `DELETE /api/ubicacion/:token`, `GET /api/calendario` (crea el token si no existe), `POST /api/calendario/regenerar`.

## 6. Funciones hechas

- Login con clave. Pestañas Calendario / Servicios / Ajustes.
- Calendario con selector **Día | Semana | Mes** (recuerda la última). En Mes y Semana, tocar un día abre una **página temporal** encima (✕ Cerrar, Esc, + Nueva cita, flechas día anterior/siguiente). Día desde el selector = vista normal sin Cerrar.
- Mes: conteo de citas por día, días cerrados en gris, 📷 si hay fotos nuevas, resumen (citas, realizadas, ₡ cobrado).
- Cita: formulario con servicio (llena precio/duración), horas según horario e intervalo, aviso fuera de horario, aviso de traslape (confirm), estado, notas, check **A domicilio** (muestra campo Dirección solo si está marcado; citas viejas con dirección quedan marcadas). Tarjeta: WhatsApp, Enlace (copiar), Fotos (N, "nuevas"), Editar, Realizada, Eliminar (borra también fotos y ubicación). Dirección con "Ver mapa" (Google Maps). Ubicación de la clienta con "Abrir en Waze / Maps" y señas.
- WhatsApp: `whatsapp://send?phone=506XXXXXXXX&text=...` (abre la app directo, sin pestaña nueva; si el número tiene 8 dígitos se antepone 506). Al guardar una cita nueva sale el diálogo "Cita guardada" con "Enviar por WhatsApp".
- Servicios editables. Ajustes: nombre del negocio, horario por día, intervalo, plantilla de WhatsApp, **Sincronizar con tu calendario** (enlace de suscripción, copiar, iPhone/Mac via webcal://, Google Calendar via `calendar.google.com/calendar/r?cid=webcal://...`, regenerar), respaldo JSON export/import (sin fotos ni ubicaciones), cerrar sesión.
- Página de la clienta: datos de la cita, **Agregar a mi calendario** (Google Calendar template + .ics del servidor), **Tu ubicación** (solo si es a domicilio: GPS, o pegar enlace de Waze/Maps, con ayuda de cómo copiarlo; extrae la URL si se pega texto con palabras), **Fotos de los diseños** (reduce a 1280 px JPEG en el celular, máx 8, comentario).

## 7. Probado / no probado

- Probado con KV simulado en Node: API completa (clave, rev/409, fotos y tope, validación de ubicaciones, .ics: zona, escape, plegado a 75 bytes, cruce de medianoche, feed y regeneración).
- Probado en navegador de prueba (Playwright con page.setContent y fetch simulado): vistas, página temporal, domicilio, ubicación, botones de calendario.
- Probado por Nancy en producción: entrar con clave, crear cita, WhatsApp llegó, subir fotos.
- **NO probado en dispositivo real**: ver las fotos en el panel, GPS en el celular, .ics en iPhone, suscripción en Google/iPhone, `whatsapp://` en iPhone y en WhatsApp Desktop.

## 8. Pendientes e ideas (nada comprometido)

- Que Nancy pruebe lo de la sección 7 en celular real.
- Sección "Fotos nuevas" en la pantalla principal (ofrecida, sin respuesta).
- `{domicilio}` en la plantilla de WhatsApp (ofrecido, sin respuesta).
- Envío automático de WhatsApp: **descartado por ahora** (decisión de Nancy). Solo posible con WhatsApp Business Cloud API de Meta (cuenta Business verificada, número propio, plantillas aprobadas, costo por mensaje).
- Fuera de alcance acordado: reservas hechas por la clienta, recordatorios automáticos, borrado automático de fotos viejas, multiusuario.
- Seguridad: no hay límite de intentos de clave (usar clave larga); la clave queda en localStorage del navegador de la prestadora.
- Tamaño: todo `agenda` es un solo valor KV (límite de la API: 4 MB); suficiente para miles de citas, pero si crece mucho habría que partirlo.

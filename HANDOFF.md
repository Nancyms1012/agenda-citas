# HANDOFF · Agenda de Citas

Leer este archivo y `.kiro/steering/agenda-citas.md` antes de tocar el código. Última actualización: 26 dic 2026 (**varias cuentas** con código de invitación, administración, migración, fotos que vencen a los 30 días). Costos en `COSTOS.md`.

## 1. Qué es

App genérica para agendar citas de quien brinda servicios (uñas, pestañas, pelo, etc.). **Varias profesionales, cada una con su propia cuenta y sus datos separados**. Cada cuenta tiene: panel con calendario (Día/Semana/Mes), solicitudes, servicios, horario, banner y colores, calendario sincronizado, y un **enlace propio** (`https://<dominio>/<enlace>`) donde sus clientas proponen hasta 3 fechas, mandan fotos y su ubicación. Cada cita genera un **enlace único para la clienta** (`c.html?t=<token>`).

- Repo: `Nancyms1012/agenda-citas`, rama `main`, push directo = deploy.
- Hosting: **Cloudflare Worker con static assets** (NO Pages), proyecto `agenda-citas`, conectado a GitHub (cada push corre `npx wrangler deploy`).
- UI en español con voseo, ₡ (es-CR), zona America/Costa_Rica (UTC-6 fijo).

## 2. Archivos

```
wrangler.toml              Worker + [assets] ./public + KV AGENDA_KV + keep_vars = true
worker.js                  /api/* -> API ; /<enlace> -> 302 a /s.html?u=<enlace>
functions/api/[[path]].js  toda la API (módulo; Pages Functions NO se usa)
public/index.html, app.js  panel de cada profesional (entrar / crear cuenta / olvidé / contraseña nueva)
public/admin.html, admin.js  administración (clave CLAVE_EDICION), en PESTAÑAS: Cuentas · Invitaciones · Datos de antes (solo si hay datos de antes o respaldo; con "!" si falta pasarlos) · Correo. Actualizar/Salir quedan fuera de las pestañas. Recuerda la última pestaña (sessionStorage `agenda_admin_tab`)
public/s.html, s.js        página pública para pedir cita (s.html?u=<enlace>)
public/c.html, c.js        página de la clienta para una cita (c.html?t=<token>)
public/modo.js             modo claro / oscuro / automático del panel (localStorage 'agenda_modo', atributo data-modo en <html>)
public/ver-clave.js        botón Ver/Ocultar en todos los campos de contraseña (panel y admin)
public/banner.js           banner y tema de colores (c, s y vista previa en Ajustes)
public/manifest.webmanifest, public/icons/   web app instalable
public/styles.css, public/_headers
pruebas/cuentas.mjs        118 pruebas · pruebas/kv-real.mjs (KV con límites reales) · pruebas/recordatorios.mjs  34 pruebas de la API con KV simulado (ver pruebas/README.md)
COSTOS.md                  cálculo de costos
```

Versiones de caché actuales: `styles.css?v=18`, `app.js?v=21`, `c.js?v=7`, `s.js?v=4`, `banner.js?v=6`, `admin.js?v=9`, `ver-clave.js?v=1`, `modo.js?v=2`. **Subirlas en cada cambio**.

## 3. Configuración de Cloudflare

- KV `AGENDA_KV`, ID `0c7aa316b62047a49b9be074bf286271` (en `wrangler.toml`).
- Secreto `CLAVE_EDICION` (tipo Secret): ahora es la **clave de administradora** (entra a `/admin.html`). Ya no es la clave del panel.
- Opcional: secreto `RESEND_API_KEY` para mandar el correo de "¿Olvidaste tu contraseña?" (remitente por defecto `Agenda de Citas <noreply@raceclubhub.com>`, dominio ya verificado en Resend; se cambia con la variable `CORREO_REMITENTE`). Sin él, la administradora genera el enlace desde `/admin.html`.
- `keep_vars = true` evita que el deploy borre variables del panel.

## 4. Datos en KV

Índices globales:

| Clave | Contenido |
|---|---|
| `user:<uid>` | `{ uid (16 hex), email, slug, negocio, salt, hash (PBKDF2-SHA256 100.000 iteraciones), estado: activo/suspendido/borrando, creado, invitacion }` |
| `email:<correo>` / `slug:<enlace>` | → uid |
| `ses:<48 hex>` | `{ uid }`, vence a los 60 días |
| `inv:<código>` | `{ nota, creado }`; se borra al usarse (un solo uso). Códigos de 8 letras/números sin 0/O/1/I |
| `tok:<token cita>` | → uid (se crea/borra en `PUT /api/data`; nadie puede reclamar el token de otra cuenta) |
| `cal:<token calendario>` | → uid |
| `reset:<48 hex>` | → uid, vence en 1 hora, un solo uso |
| `intentos:<x>` | contador de fallos (10 en 15 min bloquea): `e:<correo>` login, `o:<correo>` correos de recuperación, `inv` códigos, `admin` |
| `migrado` / `mig` / `respaldo:agenda-antes-de-cuentas` | estado de la migración de la agenda única de antes |

Datos de cada cuenta bajo `u:<uid>:`:

| Clave | Contenido |
|---|---|
| `agenda` | `{ rev, config, citas[] }`. `rev` evita sobrescrituras entre dispositivos (409). |
| `foto:<token>:<id>` | foto de la cita. **Vence (expiración KV) 30 días después de la fecha de la cita**; si la cita cambia de fecha se recalcula. |
| `fsol:<solId>:<id>` | foto de una solicitud; vence 30 días después de recibida; al agendar pasa a `foto:` con el vencimiento de la cita. |
| `ubic:<token>` / `sol:<id>` / `caltoken` | ubicación de la clienta / solicitud pendiente / token del calendario |

`config` y `cita`: igual que antes (ver código: `perfil` con banner y colores, `solicitudesActivas`, servicios, horario, plantilla; cita con token, nombre, telefono, servicio, fecha, hora, duracion, precio, estado, notas, aDomicilio, domicilio).

## 5. API

Cuenta sin sesión: `POST /api/auth/registro {codigo, email, clave, negocio, enlace}`, `login {email, clave}`, `olvido {email}` (misma respuesta exista o no; `sinCorreo:true` si falta Resend), `restablecer {token, clave}`. Devuelven `{ sesion, cuenta }`.

Con sesión (`Authorization: Bearer <sesion>`): `POST /api/auth/salir`, `GET /api/cuenta`, `PUT /api/cuenta/enlace`, `POST /api/cuenta/clave {actual, nueva}`, `GET|PUT /api/data` (el GET trae `cuenta`, fotos, ubicaciones, solicitudes), fotos, solicitudes (+ `convertir {token, fecha}`), ubicación, calendario. Una cuenta suspendida pierde la sesión.

Público: `GET /api/cita/:token` (+ `/fotos`, `/ubicacion`, `/ics`), `GET /api/publico/:enlace`, `POST /api/solicitud/:enlace`, `GET /api/feed/:caltoken.ics`. Lo de cuentas suspendidas responde 404.

Admin (`x-clave`): `GET /api/admin/estado`, `POST|DELETE /api/admin/invitaciones[/:codigo]`, `POST /api/admin/usuarios/:uid/estado|reset|borrar`, `POST /api/admin/migrar {uid}`. Borrar y migrar van **por tandas** (el cliente repite mientras `pendiente:true`) para no pasar el límite de 1.000 operaciones KV por solicitud.

**Compatibilidad**: mientras la agenda de antes no se migre, `cuentaDeToken` y el feed responden con los datos sin prefijo, así los enlaces ya enviados siguen funcionando. La migración copia la agenda, crea `tok:` y `cal:` (mismo token de calendario) y mueve fotos (con vencimiento; las de citas de hace más de 30 días no se pasan), ubicaciones y solicitudes. La agenda vieja queda en `respaldo:agenda-antes-de-cuentas`.

## 6. Funciones del panel (por cuenta)

Igual que antes de las cuentas: calendario Día/Semana/Mes con página temporal del día, citas (servicio, horario, traslapes, a domicilio con dirección, estado, notas), WhatsApp (`whatsapp://send`, plantilla editable), fotos y ubicación de la clienta, Solicitudes (agendar por opción, fotos y ubicación pasan a la cita), Servicios, Ajustes (banner y colores, horario, plantilla, calendario sincronizado, respaldo JSON sin fotos), web app para iPhone. Nuevo en Ajustes: **Tu cuenta** (correo, cambiar enlace, cambiar contraseña, cerrar sesión). El enlace público que se copia es `https://<dominio>/<enlace>`.

## 6a. Colores (por defecto SIN color: grises; cada persona elige los suyos)

- **Valores por defecto** (iguales en `banner.js` `TEMA_DEFECTO`, en `perfilPublico()` de la API y en `:root` de `styles.css`): banner `#f2f2f2` con letras `#222222`, fondo de página `#f7f7f7`, recuadros `#ffffff`, letras `#222222`, botones `#333333`. Íconos de la web app y manifest también en grises. **Si se cambia un default, cambiarlo en los tres lugares.**
- Los seis colores se eligen en Ajustes > Página pública y banner > Colores (banner, letras del banner, fondo, recuadros, letras, botones). Son **independientes** (antes los botones copiaban el color del banner). "Restablecer colores" vuelve a los grises.
- **Páginas de las clientas**: usan los seis colores (`aplicarTema`).
- **Panel**: la barra superior queda sin color propio (sigue el modo claro/oscuro) y solo toma el color y las letras del banner si la persona los eligió (`pintarCabecera()`); los botones/acentos usan el color "Botones" si lo eligió (`aplicarAcentoPanel()` en banner.js, recalcula tonos para claro/oscuro y aclara acentos muy oscuros en modo oscuro); si no, quedan los grises de `styles.css`. Fondo, recuadros y letras del panel NO se personalizan (siguen el modo claro/oscuro).
- Las variables CSS `--rosa`, `--rosa-osc`, `--rosa-claro`, `--rosa-medio` conservan el nombre antiguo pero significan "acento". Los colores de estado se mantienen (verde = realizada/WhatsApp, rojo = eliminar, amarillo = nuevo).

## 6a-bis. Modo claro / oscuro

- **Panel y administración**: Ajustes > *Apariencia del panel* (Claro / Oscuro / Automático según el dispositivo). Se guarda **en cada dispositivo** (`localStorage 'agenda_modo'`, por defecto claro). `modo.js` va en el `<head>` para evitar el parpadeo y pone `data-modo` en `<html>`; `styles.css` define el bloque `html[data-modo="oscuro"]`. Los colores del panel que antes eran fijos ahora son variables (`--superficie`, `--superficie-2/3`, `--campo`, `--campo-texto`, `--apagado`, `--verde-bg`, `--verde-borde`) con valor claro por defecto: **si se agrega una variable nueva, definirla también en el bloque oscuro**.
- **Páginas de las clientas**: no siguen el modo del dispositivo de la clienta; las controla la profesional con los colores (Ajustes > Colores) y los atajos **Páginas claras / Páginas oscuras** (fijan o quitan `fondo`, `tarjeta`, `letras`; conservan banner y botones). Los campos de texto de esas páginas son siempre claros (`aplicarTema` fija `--campo`).

## 6c. Recordatorios por correo

- **Qué manda**: (1) *resumen del día* `minutosAntes` (60 por defecto; 30/60/90/120 en Ajustes) antes de la PRIMERA cita del día, con todas las citas de hoy; (2) *resumen de la semana* los lunes a `horaSemanal` (07:00), con las citas de lunes a domingo. Solo si hay citas; las canceladas no cuentan. Llegan al correo de la cuenta. Cada cita trae hora, nombre, servicio, precio, teléfono, domicilio, enlace a la ubicación y notas (todo escapado).
- **Cómo**: `wrangler.toml` `[triggers] crons = ["*/10 * * * *"]` -> `worker.js` `scheduled()` -> `recordatorios(env)` en la API. Corre cada 10 minutos, así que el aviso llega entre 50 y 60 minutos antes. Hora de Costa Rica (UTC-6). Evita repetidos con las marcas `u:<uid>:rec:d:<fecha>` y `rec:w:<lunes>` (vencen a los 3 días); si Resend falla, no se pone la marca y se reintenta a los 10 minutos. No se manda si la primera cita ya empezó.
- **Requiere** el secreto `RESEND_API_KEY` (sin él no pasa nada: `recordatorios()` devuelve `sinCorreo`, y Ajustes muestra un aviso). Remitente `Agenda de Citas <noreply@raceclubhub.com>` (variable `CORREO_REMITENTE`). Los enlaces del correo usan la clave KV `origen` (se guarda sola al abrir el panel) o la variable `SITIO_URL`.
- **Config** por cuenta: `config.recordatorios = { diario, minutosAntes, semanal, horaSemanal }` (todo activo por defecto; el servidor sanea los valores). Botón "Enviarme un correo de prueba" (`POST /api/cuenta/recordatorio-prueba`, máx. 10 cada 15 min).
- Costos: Resend gratis = 100 correos/día y 3.000/mes; una profesional manda ~30 al mes. KV: cada vuelta lee la lista de cuentas y la agenda de cada una (~145 vueltas al día).
- Pruebas: `pruebas/recordatorios.mjs` (34, con reloj simulado) y `pruebas/recordatorios-dom.mjs` (11).

## 6b-0. Límites del KV real (importante al tocar la API)

El KV de Cloudflare NO se comporta como un Map: (1) **solo admite 1 escritura por segundo por clave** (borrar o escribir la misma clave dos veces en menos de 1 s da 429); (2) **las listas y lecturas pueden mostrar claves ya borradas hasta ~1 minuto**. Por eso: `escribirConReintento()` (guardar la agenda espera y reintenta), `borrarClaves()` (un error en una clave no frena las demás), no escribir y borrar la misma clave en una llamada, los contadores de intentos (`fallo()`) ignoran el 429, y los clientes hacen **pausa de 1,5 s entre tandas** de borrado/migración (máx. 60). (3) **las listas tardan hasta ~1 minuto en mostrar claves NUEVAS**: lo que se acaba de crear no sale en `list()`. Casos ya cubiertos: los códigos de invitación recién creados se muestran al instante y se piden aparte con `GET /api/admin/estado?codigos=A,B` (se leen con `get`, que es inmediato; el navegador los recuerda en `localStorage 'agenda_admin_codigos'`). Casos NO cubiertos (aceptados): una cuenta, solicitud o foto nueva puede tardar hasta un minuto en verse en su lista; hay botón/nota para actualizar. Regla: **lo que el usuario acaba de crear debe mostrarse desde la respuesta del servidor, no volviendo a listar**. La prueba `pruebas/kv-real.mjs` simula estos dos comportamientos (tarda ~1,5 min); `cuentas.mjs` usa un KV ideal que NO los detecta. Todo cambio que escriba o borre claves en bucle debe pasar `kv-real.mjs`.

## 6b-1. Índices de correo y enlace (`email:` y `slug:`)

Cada cuenta tiene índices `email:<correo>` y `slug:<enlace>` -> uid. **Nunca decidir que un correo/enlace está ocupado solo porque el índice existe**: se usa `indiceOcupado()`, que comprueba que la cuenta a la que apunta exista, no esté en borrado y siga usando ese valor; si no, el índice es huérfano (borrado a medias) y se sobrescribe al registrar. El login también exige `u.email === email`. Borrar una cuenta quita al final `email:`/`slug:` actuales aunque hayan cambiado durante el borrado, y no se puede cambiar el correo de una cuenta en estado `borrando`. Un borrado reciente puede tardar hasta ~1 min en verse desde otros puntos de Cloudflare (el mensaje 409 lo explica).

## 6b. Borrar datos de prueba

- **Correo equivocado**: Ajustes > Tu cuenta > *Cambiar correo* (pide la contraseña; `POST /api/cuenta/correo`) y, desde la administración, botón *Cambiar correo* por cuenta (`POST /api/admin/usuarios/:uid/correo`). Borrar una cuenta ahora pide escribir BORRAR (el aviso muestra el correo y sugiere cambiarlo en vez de borrar).
- **Ajustes > Borrar citas y fotos** (`POST /api/cuenta/vaciar {confirmar:'BORRAR'}`): borra citas, fotos (`foto:`, `fsol:`), ubicaciones, solicitudes y los `tok:` de la cuenta; **conserva** servicios, horario, banner, colores y la cuenta. Por tandas (150 citas + 150 claves por llamada; el cliente repite mientras `pendiente:true`). Usa la clave temporal `limpiar` para los tokens pendientes.
- **admin.html > Borrar datos de antes** (`POST /api/admin/borrar-antes {confirmar:'BORRAR'}`): borra la agenda de antes de las cuentas (si no se migró), sus fotos/solicitudes y `respaldo:agenda-antes-de-cuentas`. No toca cuentas. Se niega si hay una migración empezada.
- Ambos exigen escribir BORRAR. No hay deshacer: exportar respaldo antes (el respaldo no incluye fotos).

## 7. Probado / no probado

- `pruebas/cuentas.mjs`: 90 pruebas de la API (todas ok). `pruebas/borrado-dom.mjs` y `pruebas/ver-clave-dom.mjs`, `pruebas/cabecera-dom.mjs`, `pruebas/modo-dom.mjs`, `pruebas/neutro-dom.mjs`, `pruebas/admin-tabs-dom.mjs`, `pruebas/correo-dom.mjs`: botones de borrado, Ver/Ocultar contraseña, color de la barra superior y modo claro/oscuro con jsdom.
- Navegador de prueba (Playwright con fetch simulado): entrar, crear cuenta (código malo, enlace automático desde el nombre), sesión en encabezado, cuenta en Ajustes, olvidé contraseña sin correo, administración (clave mala, migración por tandas, cuentas e invitaciones), página pública por enlace (bueno, inexistente, incompleto).
- `wrangler deploy --dry-run` ok.
- **NO probado en producción** ni en celular real: todo lo de cuentas, la redirección `/<enlace>`, el correo de Resend, el vencimiento real de KV.

## 8. Pasos para Nancy tras publicar (orden importante)

1. Abrir `https://<dominio>/admin.html` y entrar con la clave de siempre (`CLAVE_EDICION`).
2. Crear un código de invitación para ella.
3. En `https://<dominio>/` tocar **Crear cuenta** con ese código.
4. Volver a `/admin.html` > "Datos de antes de las cuentas" > elegir su cuenta > **Pasar datos**.
5. Crear códigos para las demás profesionales (botón "Copiar mensaje" arma el texto para WhatsApp).
6. Opcional: secreto `RESEND_API_KEY` para el correo de recuperar contraseña.

## 9. Pendientes e ideas

- Probar todo en producción y celular real (sección 7).
- Página del salón con los servicios de todas las profesionales (Nancy la quiere "luego").
- Si el espacio crece: pasar fotos a Cloudflare R2 (ver COSTOS.md).
- Aviso de privacidad / términos para las profesionales (guardan datos de sus clientas en la cuenta de Nancy).
- Ideas viejas sin respuesta: sección "Fotos nuevas", `{domicilio}` en la plantilla.
- Envío automático de WhatsApp descartado por ahora (solo con WhatsApp Business Cloud API de Meta).
- `PUT /api/data` acepta hasta 300 citas nuevas por vez (importar respaldos grandes en partes).

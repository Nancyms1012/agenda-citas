# HANDOFF · Agenda de Citas

Leer este archivo y `.kiro/steering/agenda-citas.md` antes de tocar el código. Estado al cierre de la sesión de dic 2026 (último commit de código: `0d1b203`; después solo documentación y guía). Guía para las usuarias: `GUIA_USUARIOS.md` (y su copia dentro de la app, `/ayuda.html`). Costos: `COSTOS.md`.

## 1. Qué es

App web para agendar citas de quienes brindan servicios (uñas, pestañas, pelo, cejas…). **Varias profesionales, cada una con su cuenta y sus datos separados** (nadie ve las citas de otra). Cada cuenta tiene:

- Panel con calendario Día / Semana / Mes, citas, solicitudes, servicios y ajustes.
- **Enlace propio** (`https://<dirección>/<enlace>`) donde sus clientas piden cita: hasta 3 opciones de fecha y hora, fotos de referencia, dirección y ubicación si es a domicilio.
- **Enlace único por cita** (`c.html?t=<token>`) para la clienta: ver su cita, subir fotos, mandar ubicación, agregarla a su calendario.
- Banner y colores personalizables, recordatorios por correo, calendario sincronizable, web app para iPhone/Android, modo claro/oscuro.

Las cuentas se crean **solo con código de invitación** que da la administradora (Nancy) en `/admin.html`.

- Repo: `Nancyms1012/agenda-citas`, rama `main`, push directo = deploy automático (Cloudflare Workers Builds ejecuta `npx wrangler deploy`).
- Hosting: **Cloudflare Worker con static assets** (NO Pages). Proyecto `agenda-citas`. La dirección es la de `workers.dev` del proyecto (o dominio propio si se agregó); no está escrita en el código, todo usa `location.origin`.
- Idioma: español con voseo. Moneda ₡. Zona horaria America/Costa_Rica (UTC-6 fija).
- Decisiones de Nancy: app genérica (no solo uñas); por defecto **sin color** (grises) y cada persona elige los suyos; cuentas separadas y privadas; registro con código de invitación; fotos se borran 30 días después de la cita; recordatorios por **correo** (WhatsApp automático descartado por ahora: solo sería con la API de WhatsApp Business de Meta, de pago y con trámite); la "página del salón" con los servicios de todas queda para después.

## 2. Archivos

```
wrangler.toml               Worker + [assets] ./public + KV AGENDA_KV + cron */10 + keep_vars
worker.js                   fetch: /api/* -> API ; /<enlace> -> 302 a /s.html?u=<enlace>
                            scheduled: cron -> recordatorios(env)
functions/api/[[path]].js   TODA la API (módulo; exporta onRequest y recordatorios; Pages Functions NO se usa)
GUIA_USUARIOS.md            guía para las profesionales (fuente) -> genera public/ayuda.html
tools/generar-ayuda.py      python3 tools/generar-ayuda.py [--check]
COSTOS.md  README.md  HANDOFF.md  .kiro/steering/agenda-citas.md
public/
  index.html, app.js        panel de cada profesional (entrar / crear cuenta / olvidé / contraseña nueva)
  admin.html, admin.js      administración (clave CLAVE_EDICION), en pestañas: Cuentas · Invitaciones · Datos de antes · Correo
  s.html, s.js              página pública para pedir cita (s.html?u=<enlace>)
  c.html, c.js              página de la clienta para una cita (c.html?t=<token>)
  ayuda.html                guía de uso (GENERADA, no editar a mano)
  banner.js                 banner y tema de colores (c, s, vista previa y acento del panel)
  modo.js                   modo claro/oscuro/automático (localStorage 'agenda_modo', atributo data-modo en <html>)
  ver-clave.js              botón Ver/Ocultar en campos de contraseña
  styles.css, _headers, manifest.webmanifest, icons/
pruebas/                    ver sección 10
```

**Versiones de caché actuales** (subirlas con cada cambio del archivo): `styles.css?v=20`, `app.js?v=22`, `c.js?v=7`, `s.js?v=4`, `banner.js?v=6`, `admin.js?v=9`, `ver-clave.js?v=1`, `modo.js?v=2`.

## 3. Configuración de Cloudflare (ya hecha)

- **KV** `AGENDA_KV`, ID `0c7aa316b62047a49b9be074bf286271`, declarado en `wrangler.toml` (un binding hecho a mano en el panel se borra al desplegar).
- **Secretos** (Settings > Variables and Secrets, tipo **Secret**; `keep_vars = true` evita que el deploy los borre):
  - `CLAVE_EDICION`: clave de **administradora**, entra a `/admin.html`. (Ya no es la clave del panel.)
  - `RESEND_API_KEY`: **activado y verificado** (el correo de prueba llegó). Necesario para recordatorios y para "¿Olvidaste tu contraseña?". Remitente `Agenda de Citas <noreply@raceclubhub.com>` (dominio verificado en Resend). Variables opcionales: `CORREO_REMITENTE`, `SITIO_URL`.
- **Cron**: `[triggers] crons = ["*/10 * * * *"]` (se ve en Settings > Trigger Events).
- Nunca guardar claves en el repo, en la memoria ni en el chat.

## 4. Datos en KV

Índices globales:

| Clave | Contenido |
|---|---|
| `user:<uid>` | `{ uid (16 hex), email, slug, negocio, salt, hash (PBKDF2-SHA256, 100.000 it.), estado: activo/suspendido/borrando, creado }` |
| `email:<correo>` · `slug:<enlace>` | → uid (usar `indiceOcupado()`, ver 7) |
| `ses:<48 hex>` | `{ uid }`, vence a los 60 días |
| `inv:<código>` | `{ nota, creado }`; un solo uso; 8 caracteres sin 0/O/1/I |
| `tok:<token cita>` · `cal:<token calendario>` | → uid |
| `reset:<48 hex>` | → uid, vence en 1 hora, un solo uso |
| `intentos:<x>` | contador de fallos (10 en 15 min bloquea): `e:<correo>`, `o:<correo>`, `inv`, `admin`, `rp:<uid>` |
| `origen` | dirección de la app (para enlaces de correos programados) |
| `migrado`, `mig`, `respaldo:agenda-antes-de-cuentas` | de la migración de la agenda única original (la primera versión no tenía cuentas) |

Datos de cada cuenta, bajo `u:<uid>:`:

| Clave | Contenido |
|---|---|
| `agenda` | `{ rev, config, citas[] }` (`rev` evita sobrescribir entre dispositivos: 409) |
| `foto:<token>:<id>` | foto de una cita; **vence (expiración KV) 30 días después de la fecha de la cita** |
| `fsol:<solId>:<id>` | foto de una solicitud; vence a los 30 días; al agendar pasa a `foto:` |
| `ubic:<token>` · `sol:<id>` · `caltoken` | ubicación de la clienta · solicitud pendiente · token del calendario |
| `rec:d:<fecha>` · `rec:w:<lunes>` | marcas de recordatorio ya enviado (vencen a los 3 días) |
| `limpiar` | tokens pendientes al vaciar la cuenta (temporal) |

`config`: `negocio`, `intervalo` (15/30/60), `horario` {0..6: {abierto, desde, hasta}} (0 = domingo), `servicios[] {id, nombre, precio, duracion}`, `plantilla` (WhatsApp: {nombre} {servicio} {fecha} {hora} {enlace}), `solicitudesActivas`, `perfil {titulo, subtitulo, telefono, instagram, zona, color, colorTexto, fondo, tarjeta, letras, acento, foto}`, `recordatorios {diario, minutosAntes, semanal, horaSemanal}`.
`cita`: `id, token (24 hex), nombre, telefono, servicioId, servicio, fecha (AAAA-MM-DD), hora (HH:MM), duracion, precio, estado (pendiente|realizada|cancelada), notas, aDomicilio, domicilio`.
En el navegador: `agenda_sesion`, `agenda_modo`, `agenda_vistas` (fotos ya vistas), `agenda_vista` (día/semana/mes), `agenda_admin_codigos`; `sessionStorage agenda_admin`, `agenda_admin_tab`.

## 5. API (todo en `functions/api/[[path]].js`)

- **Sin sesión**: `POST /api/auth/registro {codigo,email,clave,negocio,enlace}` · `login` · `olvido` · `restablecer` (devuelven `{sesion, cuenta}`).
- **Con sesión** (`Authorization: Bearer`): `POST /api/auth/salir` · `GET /api/cuenta` · `PUT /api/cuenta/enlace` · `POST /api/cuenta/clave|correo|vaciar|recordatorio-prueba` · `GET|PUT /api/data` (el GET trae cuenta, fotos, ubicaciones, solicitudes, `correoActivo`) · fotos · solicitudes (`convertir`) · ubicación · calendario.
- **Público**: `GET /api/cita/:token` (+ `/fotos`, `/ubicacion`, `/ics`) · `GET /api/publico/:enlace` · `POST /api/solicitud/:enlace` · `GET /api/feed/:caltoken.ics`. Cuentas suspendidas responden 404. Nunca se expone teléfono, domicilio, precio ni datos de otras citas.
- **Administradora** (`x-clave`): `GET /api/admin/estado[?codigos=A,B]` · `POST|DELETE /api/admin/invitaciones` · `POST /api/admin/usuarios/:uid/estado|correo|reset|borrar` · `POST /api/admin/migrar` · `POST /api/admin/borrar-antes`. Borrar y migrar van **por tandas** (el cliente repite con pausa de 1,5 s mientras `pendiente:true`).

## 6. Funciones

- **Panel**: calendario Día/Semana/Mes (al tocar un día en Mes/Semana se abre la página del día con ✕ Cerrar); citas con servicio, horario, aviso de traslape y de fuera de horario, A domicilio + dirección, estados, notas; botón de WhatsApp (`whatsapp://send`, abre la app); fotos y ubicación de la clienta; Solicitudes (Agendar por opción: pasa datos, fotos y ubicación a la cita); Servicios; Ajustes (apariencia, ayuda, negocio, banner y colores, horario, recordatorios, mensaje de WhatsApp, calendario sincronizado, respaldo JSON sin fotos, borrar citas y fotos, tu cuenta).
- **Ocupación por día** (solo en el panel, calculada en `ocupacion(fecha)` de `app.js`, sin tocar el servidor): minutos con citas ÷ minutos del horario de ese día; excluye canceladas, recorta lo que queda fuera del horario, cuenta una sola vez los traslapes y cuenta las realizadas. Días cerrados o sin citas válidas no muestran porcentaje (la página del día muestra 0% si está abierto). Se ve en cada día del Mes (porcentaje + barrita), en el encabezado de cada día de la Semana ("2 citas · 38%") y arriba de la página del Día. Nancy la pidió al final; no se agregó un promedio mensual ni se incluye en los correos de recordatorio (ideas posibles).
- **Calendario sincronizado**: enlace de suscripción secreto (`webcal://`, Google, Outlook) con citas desde 60 días atrás, sin canceladas; la clienta tiene su `.ics` con alarma 1 h antes.
- **Colores** (por defecto SIN color, grises; iguales en `banner.js TEMA_DEFECTO`, `perfilPublico()` y `:root` de `styles.css`: banner `#f2f2f2`/letras `#222`, fondo `#f7f7f7`, recuadros `#fff`, letras `#222`, botones `#333`; si se cambia un default, cambiar los tres). Seis colores independientes; las páginas de clientas usan los seis (`aplicarTema`); el panel usa el banner en su barra superior (`pintarCabecera`) y "Botones" como acento (`aplicarAcentoPanel`); fondo/recuadros/letras del panel siguen el modo claro/oscuro. Las variables `--rosa*` significan "acento" (nombre heredado). Colores de estado fijos: verde = realizada/WhatsApp, rojo = eliminar, amarillo = nuevo.
- **Modo claro/oscuro/automático**: por dispositivo, solo en panel/admin/guía. Los colores del panel son variables (`--superficie`, `--superficie-2/3`, `--campo`, `--campo-texto`, `--apagado`, `--verde-bg`, `--verde-borde`): **si se agrega una, definirla también en el bloque `html[data-modo="oscuro"]`**.
- **Recordatorios por correo**: cron cada 10 min → `recordatorios(env)`. (1) Resumen del día `minutosAntes` (60) antes de la PRIMERA cita; (2) resumen de la semana los lunes a `horaSemanal` (07:00). Solo si hay citas (sin canceladas); marcas `rec:d:`/`rec:w:` evitan repetidos; si Resend falla se reintenta a los 10 min; no se manda si la primera cita ya empezó. Por cuenta, todo activo por defecto; botón de prueba en Ajustes.
- **Guía de usuarias**: `GUIA_USUARIOS.md` → `tools/generar-ayuda.py` → `public/ayuda.html`; enlazada desde la pantalla de entrada y desde Ajustes > Ayuda. **Al cambiar un texto de la interfaz, actualizar la guía y regenerar**; `pruebas/guia-dom.mjs` avisa si se desfasan.

## 7. Reglas críticas al tocar la API (aprendidas en producción)

1. **El KV real no es un Map.** Solo admite **1 escritura por segundo por clave** (429); las listas pueden mostrar claves ya borradas **y tardan hasta ~1 min en mostrar claves nuevas**. Por eso: `escribirConReintento()` al guardar la agenda, `borrarClaves()` tolerante, nunca escribir y borrar la misma clave en una llamada, `fallo()` ignora el 429, y los clientes hacen pausa de 1,5 s entre tandas (máx. 60). **Lo que el usuario acaba de crear debe mostrarse desde la respuesta del servidor, no volviendo a listar** (ejemplo: los códigos de invitación nuevos se piden aparte con `estado?codigos=`). Casos aceptados sin cubrir: una cuenta, solicitud o foto nueva puede tardar hasta un minuto en verse en su lista. Todo cambio que escriba o borre claves en bucle debe pasar `pruebas/kv-real.mjs`.
2. **Un índice no prueba que algo esté ocupado.** `email:` y `slug:` pueden quedar huérfanos (borrado a medias): usar `indiceOcupado()`, que verifica que la cuenta exista, no esté en `borrando` y siga usando ese valor. El login exige `u.email === email`. Borrar quita al final los índices actuales; no se puede cambiar el correo de una cuenta en `borrando`.
3. **Todo dato de cuenta va bajo `u:<uid>:`** con `almacen(env, prefijo)`; las rutas con sesión usan el `kv` de `usuarioDeSesion`. Lo público resuelve la cuenta por `tok:`/`slug:`/`cal:`.
4. Operaciones largas (borrar, migrar, vaciar) **por tandas** (límite de ~1.000 operaciones por solicitud).
5. Fotos nuevas siempre con `opcVence(venceFoto(fecha))`.
6. Textos de clientas en HTML/correos siempre escapados (`esc()`); el banner se pinta con nodos DOM, no `innerHTML`.
7. Campos nuevos de cita: `abrirCita` (cargar), submit (`datos`), tarjeta (`pintarDia`) y, si aplica, el feed `.ics` y los correos.

## 8. Operación (lo que hace la administradora)

- **Dar de alta a alguien**: `/admin.html` > Invitaciones > Crear código > "Copiar mensaje para WhatsApp". Quien recibe el código entra a la app > Crear cuenta. (La cuenta nueva puede tardar ~1 min en verse en la lista.)
- **Correo mal escrito**: Cuentas > Cambiar correo (o la persona, en Ajustes > Tu cuenta). Mejor que borrar.
- **Olvidó su contraseña y no llega el correo**: Cuentas > "Enlace para contraseña nueva" (vence en 1 h).
- **Suspender / activar / borrar** cuenta: botones en la lista; borrar pide escribir `BORRAR` y no se puede deshacer.
- **Datos de antes** (primera versión sin cuentas): pestaña Datos de antes (si hay): pasarlos a una cuenta o borrarlos.
- Si hay que reiniciar a cero una cuenta de prueba: la persona usa Ajustes > Borrar citas y fotos (conserva servicios y banner).

## 9. Estado de verificación

**Confirmado por Nancy en producción** (ella lo reportó o lo usó): entrar a `/admin.html` y crear códigos de invitación (después del arreglo, el código se ve al crearlo); crear cuenta con código; cambiar correo; borrar una cuenta y volver a crearla con el correo correcto; **el correo de prueba de recordatorios llegó**; con la primera versión (antes de las cuentas): agendar una cita, recibir el mensaje de WhatsApp con el enlace y subir fotos desde el enlace de la clienta.

**Los colores quedaron bien** (Nancy lo confirmó al final de la sesión: tema por defecto en grises y colores personalizables).

**Sin confirmar por ella**: que vio las fotos en el panel (botón 📷 Fotos); el modo oscuro y las pestañas de administración (no llegó ninguna captura; yo tampoco pude verlos).

**Probado solo en simulación** (jsdom y KV simulado; el navegador Playwright del sandbox quedó bloqueado, **nunca vi capturas del tema gris ni del modo oscuro** (Nancy confirmó después que los colores se ven bien)): diseño visual de esas dos cosas, `kv-real.mjs`, cálculo de recordatorios con reloj simulado.

**Sin probar todavía en la vida real**:
1. El **aviso automático del cron** (día y lunes): crear una cita de hoy a ≥ 1 h 10 min y esperar el correo; revisar en Cloudflare que el cron esté en Trigger Events.
2. En celular real: GPS de la clienta, archivo `.ics` en iPhone, suscripción en Google/iPhone, instalar la web app en iPhone, `whatsapp://` en iPhone/Desktop, selector de fecha en iPhone, banner con foto.
3. El vencimiento real de fotos (30 días) y el límite de Resend (100 correos/día gratis).

## 10. Pruebas (todas deben pasar antes de subir)

```
cd agenda-citas
cp "functions/api/[[path]].js" pruebas/api.mjs                 # copia local (gitignored)
node pruebas/cuentas.mjs         # 118: cuentas, aislamiento, borrados, migración, índices huérfanos, colores por defecto
node pruebas/recordatorios.mjs   # 34: reloj simulado + Resend de mentira
node pruebas/kv-real.mjs         # KV con límites reales (~1,5 min): vaciar, borrar, guardar seguido, códigos nuevos
node pruebas/*-dom.mjs           # pantallas con jsdom: borrado, ver-clave, cabecera, modo, neutro, admin-tabs, correo,
                                 #   recordatorios, invitacion, guia, ocupacion
python3 tools/generar-ayuda.py --check
```
- Node solo con `bash -lc 'node ...'`. Validar con `node --check`.
- jsdom no está en el repo: `npm install jsdom@24` en una carpeta temporal y enlazar `pruebas/node_modules` hacia ella (está en `.gitignore`).
- `pruebas/cuentas.mjs` usa un KV ideal: **no detecta** los límites reales del KV; para eso está `kv-real.mjs`.
- Wrangler: `bash -lc 'source /root/.nvm/nvm.sh; export XDG_CONFIG_HOME=/tmp/wc; npx --yes wrangler@4 deploy --dry-run --outdir /tmp/wd'`.
- Si el navegador Playwright dice "Browser is already in use", no hay cómo liberarlo desde el chat: usar jsdom. Si funciona, las capturas van en `/projects/sandbox/.kiro/artifacts/screenshots/`; hay que incrustar el HTML en el script, envolver `app.js` en una función (Playwright define `$`), simular `localStorage`/`fetch` y reemplazar `confirm/prompt/alert` (si no, traban la herramienta).
- El token del sandbox no puede crear repos (403); el repo ya existe y se empuja con `git push origin main`.

## 11. Pendientes e ideas (nada comprometido)

- **Verificar lo de la sección 9** (sobre todo el cron real y los celulares).
- **Avisar por correo a la profesional cuando llega una solicitud nueva** (hoy tiene que entrar a mirar). Es lo siguiente más útil y casi no cuesta: reutiliza Resend.
- **Página del salón** con los servicios de todas las profesionales (Nancy: "luego").
- **Aviso de privacidad / términos** para las profesionales (guardan datos de sus clientas en la cuenta de Nancy).
- Notificaciones push en el celular en vez de (o además del) correo: requiere app instalada, service worker y claves VAPID; mucho más trabajo.
- Si el espacio de fotos crece: pasar a Cloudflare R2 (ver COSTOS.md). Resend gratis = 100 correos/día: los lunes, con más de ~50 cuentas, podría quedarse corto (plan Pro).
- Ideas sin respuesta: sección "Fotos nuevas" en la pantalla principal; `{domicilio}` en la plantilla de WhatsApp.
- `PUT /api/data` acepta hasta 300 citas nuevas por vez (importar respaldos grandes en partes).

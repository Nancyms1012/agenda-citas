# Agenda de Citas

App para agendar citas de personas que brindan servicios (uñas, pestañas, pelo, etc.). Varias profesionales, **cada una con su cuenta y sus datos separados**. Las cuentas se crean con un **código de invitación** que da la administradora en `/admin.html`. Interfaz en español.

Detalle técnico en `HANDOFF.md`; costos en `COSTOS.md`.

## Qué hace

**Panel de cada profesional** (`/`, con correo y contraseña)
- Calendario mensual con el número de citas por día, días sin atención en gris y marca 📷 cuando una clienta subió fotos nuevas.
- Citas: nombre, teléfono, domicilio (opcional, con enlace a Google Maps), servicio, fecha, hora, duración, precio, notas y estado (pendiente, realizada, cancelada). Avisa si dos citas se traslapan o si caen fuera del horario.
- Servicios editables (nombre, precio en ₡, minutos).
- Horario configurable por día (abierto/cerrado, apertura y cierre) e intervalo entre horas (15, 30 o 60 min).
- Botón de WhatsApp con mensaje listo (plantilla editable) que incluye el enlace para subir fotos.
- Recordatorios por correo: resumen del día 1 hora antes de la primera cita y resumen de la semana los lunes (configurable en Ajustes; requiere RESEND_API_KEY).
- Respaldo en JSON (citas, servicios y ajustes; sin fotos).
- Check "A domicilio": muestra el campo de dirección y habilita en el enlace de la clienta la sección para enviar su ubicación.
- Sincronizar calendario (Ajustes): enlace de suscripción secreto `/api/feed/<token>.ics` para iPhone, Google Calendar u Outlook. Se regenera desde Ajustes si se filtra. Incluye citas desde 60 días atrás, sin canceladas.

**Página para pedir cita** (`/<enlace>` de cada profesional, pública)
- Banner personalizable (nombre de quien atiende, descripción, teléfono, Instagram, zona, color y foto).
- La clienta propone hasta 3 fechas y horas; solo ve horas libres. La solicitud aparece en la pestaña Solicitudes, donde se agenda con un toque.
- También puede mandar fotos de referencia (máx 5) y, si es a domicilio, dirección y ubicación (GPS, Waze o Maps). Al agendar, todo pasa a la cita.
- Colores de la página configurables en Ajustes (banner, fondo, recuadros, letras y botones).

**Web app**: en iPhone, abrir el panel en Safari > Compartir > Agregar a pantalla de inicio.

**Página de la clienta** (`/c.html?t=<token>`)
- Cada cita tiene un enlace único e imposible de adivinar (24 caracteres hexadecimales).
- La clienta ve su servicio, fecha y hora, y sube hasta 8 fotos de diseños con un comentario. Las fotos se reducen en el celular (1280 px, JPEG) antes de enviarse.
- Si la cita es a domicilio, envía su ubicación: GPS del celular o enlace de Waze / Google Maps (solo se aceptan esos dominios), más señas.
- "Agregar a mi calendario": Google Calendar o archivo .ics (`/api/cita/<token>/ics`, con recordatorio 1 hora antes).
- No ve el teléfono ni datos de otras clientas.

## Estructura

```
public/                    sitio estático (assets del Worker)
  index.html, app.js       panel de la prestadora
  c.html, c.js             página de la clienta
  styles.css, _headers
functions/api/[[path]].js  lógica de la API (usa Workers KV)
worker.js                  entrada del Worker: enruta /api/* a la lógica
wrangler.toml              Worker + assets + binding AGENDA_KV
```

Datos en KV: `agenda` (config + citas, con campo `rev` para evitar sobrescrituras entre dispositivos) y `foto:<token>:<id>` (una entrada por foto).

## Despliegue (Cloudflare Worker con assets, conectado a GitHub)

El proyecto se despliega como Worker (igual que Horas Extra). Cada `git push` a `main` redespliega solo con `wrangler deploy`.

- El KV `AGENDA_KV` está declarado en `wrangler.toml` con el ID del namespace (no se enlaza a mano en el panel, porque un despliegue borraría ese enlace).
- Secreto `CLAVE_EDICION`: panel de Cloudflare > Workers & Pages > `agenda-citas` > Settings > Variables and Secrets > Add (tipo Secret). Es la clave de la prestadora; usar una larga.
- Tras cambiar archivos de `public/`, subir el número `?v=N` en `index.html` y `c.html`.

## Notas

- Las horas de calendario usan la zona America/Costa_Rica (UTC-6) fija en la API.

## Notas de seguridad

- La API privada exige el header `x-clave`; la clave se guarda en el navegador de la prestadora (localStorage) después de iniciar sesión.
- La API pública solo acepta JPEG hasta ~650 KB por foto, máximo 8 fotos por cita, y solo para citas existentes y no canceladas.
- Las fotos se muestran solo en el panel protegido. El enlace de la clienta no permite verlas ni borrarlas.
- No hay límite de intentos de clave: usar una clave larga.

## Pendientes posibles

- Que las clientas reserven solas desde un enlace público.
- Recordatorios automáticos (hoy el recordatorio es un botón de WhatsApp manual).
- Borrar fotos de citas viejas automáticamente.

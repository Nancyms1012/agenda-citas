# Agenda de Citas

App web para agendar citas de personas que brindan servicios (uñas, pestañas, pelo, cejas…). Varias profesionales, **cada una con su cuenta y sus datos separados**. Las cuentas se crean con un **código de invitación** que da la administradora en `/admin.html`. Interfaz en español.

| Documento | Para quién |
|---|---|
| [`GUIA_USUARIOS.md`](GUIA_USUARIOS.md) (y `/ayuda.html` dentro de la app) | las profesionales que usan la agenda |
| [`HANDOFF.md`](HANDOFF.md) | quien continúe el desarrollo: arquitectura, datos, API, reglas, estado y pendientes |
| [`COSTOS.md`](COSTOS.md) | costos estimados de Cloudflare y Resend |
| [`.kiro/steering/agenda-citas.md`](.kiro/steering/agenda-citas.md) | contexto y preferencias para trabajar con el asistente |
| [`pruebas/README.md`](pruebas/README.md) | cómo correr las pruebas |

## Qué hace

**Panel de cada profesional** (`/`, con correo y contraseña)
- Calendario Día / Semana / Mes, con citas, estados, aviso de traslape y de fuera de horario, y servicio a domicilio.
- Solicitudes de las clientas: las agenda con un toque (datos, fotos y ubicación pasan a la cita).
- Servicios, horario por día, banner y colores propios, modo claro/oscuro, WhatsApp con mensaje editable.
- Recordatorios por correo (resumen del día antes de la primera cita y resumen de la semana los lunes).
- Calendario sincronizable (iPhone, Google, Outlook), respaldo en JSON, web app para el celular.

**Página para pedir cita** (`/<enlace>` de cada profesional): la clienta propone hasta 3 fechas y horas (solo ve horas libres), manda fotos de referencia y, si es a domicilio, su dirección y ubicación.

**Página de cada cita** (`/c.html?t=<token>`): la clienta ve su cita, sube fotos, manda su ubicación y la agrega a su calendario. Nunca ve datos de otras clientas.

**Administración** (`/admin.html`, clave de administradora): crear códigos de invitación, ver/suspender/borrar cuentas, cambiar correos, generar enlaces de contraseña nueva.

Por defecto la app **no tiene color** (grises): cada persona elige los suyos.

## Cómo está armada

Cloudflare Worker con archivos estáticos (`public/`) y una API (`functions/api/[[path]].js`) sobre Workers KV. Un cron cada 10 minutos manda los recordatorios con Resend. Cada `git push` a `main` redespliega solo.

```
wrangler.toml   Worker + assets + KV AGENDA_KV + cron
worker.js       enrutador (API, enlaces cortos, cron)
public/         panel, administración, páginas públicas, guía
functions/api/  toda la lógica del servidor
pruebas/        suites de pruebas
tools/          generador de la guía (ayuda.html)
```

## Configuración en Cloudflare

Settings > Variables and Secrets (tipo **Secret**):
- `CLAVE_EDICION`: clave de la administradora (entra a `/admin.html`). Usar una larga.
- `RESEND_API_KEY`: para los recordatorios y "¿Olvidaste tu contraseña?" (dominio de envío verificado en Resend).

El KV se declara en `wrangler.toml` (no se enlaza a mano en el panel).

## Seguridad en pocas líneas

- Contraseñas guardadas como hash (PBKDF2); 10 intentos fallidos bloquean 15 minutos.
- Cada cuenta solo lee sus datos; las páginas públicas nunca muestran teléfonos, direcciones, precios ni datos de otras citas.
- Los enlaces de cita y de calendario son secretos largos e imposibles de adivinar.
- Las fotos solo se ven en el panel de su dueña y se borran solas 30 días después de la cita.
- Todo texto que escriben las clientas se escapa antes de mostrarse.

## Pendientes

Ver `HANDOFF.md`, sección 11.

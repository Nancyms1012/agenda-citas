# Agenda de Citas

App para agendar citas de una manicurista (o cualquier persona que brinde servicios). Interfaz en español.

## Qué hace

**Panel de la prestadora** (`/`, protegido con clave)
- Calendario mensual con el número de citas por día, días sin atención en gris y marca 📷 cuando una clienta subió fotos nuevas.
- Citas: nombre, teléfono, servicio, fecha, hora, duración, precio, notas y estado (pendiente, realizada, cancelada). Avisa si dos citas se traslapan o si caen fuera del horario.
- Servicios editables (nombre, precio en ₡, minutos).
- Horario configurable por día (abierto/cerrado, apertura y cierre) e intervalo entre horas (15, 30 o 60 min).
- Botón de WhatsApp con mensaje listo (plantilla editable) que incluye el enlace para subir fotos.
- Respaldo en JSON (citas, servicios y ajustes; sin fotos).

**Página de la clienta** (`/c.html?t=<token>`)
- Cada cita tiene un enlace único e imposible de adivinar (24 caracteres hexadecimales).
- La clienta ve su servicio, fecha y hora, y sube hasta 8 fotos de diseños con un comentario. Las fotos se reducen en el celular (1280 px, JPEG) antes de enviarse.
- No ve el teléfono ni datos de otras clientas.

## Estructura

```
public/            sitio estático (output de Cloudflare Pages)
  index.html, app.js      panel de la prestadora
  c.html, c.js            página de la clienta
  styles.css, _headers
functions/api/[[path]].js API (Pages Functions + Workers KV)
```

Datos en KV: `agenda` (config + citas, con campo `rev` para evitar sobrescrituras entre dispositivos) y `foto:<token>:<id>` (una entrada por foto).

## Despliegue en Cloudflare Pages

1. Cloudflare > Workers & Pages > Create > Pages > conectar el repo `Nancyms1012/agenda-citas`, rama `main`.
2. Framework preset: **None**. Build command: vacío. **Build output directory: `public`**.
3. Después del primer deploy, en el proyecto: **Settings > Bindings > Add > KV namespace**
   - Variable name: `AGENDA_KV`, y elegir (o crear) un namespace, por ejemplo `agenda-citas`.
4. **Settings > Variables and Secrets > Add**: secreto `CLAVE_EDICION` con la clave que usará la prestadora (larga, no una palabra común).
5. Volver a desplegar (Deployments > Retry deployment) para que tome el binding y el secreto.

Cada `git push` a `main` redespliega solo. Tras cambiar archivos de `public/`, subir el número `?v=N` en `index.html` y `c.html`.

## Notas de seguridad

- La API privada exige el header `x-clave`; la clave se guarda en el navegador de la prestadora (localStorage) después de iniciar sesión.
- La API pública solo acepta JPEG hasta ~650 KB por foto, máximo 8 fotos por cita, y solo para citas existentes y no canceladas.
- Las fotos se muestran solo en el panel protegido. El enlace de la clienta no permite verlas ni borrarlas.
- No hay límite de intentos de clave: usar una clave larga.

## Pendientes posibles

- Que las clientas reserven solas desde un enlace público.
- Recordatorios automáticos (hoy el recordatorio es un botón de WhatsApp manual).
- Borrar fotos de citas viejas automáticamente.

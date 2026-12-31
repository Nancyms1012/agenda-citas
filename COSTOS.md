# Costos estimados (dic 2026)

Precios oficiales consultados el 26 dic 2026:
- Cloudflare Workers plan pagado: **$5/mes por cuenta** (Nancy ya lo paga y lo comparte con sus otras apps). Incluye 10 millones de solicitudes al Worker por mes; los archivos estáticos (páginas, íconos) son gratis e ilimitados.
- Workers KV (incluido en ese plan): 10 M lecturas, 1 M escrituras, 1 M borrados, 1 M listados y **1 GB guardado** por mes. Extra: $0,50 por millón de lecturas, $5 por millón de escrituras/borrados/listados, **$0,50 por GB al mes**.
- Resend gratis: 3.000 correos al mes (100 por día). Solo se usa para recuperar contraseña.

Fuentes: developers.cloudflare.com/workers/platform/pricing, developers.cloudflare.com/kv/platform/pricing, resend.com/pricing.

## Uso estimado por profesional al mes

Supuestos: 150 citas, 75 solicitudes, panel abierto ~20 veces por día, 2 fotos por cita de ~300 KB.

| Recurso | Uso aprox. | Incluido en el plan |
|---|---|---|
| Lecturas KV | ~20.000 | 10.000.000 |
| Escrituras KV | ~1.000 | 1.000.000 |
| Listados KV | ~3.000 | 1.000.000 |
| Espacio (fotos) | ~0,15 GB | 1 GB (compartido con las otras apps de la cuenta) |
| Solicitudes al Worker | ~3.000 | 10.000.000 |

Las fotos se borran solas 30 días después de la cita, así que el espacio no crece sin límite: cada foto vive unas 6 semanas (desde que se sube hasta 30 días después de la cita).

**Lo único que puede costar extra es el espacio de las fotos.** Lecturas, escrituras y solicitudes quedan muy por debajo de lo incluido.

## Costo total aproximado

| Profesionales | Espacio | Costo mensual |
|---|---|---|
| 1 a 6 | hasta ~1 GB | **$5** (lo que ya se paga) |
| 20 | ~3 GB | ~$6 |
| 50 | ~7,5 GB | ~$8,25 |
| 50, con muchas fotos (5 por cita, 500 KB) | ~30 GB | ~$20 |

Notas:
- El 1 GB incluido es para toda la cuenta de Cloudflare: lo comparten AGENDA_KV, CHECKIN_KV, COMISARIO_KV, estudio-kv y participantes. Revisar en Cloudflare > Storage & Databases > KV cuánto ocupa cada uno.
- Si el espacio llega a costar, se pueden pasar las fotos a **Cloudflare R2** ($0,0185 por GB al mes y 10 GB gratis): con 50 profesionales las fotos costarían centavos. Requiere crear un bucket R2 y cambiar la API.
- Conviene poner una **alerta de gasto** en Cloudflare (Billing > Notifications) para enterarse si algo se dispara.
- Dominio propio (opcional): unos $10 al año.

## Recordatorios por correo y cron (agregado después)

- **Cron cada 10 minutos**: unas 145 vueltas al día. Cada vuelta hace 1 listado de cuentas y 2 lecturas por cuenta (la cuenta y su agenda). Con 50 cuentas son unas 15.000 operaciones al día (~440.000 al mes), muy por debajo de los 10 millones de lecturas y 1 millón de listados que incluye el plan de $5. No cuesta extra.
- **Correos (Resend, plan gratis: 100 por día y 3.000 al mes)**: una profesional manda unos 30 al mes (un resumen por día de atención más 4 de lunes). Con 50 profesionales son ~1.500 al mes: alcanza. **Ojo con los lunes**: ese día se juntan el resumen semanal y el diario de todas, así que con más de ~50 cuentas activas se podrían pasar de 100 correos en un día; en ese caso hay que pasar a Resend Pro ($20 al mes, sin límite diario).
- Resend también se usa para "¿Olvidaste tu contraseña?" (pocos correos).

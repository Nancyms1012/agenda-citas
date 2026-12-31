# Pruebas

Todas deben pasar antes de subir cambios. Lista completa y comandos en `HANDOFF.md`, sección 10.

```
cp "functions/api/[[path]].js" pruebas/api.mjs      # copia local de la API (está en .gitignore)
bash -lc 'node pruebas/cuentas.mjs'                  # API con KV ideal
bash -lc 'node pruebas/recordatorios.mjs'            # reloj simulado y Resend de mentira
bash -lc 'node pruebas/kv-real.mjs'                  # KV con límites reales (~1,5 min)
bash -lc 'node pruebas/<nombre>-dom.mjs'             # pantallas con jsdom
python3 tools/generar-ayuda.py --check               # la guía de la app coincide con GUIA_USUARIOS.md
```

| Archivo | Qué prueba |
|---|---|
| `cuentas.mjs` (118) | registro con invitación, entrada, bloqueo de intentos, aislamiento entre cuentas, migración, páginas públicas, solicitudes, fotos que vencen, recuperar contraseña, suspender y borrar, cambiar correo, índices huérfanos, colores por defecto en grises |
| `recordatorios.mjs` (34) | resumen del día y de la semana: horas, repetidos, cuentas apagadas o suspendidas, texto escapado, reintentos, correo de prueba |
| `kv-real.mjs` | KV que imita los límites reales: 1 escritura por segundo por clave, listas atrasadas, claves nuevas que tardan en listarse. Vaciar, borrar, guardar seguido, códigos de invitación |
| `neutro-dom.mjs`, `modo-dom.mjs`, `cabecera-dom.mjs` | colores por defecto en grises, modo claro/oscuro/automático, barra superior y acento del panel |
| `ver-clave-dom.mjs`, `borrado-dom.mjs`, `correo-dom.mjs` | botón Ver/Ocultar contraseña, botones de borrado, cambiar correo y borrar cuenta |
| `admin-tabs-dom.mjs`, `invitacion-dom.mjs` | pestañas de administración y código de invitación recién creado |
| `recordatorios-dom.mjs` | tarjeta de recordatorios en Ajustes y correo de prueba |
| `ocupacion-dom.mjs` | porcentaje de ocupación por día: traslapes, canceladas, fuera de horario, días cerrados; en Mes, Semana y Día |
| `guia-dom.mjs` | la guía de usuarias coincide con la app (botones, secciones y límites) |

**jsdom** no está en el repo: en una carpeta temporal `npm install jsdom@24` y crear el enlace `pruebas/node_modules` hacia ella (también está en `.gitignore`).
`cuentas.mjs` usa un KV ideal que **no** detecta los límites reales de Cloudflare; para eso existe `kv-real.mjs`.

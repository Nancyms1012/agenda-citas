# Pruebas de la API

`cuentas.mjs` prueba la API completa con un KV simulado (con vencimientos): registro con invitación,
entrada, bloqueo de intentos, aislamiento entre cuentas, migración de los datos de antes, páginas públicas,
solicitudes, vencimiento de fotos (30 días después de la cita), recuperar contraseña, suspender y borrar.

```
cp "functions/api/[[path]].js" pruebas/api.mjs
bash -lc 'node pruebas/cuentas.mjs'
```
Debe imprimir solo líneas `ok`.

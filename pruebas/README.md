# Pruebas de la API

`cuentas.mjs` prueba la API completa con un KV simulado (con vencimientos): registro con invitación,
entrada, bloqueo de intentos, aislamiento entre cuentas, migración de los datos de antes, páginas públicas,
solicitudes, vencimiento de fotos (30 días después de la cita), recuperar contraseña, suspender y borrar.

```
cp "functions/api/[[path]].js" pruebas/api.mjs
bash -lc 'node pruebas/cuentas.mjs'
```
Debe imprimir solo líneas `ok`.

`borrado-dom.mjs` prueba con jsdom los botones "Borrar todas las citas y fotos" (Ajustes) y "Borrar datos de antes" (admin).
Necesita `jsdom` (`npm install jsdom@24` en una carpeta temporal; no se instala en el repo).
`cuentas.mjs` ahora tiene 90 pruebas.

`neutro-dom.mjs`, `modo-dom.mjs`, `cabecera-dom.mjs`, `ver-clave-dom.mjs`, `borrado-dom.mjs` usan jsdom: ejecutar con `node_modules` de jsdom a mano (en el sandbox: enlace simbólico `pruebas/node_modules` hacia una carpeta temporal con `npm install jsdom@24`; está en .gitignore).
`cuentas.mjs` ahora tiene 92 pruebas.

`kv-real.mjs`: KV que imita los límites reales (1 escritura/s por clave, listas desactualizadas). Tarda ~1,5 min. `correo-dom.mjs`: cambiar correo y borrar cuenta en pantalla. `cuentas.mjs`: 118 pruebas (incluye índices huérfanos).
`invitacion-dom.mjs`: el código de invitación recién creado se ve al instante aunque la lista de KV tarde.

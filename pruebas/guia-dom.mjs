// La guía de usuarias (GUIA_USUARIOS.md y public/ayuda.html) debe coincidir con la app real:
// cada botón o sección que nombra tiene que existir en la interfaz. Si se cambia un texto de la app, esta prueba avisa.
import { JSDOM } from 'jsdom';
import { spawnSync } from 'child_process';
import fs from 'fs';
const raiz=new URL('../', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const guia=fs.readFileSync(raiz+'GUIA_USUARIOS.md','utf8');
const ayuda=fs.readFileSync(raiz+'public/ayuda.html','utf8');
const panel=fs.readFileSync(raiz+'public/index.html','utf8')+'\n'+fs.readFileSync(raiz+'public/app.js','utf8');
const solicitud=fs.readFileSync(raiz+'public/s.html','utf8')+fs.readFileSync(raiz+'public/s.js','utf8');
const cita=fs.readFileSync(raiz+'public/c.html','utf8')+fs.readFileSync(raiz+'public/c.js','utf8');
// 1) ayuda.html generada a partir de la guía
const r=spawnSync('python3',[raiz+'tools/generar-ayuda.py','--check'],{encoding:'utf8'});
ok(r.status===0,'public/ayuda.html está al día con GUIA_USUARIOS.md ('+(r.stdout+r.stderr).trim()+')');
// 2) estructura de la página
const dom=new JSDOM(ayuda); const d=dom.window.document;
const secciones=[...d.querySelectorAll('section.guia')];
ok(secciones.length>=12,'la página tiene las secciones de la guía ('+secciones.length+')');
const enlaces=[...d.querySelectorAll('ol.toc a')].map(a=>a.getAttribute('href').slice(1));
ok(enlaces.length===secciones.length&&enlaces.every(id=>d.getElementById(id)),'cada entrada del contenido apunta a una sección que existe');
ok(new Set(secciones.map(s=>s.id)).size===secciones.length,'no hay secciones con el mismo ancla');
ok(!!d.querySelector('script[src^="modo.js"]')&&!!d.querySelector('link[href^="styles.css"]'),'usa los estilos y el modo claro/oscuro de la app');
ok(!/<script>[^<]*<\/script>/.test(ayuda.replace(/<script>document\.getElementById\('dir'\)[^<]*<\/script>/,''))&&!/onerror|javascript:/i.test(ayuda),'sin scripts ajenos ni código raro en el contenido');
// 3) la app enlaza a la guía
ok(/href="ayuda\.html"[^>]*>¿Cómo funciona\? Guía de uso/.test(panel),'la pantalla de entrada enlaza a la guía');
ok(/<h2>Ayuda<\/h2>[\s\S]{0,300}href="ayuda\.html"/.test(panel),'Ajustes tiene la tarjeta Ayuda con el enlace');
// 4) los nombres que cita la guía existen en la interfaz
const enPanel=['Crear cuenta','Cerrar sesión','Tu cuenta','Cambiar correo','Cambiar contraseña','Apariencia del panel','Claro','Oscuro','Automático','Negocio','Página pública y banner','Recibir solicitudes de cita por el enlace','Horario de atención','Intervalo entre horas disponibles','Recordatorios por correo','Enviarme un correo de prueba','Mensaje de WhatsApp','Sincronizar con tu calendario','Mostrar enlace de suscripción','iPhone / Mac','Google Calendar','Generar enlace nuevo','Respaldo','Exportar respaldo','Importar respaldo','Borrar citas y fotos','Restablecer colores','Páginas claras','Páginas oscuras','Calendario','Solicitudes','Servicios','Ajustes','+ Nueva cita','+ Agregar servicio','Copiar enlace','Ver la página','Actualizar','A domicilio','Agendar','Descartar','Cancelada','Realizada','Editar','Eliminar','Enviar por WhatsApp','Mensaje de WhatsApp','Día','Semana','Mes','Guardar','Cerrar','¿Olvidaste tu contraseña?','Guardado ✓','Sin guardar','Servicio','Notas','Ver'];
const faltan=enPanel.filter(t=>!panel.includes(t)); ok(faltan.length===0,'los '+enPanel.length+' textos de la app que cita la guía existen en el panel'+(faltan.length?' — FALTAN: '+faltan.join(' | '):''));
const quedaEnGuia=enPanel.filter(t=>!['Día','Semana','Mes','Ver','Guardar','Cerrar','Servicio','Notas','Editar','Eliminar','Descartar','Agendar','Cancelada','Realizada','A domicilio','Actualizar','Calendario','Solicitudes','Servicios','Ajustes','Negocio','Respaldo','Claro','Oscuro','Automático','Sin guardar','Guardado ✓','Google Calendar'].includes(t));
const noCitados=quedaEnGuia.filter(t=>!guia.includes(t)); ok(noCitados.length===0,'y la guía realmente los menciona'+(noCitados.length?' — NO CITADOS: '+noCitados.join(' | '):''));
ok(panel.includes('Abrir en ${n}')&&panel.includes("'Waze'")&&panel.includes("'Maps'")&&/Abrir en Waze/.test(guia)&&/Abrir en Maps/.test(guia),'los botones "Abrir en Waze" y "Abrir en Maps" existen (se arman con el nombre de la app)');
ok(fs.readFileSync(raiz+'functions/api/[[path]].js','utf8').includes('Los datos cambiaron en otro dispositivo')&&guia.includes('Los datos cambiaron en otro dispositivo'),'el aviso de "datos cambiaron en otro dispositivo" existe en la API y en la guía');
const enSolicitud=['Opciones de fecha','Fotos de referencia','Solicitud enviada','Por ahora no se reciben solicitudes en línea','Usar mi ubicación actual'];
ok(enSolicitud.every(t=>solicitud.includes(t)),'los textos de la página para pedir cita que cita la guía existen');
ok(['Agregar a mi calendario','Tu ubicación','Fotos de referencia'].every(t=>cita.includes(t)),'los textos de la página de la clienta que cita la guía existen');
// 5) datos que da la guía coinciden con los límites reales del código
const api=fs.readFileSync(raiz+'functions/api/[[path]].js','utf8');
ok(/MAX_FOTOS = 8/.test(api)&&/8 fotos de referencia/.test(guia),'límite de fotos por cita: 8 (código y guía)');
ok(/MAX_FOTOS_SOL = 5/.test(api)&&/hasta 5 fotos de referencia/.test(guia),'límite de fotos en la solicitud: 5 (código y guía)');
ok(/MAX_OPCIONES = 3/.test(api)&&/hasta \*\*3 opciones\*\*/.test(guia),'opciones de fecha: 3 (código y guía)');
ok(/DIAS_FOTOS = 30/.test(api)&&/\*\*30 días después de la fecha de la cita\*\*/.test(guia),'las fotos se borran a los 30 días (código y guía)');
ok(/SESION_DIAS = 60/.test(api)&&/dura 60 días/.test(guia),'la sesión dura 60 días (código y guía)');
ok(/>= 10/.test(api)&&/10 veces/.test(guia)&&/15 minutos/.test(guia),'bloqueo de 10 intentos y 15 minutos (código y guía)');
ok(/minutosAntes: min >= 15/.test(api.replace(/\s+/g,' '))||/min >= 15 && min <= 240/.test(api),'los recordatorios admiten minutos configurables');
// 6) la ocupación: la guía la explica y el panel la calcula
ok(/porcentaje de ocupación/.test(guia)&&/¿Cómo se calcula la ocupación\?/.test(guia),'la guía explica la ocupación por día');
ok(/function ocupacion\(fecha\)/.test(panel)&&/class="oc"/.test(panel)&&/Ocupación/.test(panel),'el panel calcula y muestra la ocupación');

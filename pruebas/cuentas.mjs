import { onRequest } from './api.mjs';
const store=new Map(); let ops=0;
const vivo=(k)=>{const e=store.get(k); if(!e) return null; if(e.exp && e.exp*1000<Date.now()){store.delete(k);return null;} return e;};
const KV={get:async k=>{ops++;const e=vivo(k);return e?e.v:null},put:async(k,v,o)=>{ops++;store.set(k,{v,exp:o&&o.expiration?o.expiration:(o&&o.expirationTtl?Math.floor(Date.now()/1000)+o.expirationTtl:null)})},delete:async k=>{ops++;store.delete(k)},
 list:async({prefix,limit=1000})=>{ops++;const ks=[...store.keys()].filter(k=>k.startsWith(prefix)&&vivo(k)).sort();return {keys:ks.slice(0,limit).map(name=>({name})),list_complete:ks.length<=limit,cursor:'x'}}};
const env={AGENDA_KV:KV,CLAVE_EDICION:'admin123'};
const call=async(m,p,b,h={})=>{if(b)h['content-type']='application/json';const r=await onRequest({request:new Request('https://agenda.test'+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),env,params:{path:p.slice(5).split('/')}});const t=await r.text();let j;try{j=JSON.parse(t)}catch{j=t}return [r.status,j]};
const A={'x-clave':'admin123'}; const S=(t)=>({authorization:'Bearer '+t});
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const dia=(n)=>new Date(Date.now()-6*3600000+n*86400000).toISOString().slice(0,10);
const F='data:image/jpeg;base64,/9j/AAAA';
const T1='a1b2c3d4e5f6a1b2c3d4e5f6', T2='b1b2c3d4e5f6a1b2c3d4e5f6', T3='c1b2c3d4e5f6a1b2c3d4e5f6';

// --- datos viejos (una sola agenda, antes de cuentas)
store.set('agenda',{v:JSON.stringify({rev:5,config:{negocio:'Uñas Bellas',servicios:[{id:'s1',nombre:'Manicure',duracion:60}]},citas:[
 {token:T1,nombre:'Lucía',fecha:dia(3),hora:'10:00',duracion:60,estado:'pendiente'},
 {token:T2,nombre:'Vieja',fecha:dia(-40),hora:'10:00',duracion:60,estado:'realizada'}]})});
store.set('foto:'+T1+':1-a',{v:JSON.stringify({data:F})}); store.set('foto:'+T2+':1-b',{v:JSON.stringify({data:F})});
store.set('ubic:'+T1,{v:JSON.stringify({link:'https://waze.com/ul/x'})}); store.set('caltoken',{v:'0'.repeat(32)});
let [s,j]=await call('GET','/api/cita/'+T1); ok(s===200&&j.fotos===1,'antes de migrar: enlace viejo sigue funcionando');
[s]=await call('GET','/api/feed/'+'0'.repeat(32)+'.ics'); ok(s===200,'antes de migrar: calendario viejo funciona');

// --- admin
[s]=await call('GET','/api/admin/estado',null,{'x-clave':'mala'}); ok(s===401,'admin clave mala');
[s,j]=await call('GET','/api/admin/estado',null,A); ok(s===200&&j.legado.hay&&j.legado.citas===2&&j.usuarios.length===0,'admin estado con datos viejos');
[s,j]=await call('POST','/api/admin/invitaciones',{nota:'Nancy'},A); const inv1=j.codigo; ok(/^[A-Z2-9]{8}$/.test(inv1),'código de invitación '+inv1);
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Laura'},A); const inv2=j.codigo;

// --- registro
const reg={codigo:inv1,email:'Nancy@Correo.com ',clave:'clave-segura',negocio:'Uñas Bellas',enlace:'Uñas Bellas'};
[s,j]=await call('POST','/api/auth/registro',{...reg,codigo:'ZZZZZZZZ'}); ok(s===400,'código inexistente');
[s,j]=await call('POST','/api/auth/registro',{...reg,clave:'corta'}); ok(s===400,'contraseña corta');
[s,j]=await call('POST','/api/auth/registro',{...reg,enlace:'admin'}); ok(s===400,'enlace reservado');
[s,j]=await call('POST','/api/auth/registro',reg); ok(s===200&&j.cuenta.enlace==='unas-bellas'&&j.cuenta.email==='nancy@correo.com','registro (correo y enlace normalizados)');
const ses1=j.sesion, uid1=j.cuenta.uid; ok(!JSON.stringify(j).includes('hash')&&!JSON.stringify(j).includes('salt'),'no devuelve hash');
[s]=await call('POST','/api/auth/registro',{...reg,email:'otra@x.com',enlace:'otra'}); ok(s===400,'invitación de un solo uso');
[s]=await call('POST','/api/auth/registro',{...reg,codigo:inv2}); ok(s===409,'correo repetido');
[s,j]=await call('POST','/api/auth/registro',{codigo:inv2,email:'laura@x.com',clave:'pestanas-123',negocio:'Pestañas Laura',enlace:'unas-bellas'}); ok(s===409,'enlace repetido');
[s,j]=await call('POST','/api/auth/registro',{codigo:inv2,email:'laura@x.com',clave:'pestanas-123',negocio:'Pestañas Laura',enlace:'laura'}); ok(s===200,'segunda cuenta'); const ses2=j.sesion, uid2=j.cuenta.uid;
ok(store.get('user:'+uid1).v.includes('"hash"')&&!store.get('user:'+uid1).v.includes('clave-segura'),'contraseña guardada como hash');

// --- login
[s]=await call('POST','/api/auth/login',{email:'nancy@correo.com',clave:'mala-mala'}); ok(s===401,'login malo');
[s,j]=await call('POST','/api/auth/login',{email:'NANCY@correo.com',clave:'clave-segura'}); ok(s===200&&/^[a-f0-9]{48}$/.test(j.sesion),'login bueno');
for(let i=0;i<10;i++) await call('POST','/api/auth/login',{email:'laura@x.com',clave:'x'});
[s]=await call('POST','/api/auth/login',{email:'laura@x.com',clave:'pestanas-123'}); ok(s===429,'bloqueo tras 10 intentos');
store.delete('intentos:e:laura@x.com');
[s]=await call('GET','/api/data'); ok(s===401,'sin sesión 401');
[s]=await call('GET','/api/data',null,{authorization:'Bearer '+'f'.repeat(48)}); ok(s===401,'sesión falsa 401');

// --- migración de los datos viejos a Nancy
[s,j]=await call('POST','/api/admin/migrar',{uid:uid1},A); ok(s===200&&j.pendiente,'migrar: tanda 1');
let vueltas=0; do { [s,j]=await call('POST','/api/admin/migrar',{},A); vueltas++; } while(j.pendiente&&vueltas<20);
ok(s===200&&!j.pendiente,'migración terminada en '+vueltas+' tandas');
ok(!store.has('agenda')&&store.has('respaldo:agenda-antes-de-cuentas')&&store.get('migrado').v===uid1,'agenda vieja guardada como respaldo');
ok(store.has(`u:${uid1}:foto:${T1}:1-a`)&&!store.has(`u:${uid1}:foto:${T2}:1-b`)&&!store.has('foto:'+T1+':1-a'),'fotos movidas; la de cita de hace 40 días no se pasa');
ok(store.get(`u:${uid1}:foto:${T1}:1-a`).exp>Date.now()/1000+30*86400,'foto migrada con vencimiento');
[s,j]=await call('GET','/api/cita/'+T1); ok(s===200&&j.fotos===1&&j.ubicacion.link,'enlace viejo funciona después de migrar');
[s]=await call('GET','/api/feed/'+'0'.repeat(32)+'.ics'); ok(s===200,'calendario viejo sigue (ahora de Nancy)');
[s,j]=await call('GET','/api/data',null,S(ses1)); ok(s===200&&j.citas.length===2&&j.fotos[T1]===1&&j.cuenta.enlace==='unas-bellas','Nancy ve sus citas');
const revN=j.rev;
[s,j]=await call('GET','/api/data',null,S(ses2)); ok(s===200&&j.vacio,'Laura no ve nada de Nancy');
[s]=await call('POST','/api/admin/migrar',{uid:uid2},A); ok(s===409,'no se migra dos veces');

// --- aislamiento entre cuentas
[s]=await call('GET',`/api/fotos/${T1}`,null,S(ses2)); ok(s===200,'(Laura pide fotos de T1)');
[,j]=await call('GET',`/api/fotos/${T1}`,null,S(ses2)); ok(j.fotos.length===0,'Laura no puede ver fotos de Nancy');
[s,j]=await call('PUT','/api/data',{rev:0,config:{},citas:[{token:T1,nombre:'robo',fecha:dia(1),hora:'09:00'}]},S(ses2)); ok(s===400,'Laura no puede tomar el token de una cita de Nancy');
[s,j]=await call('PUT','/api/data',{rev:0,config:{negocio:'Pestañas Laura',servicios:[{id:'p1',nombre:'Pestañas',duracion:90}],horario:{1:{abierto:true,desde:'09:00',hasta:'18:00'}}},citas:[{token:T3,nombre:'Ana',fecha:dia(5),hora:'09:00',duracion:90,estado:'pendiente'}]},S(ses2)); ok(s===200,'Laura guarda su cita');
ok(store.get('tok:'+T3).v===uid2,'token apunta a Laura');
[s,j]=await call('GET','/api/cita/'+T3); ok(s===200&&j.perfil.negocio==='Pestañas Laura','enlace de cita de Laura');

// --- páginas públicas por enlace
[s,j]=await call('GET','/api/publico/laura'); ok(s===200&&j.servicios[0].nombre==='Pestañas'&&j.ocupados.length===1,'página pública de Laura');
[s,j]=await call('GET','/api/publico/unas-bellas'); ok(s===200&&j.perfil.negocio==='Uñas Bellas'&&j.ocupados.length===1,'página pública de Nancy (solo citas futuras)');
[s]=await call('GET','/api/publico/nadie'); ok(s===404,'enlace inexistente');
[s]=await call('POST','/api/solicitud/laura',{nombre:'Carla',telefono:'8777-6666',servicioId:'p1',opciones:[{fecha:dia(2),hora:'10:00'}],fotos:[F]}); ok(s===200,'solicitud a Laura');
[,j]=await call('GET','/api/solicitudes',null,S(ses2)); ok(j.solicitudes.length===1&&j.solicitudes[0].fotos===1,'Laura ve su solicitud');
const sol=j.solicitudes[0];
ok(store.get(`u:${uid2}:fsol:${sol.id}:`+[...store.keys()].find(k=>k.startsWith(`u:${uid2}:fsol:`)).split(':').pop()).exp<=Date.now()/1000+30*86400+5,'foto de solicitud vence en 30 días');
[,j]=await call('GET','/api/solicitudes',null,S(ses1)); ok(j.solicitudes.length===0,'Nancy no ve la solicitud de Laura');
[s]=await call('POST',`/api/solicitudes/${sol.id}/convertir`,{token:T3,fecha:dia(2)},S(ses1)); [,j]=await call('GET','/api/solicitudes',null,S(ses2)); ok(j.solicitudes.length===1,'Nancy no puede convertir la solicitud de Laura');
[s,j]=await call('POST',`/api/solicitudes/${sol.id}/convertir`,{token:T3,fecha:dia(2)},S(ses2)); ok(s===200&&j.fotos===1,'Laura convierte su solicitud');

// --- vencimiento de fotos
const antesF=new Set(store.keys());
[s,j]=await call('POST',`/api/cita/${T3}/fotos`,{fotos:[F]}); ok(s===200,'subir foto a cita de Laura');
const kf=[...store.keys()].find(k=>k.startsWith(`u:${uid2}:foto:${T3}:`)&&!antesF.has(k)); const exp1=store.get(kf).exp;
const [y,mo,d]=dia(5).split('-').map(Number); ok(exp1===Math.floor(Date.UTC(y,mo-1,d+31)/1000)+21600,'la foto vence 30 días después de la cita');
[,j]=await call('GET','/api/data',null,S(ses2));
await call('PUT','/api/data',{rev:j.rev,config:j.config,citas:[{...j.citas[0],fecha:dia(20)}]},S(ses2));
ok(store.get(kf).exp>exp1,'al mover la cita, la foto vence según la fecha nueva');
store.get(kf).exp=Math.floor(Date.now()/1000)-1; [,j]=await call('GET','/api/cita/'+T3); ok(j.fotos===1,'(la otra foto movida sigue)');
[,j]=await call('GET','/api/data',null,S(ses1));
const vieja=j.citas.find(c=>c.token===T2); [s,j]=await call('POST',`/api/cita/${T2}/fotos`,{fotos:[F]}); ok(s===409,'no se suben fotos a una cita de hace más de 30 días');

// --- cuenta: enlace, contraseña, salir
[s,j]=await call('PUT','/api/cuenta/enlace',{enlace:'laura'},S(ses1)); ok(s===409,'enlace ocupado');
[s,j]=await call('PUT','/api/cuenta/enlace',{enlace:'Nancy Nails'},S(ses1)); ok(s===200&&j.enlace==='nancy-nails'&&!store.has('slug:unas-bellas'),'cambiar enlace');
[s]=await call('GET','/api/publico/nancy-nails'); ok(s===200,'enlace nuevo funciona');
[s]=await call('POST','/api/cuenta/clave',{actual:'mala',nueva:'nueva-clave-1'},S(ses1)); ok(s===400,'cambiar clave: actual mala');
[s]=await call('POST','/api/cuenta/clave',{actual:'clave-segura',nueva:'nueva-clave-1'},S(ses1)); ok(s===200,'cambiar clave');
[s]=await call('POST','/api/auth/login',{email:'nancy@correo.com',clave:'nueva-clave-1'}); ok(s===200,'entra con clave nueva');
[s]=await call('POST','/api/auth/salir',null,S(ses1)); [s]=await call('GET','/api/data',null,S(ses1)); ok(s===401,'salir cierra la sesión');

// --- recuperar contraseña
[s,j]=await call('POST','/api/auth/olvido',{email:'laura@x.com'}); ok(s===200&&j.sinCorreo,'sin Resend avisa que no hay correo');
[s,j]=await call('POST',`/api/admin/usuarios/${uid2}/reset`,null,A); const rt=j.enlace.split('reset=')[1]; ok(/^[a-f0-9]{48}$/.test(rt),'admin genera enlace de contraseña');
[s,j]=await call('POST','/api/auth/restablecer',{token:rt,clave:'otra-clave-9'}); ok(s===200&&j.sesion,'restablecer');
[s]=await call('POST','/api/auth/restablecer',{token:rt,clave:'otra-clave-9'}); ok(s===400,'enlace de un solo uso');
let enviado=null; globalThis.fetch=async(u,o)=>{enviado={u,b:JSON.parse(o.body)};return new Response('{}',{status:200})}; env.RESEND_API_KEY='re_x';
[s,j]=await call('POST','/api/auth/olvido',{email:'LAURA@x.com'}); ok(s===200&&enviado&&enviado.b.to[0]==='laura@x.com'&&/reset=[a-f0-9]{48}/.test(enviado.b.html),'correo de recuperación con Resend');
enviado=null; [s]=await call('POST','/api/auth/olvido',{email:'nadie@x.com'}); ok(s===200&&!enviado,'correo inexistente: misma respuesta, sin envío');

// --- suspender y borrar
[s]=await call('POST',`/api/admin/usuarios/${uid2}/estado`,{estado:'suspendido'},A);
[s]=await call('POST','/api/auth/login',{email:'laura@x.com',clave:'otra-clave-9'}); ok(s===403,'cuenta suspendida no entra');
[s]=await call('GET','/api/publico/laura'); ok(s===404,'página de cuenta suspendida no responde');
[s]=await call('GET','/api/cita/'+T3); ok(s===404,'enlace de cita de cuenta suspendida no responde');
[s]=await call('POST',`/api/admin/usuarios/${uid2}/borrar`,{confirmar:'otra@x.com'},A); ok(s===400,'borrar exige correo exacto');
vueltas=0; do { [s,j]=await call('POST',`/api/admin/usuarios/${uid2}/borrar`,{confirmar:'laura@x.com'},A); vueltas++; } while(j.pendiente&&vueltas<20);
ok(!j.pendiente&&![...store.keys()].some(k=>k.startsWith(`u:${uid2}:`))&&!store.has('user:'+uid2)&&!store.has('slug:laura')&&!store.has('email:laura@x.com')&&!store.has('tok:'+T3),'cuenta borrada por completo');
[,j]=await call('GET','/api/admin/estado',null,A); ok(j.usuarios.length===1&&j.usuarios[0].citas===2&&j.invitaciones.length===0&&j.legado.migrado===uid1,'estado final del admin');
for(let i=0;i<10;i++) await call('GET','/api/admin/estado',null,{'x-clave':'x'});
[s]=await call('GET','/api/admin/estado',null,A); ok(s===429,'admin bloqueado tras 10 intentos');

// --- vaciar la cuenta (borrar citas y fotos de prueba) y borrar datos de antes
store.delete('intentos:admin'); store.delete('intentos:inv'); // las pruebas anteriores los bloquearon a propósito
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Eva'},A); const invE=j.codigo;
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Otra'},A); const invO=j.codigo;
[,j]=await call('POST','/api/auth/registro',{codigo:invE,email:'eva@x.com',clave:'eva-clave-1',negocio:'Cejas Eva',enlace:'eva'}); const sesE=j.sesion, uidE=j.cuenta.uid;
[,j]=await call('POST','/api/auth/registro',{codigo:invO,email:'otra@x.com',clave:'otra-clave-1',negocio:'Otra',enlace:'otra'}); const sesO=j.sesion, uidO=j.cuenta.uid;
const tk=(i)=>i.toString(16).padStart(24,'0');
const citasE=Array.from({length:200},(_,i)=>({token:tk(i+1),nombre:'C'+i,fecha:dia(3),hora:'09:00',duracion:60,estado:'pendiente'}));
const cfgE={negocio:'Cejas Eva',servicios:[{id:'s9',nombre:'Cejas',precio:5000,duracion:30}],horario:{1:{abierto:true,desde:'09:00',hasta:'17:00'}},perfil:{titulo:'Eva',color:'#112233'}};
[s]=await call('PUT','/api/data',{rev:0,config:cfgE,citas:citasE},S(sesE)); ok(s===200,'Eva guarda 200 citas');
for(let i=1;i<=20;i++){ await call('POST',`/api/cita/${tk(i)}/fotos`,{fotos:[F]}); await call('POST',`/api/cita/${tk(i)}/ubicacion`,{link:'https://waze.com/ul/x'}); }
await call('POST','/api/solicitud/eva',{nombre:'Carla',telefono:'8777-6666',servicioId:'s9',opciones:[{fecha:dia(2),hora:'10:00'}],fotos:[F]});
await call('PUT','/api/data',{rev:0,config:{negocio:'Otra'},citas:[{token:'f'.repeat(24),nombre:'No tocar',fecha:dia(3),hora:'09:00',duracion:60,estado:'pendiente'}]},S(sesO));
await call('POST',`/api/cita/${'f'.repeat(24)}/fotos`,{fotos:[F]});
[s]=await call('POST','/api/cuenta/vaciar',{confirmar:'borrar'},S(sesE)); ok(s===400,'vaciar exige escribir BORRAR');
[s]=await call('POST','/api/cuenta/vaciar',{confirmar:'BORRAR'}); ok(s===401,'vaciar exige sesión');
const antesE=[...store.keys()].filter(k=>k.startsWith(`u:${uidE}:`)).length; ok(antesE>40,'Eva tiene datos ('+antesE+' claves)');
vueltas=0; do { [s,j]=await call('POST','/api/cuenta/vaciar',{confirmar:'BORRAR'},S(sesE)); vueltas++; } while(j.pendiente&&vueltas<30);
ok(s===200&&!j.pendiente&&vueltas>=2,'vaciar por tandas ('+vueltas+' llamadas)');
[,j]=await call('GET','/api/data',null,S(sesE)); ok(j.citas.length===0&&j.config.negocio==='Cejas Eva'&&j.config.servicios[0].nombre==='Cejas'&&j.config.perfil.titulo==='Eva','sin citas, pero conserva servicios, banner y ajustes');
ok(Object.keys(j.fotos).length===0&&Object.keys(j.ubicaciones).length===0&&j.solicitudes.length===0,'sin fotos, ubicaciones ni solicitudes');
ok(![...store.keys()].some(k=>k.startsWith('tok:')&&store.get(k).v===uidE),'sin enlaces de citas de Eva');
ok([...store.keys()].filter(k=>k.startsWith(`u:${uidE}:`)).sort().join()===[`u:${uidE}:agenda`].join()||[...store.keys()].filter(k=>k.startsWith(`u:${uidE}:`)).every(k=>/:(agenda|caltoken)$/.test(k)),'solo queda la agenda vacía');
[s]=await call('GET','/api/cita/'+tk(1)); ok(s===404,'el enlace de una cita borrada ya no existe');
[,j]=await call('GET','/api/data',null,S(sesO)); ok(j.citas.length===1&&j.fotos['f'.repeat(24)]===1,'la otra cuenta no se tocó');
[s]=await call('GET','/api/publico/eva'); ok(s===200,'la página para pedir cita de Eva sigue');
[s]=await call('PUT','/api/data',{rev:j.rev,config:cfgE,citas:[]},S(sesE)); // rev viejo del cliente
[,j]=await call('GET','/api/data',null,S(sesE)); [s]=await call('PUT','/api/data',{rev:j.rev,config:j.config,citas:[{token:tk(1),nombre:'Nueva',fecha:dia(4),hora:'10:00',duracion:30,estado:'pendiente'}]},S(sesE)); ok(s===200,'puede volver a usar los mismos tokens después de vaciar');

store.set('agenda',{v:JSON.stringify({rev:1,config:{},citas:[{token:'a'.repeat(24)}]})}); store.set('foto:'+'a'.repeat(24)+':1-a',{v:'{}'}); store.set('caltoken',{v:'1'.repeat(32)}); store.set('sol:1',{v:'{}'}); store.set('fsol:1:1',{v:'{}'});
[s]=await call('POST','/api/admin/borrar-antes',{confirmar:'si'},A); ok(s===400,'borrar-antes exige BORRAR');
[s]=await call('POST','/api/admin/borrar-antes',{confirmar:'BORRAR'}); ok(s===401,'borrar-antes exige clave de administradora');
[,j]=await call('GET','/api/admin/estado',null,A); ok(j.legado.respaldo===true,'estado indica que hay respaldo de antes');
vueltas=0; do { [s,j]=await call('POST','/api/admin/borrar-antes',{confirmar:'BORRAR'},A); vueltas++; } while(j.pendiente&&vueltas<10);
ok(s===200&&!j.pendiente,'datos de antes borrados');
ok(!['agenda','caltoken','respaldo:agenda-antes-de-cuentas','sol:1','fsol:1:1','foto:'+'a'.repeat(24)+':1-a'].some(k=>store.has(k)),'ya no queda nada de antes');
[,j]=await call('GET','/api/admin/estado',null,A); ok(j.legado.hay===false&&j.legado.respaldo===false&&j.usuarios.length>=3,'las cuentas siguen');
[s]=await call('POST','/api/auth/login',{email:'nancy@correo.com',clave:'nueva-clave-1'}); ok(s===200,'las cuentas siguen entrando');

// --- colores por defecto: grises (sin color)
[s,j]=await call('GET','/api/publico/otra'); const pf=j.perfil;
const grisH=(h)=>{const x=(i)=>parseInt(h.slice(1+i*2,3+i*2),16);return Math.abs(x(0)-x(1))<=2&&Math.abs(x(1)-x(2))<=2};
ok(['color','colorTexto','fondo','tarjeta','letras','acento'].every(k=>grisH(pf[k])),'API: una cuenta sin colores devuelve todo gris ('+['color','colorTexto','fondo','tarjeta','letras','acento'].map(k=>pf[k]).join(' ')+')');
[,j]=await call('GET','/api/data',null,S(sesO));
await call('PUT','/api/data',{rev:j.rev,config:{...j.config,perfil:{color:'#7b2cbf'}},citas:j.citas},S(sesO));
[,j]=await call('GET','/api/publico/otra'); ok(j.perfil.color==='#7b2cbf'&&j.perfil.acento==='#333333','API: elegir color de banner ya no cambia el de los botones (cada uno es independiente)');

// --- cuenta creada con un correo equivocado: cambiar el correo o borrarla
store.delete('intentos:admin'); store.delete('intentos:inv');
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Mal'},A); const invM=j.codigo;
[,j]=await call('POST','/api/auth/registro',{codigo:invM,email:'mal@equivocado.con',clave:'clave-segura-9',negocio:'Negocio Mal',enlace:'mal'}); const uidM=j.cuenta.uid, sesM=j.sesion;
[s]=await call('POST',`/api/admin/usuarios/${uidM}/correo`,{email:'sin-arroba'},A); ok(s===400,'cambiar correo (admin): rechaza un correo inválido');
[s]=await call('POST',`/api/admin/usuarios/${uidM}/correo`,{email:'nancy@correo.com'},A); ok(s===409,'cambiar correo (admin): rechaza un correo que ya usa otra cuenta');
[s]=await call('POST',`/api/admin/usuarios/${uidM}/correo`,{email:'bien@correcto.com'}); ok(s===401,'cambiar correo (admin): exige la clave de administradora');
[s,j]=await call('POST',`/api/admin/usuarios/${uidM}/correo`,{email:' BIEN@Correcto.com '},A); ok(s===200&&j.email==='bien@correcto.com','cambiar correo (admin): lo guarda normalizado');
[s]=await call('POST','/api/auth/login',{email:'bien@correcto.com',clave:'clave-segura-9'}); ok(s===200,'entra con el correo nuevo');
[s]=await call('POST','/api/auth/login',{email:'mal@equivocado.con',clave:'clave-segura-9'}); ok(s===401,'el correo equivocado ya no sirve');
ok(!store.has('email:mal@equivocado.con')&&store.get('email:bien@correcto.com').v===uidM,'los índices de correo quedan bien');
[,j]=await call('GET','/api/data',null,S(sesM)); ok(j.cuenta.email==='bien@correcto.com'&&j.cuenta.enlace==='mal','la cuenta mantiene su enlace y datos');
// desde la propia cuenta
[s]=await call('POST','/api/cuenta/correo',{email:'otro@correcto.com',clave:'mala-clave'},S(sesM)); ok(s===400,'cambiar correo (cuenta): pide la contraseña correcta');
[s]=await call('POST','/api/cuenta/correo',{email:'nancy@correo.com',clave:'clave-segura-9'},S(sesM)); ok(s===409,'cambiar correo (cuenta): rechaza uno que ya existe');
[s]=await call('POST','/api/cuenta/correo',{email:'nada',clave:'clave-segura-9'},S(sesM)); ok(s===400,'cambiar correo (cuenta): rechaza uno inválido');
[s]=await call('POST','/api/cuenta/correo',{email:'otro@correcto.com',clave:'clave-segura-9'}); ok(s===401,'cambiar correo (cuenta): exige sesión');
[s,j]=await call('POST','/api/cuenta/correo',{email:'Otro@Correcto.com',clave:'clave-segura-9'},S(sesM)); ok(s===200&&j.email==='otro@correcto.com','cambiar correo (cuenta): funciona');
[s]=await call('POST','/api/auth/login',{email:'otro@correcto.com',clave:'clave-segura-9'}); ok(s===200,'entra con el correo cambiado desde la cuenta');
// borrar con la palabra BORRAR (sin tener que recordar el correo)
[s]=await call('POST',`/api/admin/usuarios/${uidM}/borrar`,{confirmar:'hola'},A); ok(s===400,'borrar: un texto cualquiera no sirve');
[s]=await call('POST',`/api/admin/usuarios/${uidM}/borrar`,{confirmar:'borrar'},A); ok(s===400,'borrar: en minúscula tampoco');
vueltas=0; do { [s,j]=await call('POST',`/api/admin/usuarios/${uidM}/borrar`,{confirmar:'BORRAR'},A); vueltas++; } while(j.pendiente&&vueltas<20);
ok(s===200&&!j.pendiente&&!store.has('user:'+uidM)&&!store.has('email:otro@correcto.com')&&!store.has('slug:mal'),'borrar con BORRAR: cuenta, correo y enlace desaparecen');

// --- índices huérfanos: el correo o el enlace quedaron anotados pero la cuenta ya no existe (borrado a medias)
store.delete('intentos:admin'); store.delete('intentos:inv'); store.delete('intentos:e:fantasma@x.com');
store.set('email:nuevo@correcto.com',{v:'abcdef0123456789'}); store.set('slug:fantasma',{v:'abcdef0123456789'}); // no existe user:abcdef0123456789
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Huerfano'},A); const invH=j.codigo;
[s,j]=await call('POST','/api/auth/registro',{codigo:invH,email:'nuevo@correcto.com',clave:'clave-segura-1',negocio:'Fantasma',enlace:'fantasma'});
ok(s===200,'registrarse con un correo y enlace que quedaron huérfanos funciona (antes decía "ya existe")');
const uidH=j.cuenta.uid; ok(store.get('email:nuevo@correcto.com').v===uidH&&store.get('slug:fantasma').v===uidH,'los índices ahora apuntan a la cuenta nueva');
// un correo/enlace de una cuenta REAL sigue ocupado
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Real'},A); const invR=j.codigo;
[s,j]=await call('POST','/api/auth/registro',{codigo:invR,email:'NUEVO@correcto.com',clave:'clave-segura-1',negocio:'Otra',enlace:'otra-cosa'}); ok(s===409&&/Ya existe/.test(j.error),'un correo de una cuenta real sigue ocupado (aunque cambien mayúsculas)');
[s,j]=await call('POST','/api/auth/registro',{codigo:invR,email:'otro-correo@x.com',clave:'clave-segura-1',negocio:'Otra',enlace:'fantasma'}); ok(s===409&&/enlace/.test(j.error),'un enlace de una cuenta real sigue ocupado');
// índice viejo que apunta a una cuenta con OTRO correo: no da acceso y se considera libre
store.set('email:viejo@x.com',{v:uidH});
[s]=await call('POST','/api/auth/login',{email:'viejo@x.com',clave:'clave-segura-1'}); ok(s===401,'un índice viejo (correo que la cuenta ya no usa) no permite entrar');
[s,j]=await call('POST','/api/auth/registro',{codigo:invR,email:'viejo@x.com',clave:'clave-segura-1',negocio:'Otra',enlace:'otra-cosa'}); ok(s===200,'y ese correo viejo queda libre para registrarse');
// cuenta a medio borrar a la que le cambian el correo: se rechaza, y al terminar no quedan índices
[,j]=await call('POST','/api/admin/invitaciones',{nota:'Medio'},A);
[,j]=await call('POST','/api/auth/registro',{codigo:j.codigo,email:'medio@x.com',clave:'clave-segura-1',negocio:'Medio',enlace:'medio'}); const uidMed=j.cuenta.uid;
[s,j]=await call('POST',`/api/admin/usuarios/${uidMed}/borrar`,{confirmar:'BORRAR'},A); ok(s===200&&j.pendiente,'primera tanda de borrado (queda a medias)');
[s]=await call('POST',`/api/admin/usuarios/${uidMed}/correo`,{email:'medio-nuevo@x.com'},A); ok(s===409,'no se puede cambiar el correo de una cuenta que se está borrando');
store.set('email:medio-nuevo@x.com',{v:uidMed}); const um=JSON.parse(store.get('user:'+uidMed).v); um.email='medio-nuevo@x.com'; store.set('user:'+uidMed,{v:JSON.stringify(um)}); // simula el caso de antes: correo cambiado a mitad del borrado
vueltas=0; do { [s,j]=await call('POST',`/api/admin/usuarios/${uidMed}/borrar`,{confirmar:'BORRAR'},A); vueltas++; } while(j.pendiente&&vueltas<10);
ok(s===200&&!j.pendiente&&!store.has('email:medio-nuevo@x.com')&&!store.has('user:'+uidMed)&&!store.has('slug:medio'),'al terminar de borrar no queda ningún índice del correo ni del enlace');
console.log('operaciones KV totales:',ops);

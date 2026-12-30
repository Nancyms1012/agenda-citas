import { onRequest, recordatorios } from './api.mjs';
const store=new Map();
const vivo=(k)=>{const e=store.get(k); if(!e) return null; if(e.exp && e.exp*1000<Date.now()){store.delete(k);return null;} return e;};
const KV={get:async k=>{const e=vivo(k);return e?e.v:null},put:async(k,v,o)=>{store.set(k,{v,exp:o&&o.expiration?o.expiration:(o&&o.expirationTtl?Math.floor(Date.now()/1000)+o.expirationTtl:null)})},delete:async k=>{store.delete(k)},
 list:async({prefix,limit=1000})=>{const ks=[...store.keys()].filter(k=>k.startsWith(prefix)&&vivo(k)).sort();return {keys:ks.slice(0,limit).map(name=>({name})),list_complete:ks.length<=limit,cursor:'x'}}};
const env={AGENDA_KV:KV,CLAVE_EDICION:'admin123'};
const call=async(m,p,b,h={})=>{if(b)h['content-type']='application/json';const r=await onRequest({request:new Request('https://agenda.test'+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),env,params:{path:p.slice(5).split('/')}});return [r.status,await r.json()]};
const A={'x-clave':'admin123'}; const S=(t)=>({authorization:'Bearer '+t});
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
// Resend de mentira
let correos=[]; globalThis.fetch=async(u,o)=>{ const b=JSON.parse(o.body); correos.push({u,para:b.to[0],asunto:b.subject,html:b.html}); return new Response('{}',{status:200}); };
// Hora de Costa Rica -> milisegundos (CR = UTC-6)
const cr=(fecha,hhmm)=>{const [y,m,d]=fecha.split('-').map(Number);const [h,mi]=hhmm.split(':').map(Number);return Date.UTC(y,m-1,d,h+6,mi);};
const LUN='2027-01-04', MAR='2027-01-05', VIE='2027-01-08'; // 4 ene 2027 es lunes
const T=(i)=>i.toString(16).padStart(24,'0');
async function cuenta(nombre,email,slug){
  const [,inv]=await call('POST','/api/admin/invitaciones',{nota:nombre},A);
  const [s,j]=await call('POST','/api/auth/registro',{codigo:inv.codigo,email,clave:'clave-segura1',negocio:nombre,enlace:slug});
  return {ses:j.sesion,uid:j.cuenta.uid};
}
async function guardar(c,config,citas){ const [,d]=await call('GET','/api/data',null,S(c.ses)); const [s]=await call('PUT','/api/data',{rev:d.rev,config,citas},S(c.ses)); return s; }
const cita=(i,fecha,hora,extra={})=>({token:T(i),nombre:'Cliente '+i,servicio:'Manicure',fecha,hora,duracion:60,precio:8000,estado:'pendiente',telefono:'8888-000'+i,...extra});

// 0) sin clave de Resend no se manda nada
const ana=await cuenta('Uñas Ana','ana@x.com','ana');
await guardar(ana,{negocio:'Uñas Ana'},[cita(1,MAR,'09:00')]);
let r=await recordatorios(env,cr(MAR,'08:05')); ok(r.sinCorreo===true&&correos.length===0,'sin RESEND_API_KEY no se envía nada (ni falla)');
env.RESEND_API_KEY='re_prueba';
// 1) resumen del día: 1 hora antes de la primera cita
await guardar(ana,{negocio:'Uñas Ana'},[cita(1,MAR,'09:00'),cita(2,MAR,'11:30',{nombre:'<b>Ana</b> & "Co"',notas:'<script>x</script>',domicilio:'Heredia'}),cita(3,MAR,'14:00',{estado:'cancelada'}),cita(4,VIE,'10:00')]);
store.set('origen',{v:'https://agenda.test'});
r=await recordatorios(env,cr(MAR,'07:50')); ok(correos.length===0,'07:50 (70 min antes): todavía no');
r=await recordatorios(env,cr(MAR,'08:00')); ok(correos.length===1,'08:00 (justo 1 hora antes): se envía');
let c=correos[0];
ok(c.para==='ana@x.com','va al correo de la cuenta');
ok(/Hoy: 2 citas · la primera a las 9:00 a\. m\./.test(c.asunto),'asunto: '+c.asunto);
ok(c.html.includes('Cliente 1')&&!c.html.includes('Cliente 4'),'incluye las citas de hoy y no las de otros días');
ok(c.html.includes('&lt;b&gt;Ana&lt;/b&gt; &amp; &quot;Co&quot;')&&!c.html.includes('<b>Ana</b>')&&!c.html.includes('<script>'),'el texto de las clientas va escapado (sin HTML ni scripts)');
ok(c.html.includes('11:30 a. m.')&&c.html.includes('Domicilio: Heredia')&&c.html.includes('Tel. 8888-0001'),'trae hora, domicilio y teléfono');
ok(c.html.includes('https://agenda.test/'),'trae el enlace a la agenda');
r=await recordatorios(env,cr(MAR,'08:10')); ok(correos.length===1,'8:10: no se repite (marca del día)');
r=await recordatorios(env,cr(MAR,'09:30')); ok(correos.length===1,'después de empezar la primera cita no manda nada más');
// 2) cita cancelada o solo canceladas: nada
const bea=await cuenta('Beatriz','bea@x.com','bea');
await guardar(bea,{negocio:'Beatriz'},[cita(10,MAR,'09:00',{estado:'cancelada'})]);
correos=[]; await recordatorios(env,cr(MAR,'08:30')); ok(!correos.some(x=>x.para==='bea@x.com'),'solo citas canceladas: no manda correo');
// 3) no se manda tarde (la primera cita ya empezó) ni a quien lo apagó; minutosAntes configurable
const caro=await cuenta('Carolina','caro@x.com','caro');
await guardar(caro,{negocio:'Carolina',recordatorios:{diario:false,semanal:true}},[cita(20,MAR,'09:00')]);
correos=[]; await recordatorios(env,cr(MAR,'08:30')); ok(!correos.some(x=>x.para==='caro@x.com'),'recordatorio diario apagado: no manda');
const dani=await cuenta('Daniela','dani@x.com','dani');
await guardar(dani,{negocio:'Daniela',recordatorios:{minutosAntes:120}},[cita(30,MAR,'09:00')]);
correos=[]; await recordatorios(env,cr(MAR,'07:00')); ok(correos.some(x=>x.para==='dani@x.com'),'minutosAntes=120: se envía a las 07:00 para una cita de las 09:00');
const eli=await cuenta('Elisa','eli@x.com','eli');
await guardar(eli,{negocio:'Elisa',recordatorios:{minutosAntes:9999}},[cita(40,MAR,'09:00')]);
correos=[]; await recordatorios(env,cr(MAR,'07:59')); ok(!correos.some(x=>x.para==='eli@x.com'),'minutosAntes fuera de rango (9999) se ignora y usa 60');
// 4) resumen de la semana: lunes a las 07:00
correos=[]; store.forEach((v,k)=>{ if(k.includes(':rec:')) store.delete(k); });
r=await recordatorios(env,cr(LUN,'06:30')); ok(!correos.some(x=>/Tu semana/.test(x.asunto)),'lunes 06:30: todavía no');
const fran=await cuenta('Francisca','fran@x.com','fran');
await guardar(fran,{negocio:'Francisca'},[cita(50,LUN,'15:00'),cita(51,MAR,'09:00'),cita(52,VIE,'10:00'),cita(53,'2027-01-11','09:00'),cita(54,MAR,'12:00',{estado:'cancelada'})]);
correos=[]; r=await recordatorios(env,cr(LUN,'07:00'));
let sem=correos.find(x=>x.para==='fran@x.com'&&/Tu semana/.test(x.asunto));
ok(!!sem&&/3 citas/.test(sem.asunto),'lunes 07:00: resumen de la semana con 3 citas (sin la cancelada ni la de la semana siguiente): '+(sem&&sem.asunto));
ok(sem.html.includes('lunes 4 de enero')&&sem.html.includes('martes 5 de enero')&&sem.html.includes('viernes 8 de enero')&&!sem.html.includes('Cliente 53'),'agrupa por día');
ok(/lunes 4 de enero a domingo 10 de enero/.test(sem.asunto),'asunto con el rango lunes a domingo');
const antes=correos.length; await recordatorios(env,cr(LUN,'12:00')); ok(correos.length===antes,'el mismo lunes no se repite');
correos=[]; await recordatorios(env,cr(MAR,'07:00')); ok(!correos.some(x=>/Tu semana/.test(x.asunto)),'el martes no manda resumen semanal');
await guardar(fran,{negocio:'Francisca',recordatorios:{semanal:false}},[cita(50,'2027-01-11','15:00')]);
correos=[]; await recordatorios(env,cr('2027-01-11','07:30')); ok(!correos.some(x=>x.para==='fran@x.com'&&/semana/.test(x.asunto)),'semanal apagado: no manda');
const gaby=await cuenta('Gabriela','gaby@x.com','gaby');
await guardar(gaby,{negocio:'Gabriela',recordatorios:{horaSemanal:'08:30'}},[cita(60,'2027-01-12','09:00')]);
correos=[]; await recordatorios(env,cr('2027-01-11','08:00')); ok(!correos.some(x=>x.para==='gaby@x.com'),'horaSemanal 08:30: a las 08:00 no');
await recordatorios(env,cr('2027-01-11','08:30')); ok(correos.some(x=>x.para==='gaby@x.com'),'horaSemanal 08:30: a las 08:30 sí');
// 5) semana sin citas: no manda nada
const hel=await cuenta('Helena','hel@x.com','hel');
await guardar(hel,{negocio:'Helena'},[cita(70,'2027-03-01','09:00')]);
correos=[]; await recordatorios(env,cr('2027-01-11','09:00')); ok(!correos.some(x=>x.para==='hel@x.com'),'semana vacía: no manda correo');
// 6) cuenta suspendida: nada
await call('POST',`/api/admin/usuarios/${ana.uid}/estado`,{estado:'suspendido'},A);
store.forEach((v,k)=>{ if(k.includes(`u:${ana.uid}:rec:`)) store.delete(k); });
correos=[]; await recordatorios(env,cr(MAR,'08:30')); ok(!correos.some(x=>x.para==='ana@x.com'),'cuenta suspendida: no manda');
await call('POST',`/api/admin/usuarios/${ana.uid}/estado`,{estado:'activo'},A);
// 7) si Resend falla, se reintenta en la siguiente vuelta (no se pierde el aviso)
const ire=await cuenta('Irene','ire@x.com','ire');
await guardar(ire,{negocio:'Irene'},[cita(80,'2027-02-02','09:00')]);
globalThis.fetch=async()=>new Response('{}',{status:500}); correos=[];
r=await recordatorios(env,cr('2027-02-02','08:10')); ok(r.errores>=1,'Resend responde error: se cuenta como error');
globalThis.fetch=async(u,o)=>{ const b=JSON.parse(o.body); correos.push({para:b.to[0],asunto:b.subject,html:b.html}); return new Response('{}',{status:200}); };
r=await recordatorios(env,cr('2027-02-02','08:20')); ok(correos.some(x=>x.para==='ire@x.com'),'a los 10 minutos se reintenta y llega');
// 8) correo de prueba desde Ajustes
correos=[]; let [s,j]=await call('POST','/api/cuenta/recordatorio-prueba',null,S(ire.ses));
ok(s===200&&j.correo==='ire@x.com'&&correos.length===1&&/Prueba/.test(correos[0].asunto),'correo de prueba llega al correo de la cuenta');
[s]=await call('POST','/api/cuenta/recordatorio-prueba'); ok(s===401,'la prueba exige sesión');
for(let i=0;i<10;i++) await call('POST','/api/cuenta/recordatorio-prueba',null,S(ire.ses));
[s]=await call('POST','/api/cuenta/recordatorio-prueba',null,S(ire.ses)); ok(s===429,'la prueba tiene límite de envíos');
delete env.RESEND_API_KEY; [s,j]=await call('POST','/api/cuenta/recordatorio-prueba',null,S(gaby.ses)); ok(s===409&&/RESEND_API_KEY/.test(j.error),'sin Resend, la prueba explica qué falta');
[s,j]=await call('GET','/api/data',null,S(gaby.ses)); ok(j.correoActivo===false,'GET /api/data avisa que el correo no está activo');
env.RESEND_API_KEY='re_x'; [,j]=await call('GET','/api/data',null,S(gaby.ses)); ok(j.correoActivo===true&&store.get('origen').v==='https://agenda.test','con Resend activo lo indica, y guarda el sitio para los enlaces del correo');

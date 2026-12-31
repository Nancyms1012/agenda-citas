// KV que se comporta como el real: las listas muestran claves ya borradas durante unos segundos y
// borrar/escribir la misma clave dos veces en menos de 1 segundo falla (429).
import { onRequest } from './api.mjs';
const store=new Map(), ultimaEscritura=new Map(), borradas=new Map(), nuevas=new Map(); let ocultarNuevas=false;
const ESPERA_LISTA=2500, LIMITE_MS=1000;
const dormir=(ms)=>new Promise(r=>setTimeout(r,ms));
const toca=(k)=>{ const t=ultimaEscritura.get(k); if(t&&Date.now()-t<LIMITE_MS) throw new Error('KV DELETE failed: 429 Too Many Requests'); ultimaEscritura.set(k,Date.now()); };
const KV={
  get:async k=>store.has(k)?store.get(k):null,
  put:async(k,v)=>{ toca(k); if(!store.has(k)) nuevas.set(k,Date.now()); store.set(k,v); borradas.delete(k); },
  delete:async k=>{ if(!store.has(k)) return; toca(k); store.delete(k); borradas.set(k,Date.now()); }, // borrar algo que no existe no hace nada
  list:async({prefix,limit=1000})=>{ const ks=new Set([...store.keys()].filter(k=>k.startsWith(prefix)&&!(ocultarNuevas&&nuevas.has(k)&&Date.now()-nuevas.get(k)<ESPERA_LISTA)));
    for(const [k,t] of borradas) if(k.startsWith(prefix)&&Date.now()-t<ESPERA_LISTA) ks.add(k); // lista desactualizada
    const arr=[...ks].sort(); return {keys:arr.slice(0,limit).map(name=>({name})),list_complete:arr.length<=limit,cursor:'x'}; }
};
const env={AGENDA_KV:KV,CLAVE_EDICION:'admin123'};
const call=async(m,p,b,h={})=>{if(b)h['content-type']='application/json';const url=new URL('https://agenda.test'+p);const r=await onRequest({request:new Request(url,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),env,params:{path:url.pathname.slice(5).split('/').filter(Boolean)}});return [r.status,await r.json()]};
const A={'x-clave':'admin123'}; const S=(t)=>({authorization:'Bearer '+t});
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const F='data:image/jpeg;base64,/9j/AAAA';
const dia=(n)=>new Date(Date.now()-6*3600000+n*86400000).toISOString().slice(0,10);
async function cuenta(nombre,email,slug){
  const [,inv]=await call('POST','/api/admin/invitaciones',{nota:nombre},A); await dormir(1100);
  const [,j]=await call('POST','/api/auth/registro',{codigo:inv.codigo,email,clave:'clave-segura1',negocio:nombre,enlace:slug});
  return {ses:j.sesion,uid:j.cuenta.uid};
}
// el cliente real repite tandas con una pausa de 1,5 s
async function repetir(fn,max=30){ let j,v=0; do{ if(v++) await dormir(1500); [,j]=await fn(); if(j.error) return j; }while(j.pendiente&&v<max); j.vueltas=v; return j; }
const T=(i)=>i.toString(16).padStart(24,'0');

const e=await cuenta('Mal','mal@x.com','mal');
const citas=Array.from({length:12},(_,i)=>({token:T(i+1),nombre:'C'+i,fecha:dia(3),hora:'09:00',duracion:60,estado:'pendiente'}));
const [,d]=await call('GET','/api/data',null,S(e.ses)); await call('PUT','/api/data',{rev:d.rev,config:{negocio:'Mal'},citas},S(e.ses));
for(let i=1;i<=6;i++){ await call('POST',`/api/cita/${T(i)}/fotos`,{fotos:[F,F]}); }
// 0) dos guardados seguidos de la agenda (menos de 1 segundo): el segundo no debe perderse
{ const [,x]=await call('GET','/api/data',null,S(e.ses));
  const [s1]=await call('PUT','/api/data',{rev:x.rev,config:{negocio:'Mal',n:1},citas},S(e.ses));
  const [s2,r2]=await call('PUT','/api/data',{rev:x.rev+1,config:{negocio:'Mal',n:2},citas},S(e.ses));
  ok(s1===200&&s2===200,'dos guardados seguidos (menos de 1 s): los dos funcionan (el segundo espera y reintenta)'); }
// 1) vaciar la cuenta
let j=await repetir(()=>call('POST','/api/cuenta/vaciar',{confirmar:'BORRAR'},S(e.ses)));
ok(!j.error&&!j.pendiente,'vaciar termina aunque el KV muestre claves viejas y limite las escrituras ('+j.vueltas+' tandas)');
const [,d2]=await call('GET','/api/data',null,S(e.ses)); ok(d2.citas.length===0&&Object.keys(d2.fotos).length===0,'la cuenta quedó vacía');
// 2) borrar la cuenta
await dormir(1100);
j=await repetir(()=>call('POST',`/api/admin/usuarios/${e.uid}/borrar`,{confirmar:'BORRAR'},A));
ok(!j.error&&!j.pendiente,'borrar cuenta termina con el KV real simulado ('+j.vueltas+' tandas)');
await dormir(2600);
ok(![...store.keys()].some(k=>k.startsWith('u:'+e.uid)||k==='user:'+e.uid||k==='email:mal@x.com'||k==='slug:mal'),'no queda nada de la cuenta');
// 3) datos de antes
store.set('agenda',JSON.stringify({rev:1,config:{},citas:[]})); for(let i=0;i<5;i++) store.set(`foto:${T(i+1)}:1-a`,'{}'); store.set('respaldo:agenda-antes-de-cuentas','{}');
await dormir(1100);
j=await repetir(()=>call('POST','/api/admin/borrar-antes',{confirmar:'BORRAR'},A));
ok(!j.error&&!j.pendiente&&!store.has('agenda')&&!store.has('respaldo:agenda-antes-de-cuentas'),'borrar datos de antes termina con el KV real simulado');

// 4) un código de invitación recién creado no aparece en la lista de KV (tarda), pero se pide aparte y sí sale
ocultarNuevas=true; await dormir(1100);
const [,nuevoInv]=await call('POST','/api/admin/invitaciones',{nota:'Nueva'},A);
const [,sinPedir]=await call('GET','/api/admin/estado',null,A);
ok(!sinPedir.invitaciones.some(i=>i.codigo===nuevoInv.codigo),'(el KV realista aún no muestra el código nuevo en la lista, como pasa en producción)');
const [,pedido]=await call('GET','/api/admin/estado?codigos='+nuevoInv.codigo,null,A);
ok(pedido.invitaciones.some(i=>i.codigo===nuevoInv.codigo&&i.nota==='Nueva'),'pidiéndolo aparte (?codigos=) el código sí aparece');
const [,basura]=await call('GET','/api/admin/estado?codigos=ZZZZZZZZ,<script>,AAAA',null,A);
ok(!basura.invitaciones.some(i=>i.codigo==='ZZZZZZZZ'),'códigos que no existen o con formato raro se ignoran');
ocultarNuevas=false;
await dormir(1100);
await call('DELETE','/api/admin/invitaciones/'+nuevoInv.codigo,null,A);
const [,trasAnular]=await call('GET','/api/admin/estado?codigos='+nuevoInv.codigo,null,A);
ok(!trasAnular.invitaciones.some(i=>i.codigo===nuevoInv.codigo),'un código anulado desaparece aunque la lista tarde en actualizarse');

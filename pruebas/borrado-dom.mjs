import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
// Requiere jsdom: en una carpeta temporal `npm install jsdom@24` y copiar este archivo allí, o NODE_PATH.
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
async function montar(htmlFile, jsFile, mockFetch, extraWin){
  const html=fs.readFileSync(p+htmlFile,'utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window;
  w.fetch=mockFetch(w); w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true}; w.HTMLDialogElement.prototype.close=function(){this.open=false};
  Object.assign(w,extraWin||{});
  if(jsFile==='app.js') w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['banner.js', jsFile]) { const sc=w.document.createElement('script'); sc.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(sc); }
  return w;
}
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
// ---- panel
let vac=0, body=null; const log=[];
const cuenta={email:'n@x.com',enlace:'nancy',negocio:'Uñas'};
const cfg={negocio:'Uñas',servicios:[{id:'s',nombre:'Manicure',precio:1,duracion:60}]};
let w=await montar('index.html','app.js',()=>async(url,opt={})=>{ const m=opt.method||'GET'; log.push(m+' '+url);
  if(url==='/api/data'&&m==='GET') return R(vac>=2?{rev:9,config:cfg,citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta}:{rev:1,config:cfg,citas:[{token:'a'.repeat(24),nombre:'Prueba',fecha:'2026-12-28',hora:'10:00',duracion:60,estado:'pendiente',servicio:'Manicure'}],fotos:{['a'.repeat(24)]:3},ubicaciones:{},solicitudes:[{id:'1700000000000-abcd',ts:1,nombre:'X',telefono:'88888888',servicio:'M',opciones:[{fecha:'2026-12-29',hora:'09:00'}]}],cuenta});
  if(url==='/api/cuenta/vaciar'){ vac++; body=JSON.parse(opt.body); return R({ok:true,pendiente:vac<2,borradas:5}); }
  return R({ok:true,rev:2}); });
await espera(400);
ok(w.document.querySelector('#sol-badge').textContent==='1','antes: hay 1 solicitud');
let prompts=[]; w.prompt=(m)=>{prompts.push(m); return w.__resp;};
w.__resp='no'; w.document.querySelector('#vaciar').click(); await espera(100);
ok(!log.some(x=>x.includes('vaciar'))&&prompts.length===1,'si no escribe BORRAR no se llama a la API');
ok(/1 citas, 3 fotos y 1 solicitudes/.test(prompts[0]),'el aviso dice cuánto se borra: '+prompts[0].split('\n')[0]);
w.__resp='borrar'; w.document.querySelector('#vaciar').click(); await espera(100);
ok(!log.some(x=>x.includes('vaciar')),'en minúscula tampoco (hay que escribir BORRAR)');
w.__resp='BORRAR'; w.document.querySelector('#vaciar').click(); await espera(2200);
ok(log.filter(x=>x.includes('vaciar')).length===2&&body.confirmar==='BORRAR','repite por tandas hasta terminar (2 llamadas) enviando BORRAR');
ok(w.document.querySelector('#sol-badge').classList.contains('oculto'),'después: sin solicitudes');
ok(w.document.querySelectorAll('#lista-servicios .srv-fila').length===1&&w.document.querySelector('#titulo-negocio').textContent==='Uñas','se conservan servicios y nombre del negocio');
ok(w.document.querySelector('#vaciar').disabled===false,'el botón queda disponible');
// ---- administración
let n=0, body2=null;
w=await montar('admin.html','admin.js',()=>async(url,opt={})=>{ if((opt.headers||{})['x-clave']!=='admin123') return R({error:'Clave incorrecta.'},401);
  if(url==='/api/admin/estado') return R({usuarios:[],invitaciones:[],legado:{hay:n<2,respaldo:true,citas:12,negocio:'Uñas',migrado:'1111111111111111',enCurso:null},correo:false});
  if(url==='/api/admin/borrar-antes'){ n++; body2=JSON.parse(opt.body); return R({ok:true,pendiente:n<2,borradas:9}); }
  return R({ok:true}); },{});
w.document.querySelector('#a-clave').value='admin123'; w.document.querySelector('#a-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
await espera(200);
ok(!w.document.querySelector('#t-antes').classList.contains('oculto'),'admin: aparece la tarjeta de datos de antes');
ok(/12 citas/.test(w.document.querySelector('#antes-info').textContent)&&/respaldo/.test(w.document.querySelector('#antes-info').textContent),'admin: describe citas y respaldo');
w.prompt=()=> 'x'; w.document.querySelector('#antes-borrar').click(); await espera(100); ok(n===0,'admin: sin escribir BORRAR no borra');
w.prompt=()=> 'BORRAR'; w.document.querySelector('#antes-borrar').click(); await espera(2200);
ok(n===2&&body2.confirmar==='BORRAR','admin: borra por tandas enviando BORRAR');

import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
// El servidor de mentira se comporta como el KV real: la lista NO muestra el código nuevo; solo aparece si se pide con ?codigos=
const html=fs.readFileSync(p+'admin.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
const w=dom.window; w.alert=()=>{}; w.confirm=()=>true;
const urls=[]; let creado=null; const copiados=[];
w.navigator.clipboard={writeText:async(t)=>{copiados.push(t);}};
w.fetch=async(url,opt={})=>{ if((opt.headers||{})['x-clave']!=='admin123') return R({error:'Clave incorrecta.'},401);
  if(url.startsWith('/api/admin/estado')){ urls.push(url); const q=new URL('https://x'+url).searchParams.get('codigos')||'';
    const inv=(creado&&q.split(',').includes(creado))?[{codigo:creado,nota:'Laura',creado:Date.now()}]:[];
    return R({usuarios:[],invitaciones:inv,legado:{hay:false,respaldo:false,citas:0,migrado:null},correo:true}); }
  if(url==='/api/admin/invitaciones'&&opt.method==='POST'){ creado='K7MP2QXR'; return R({ok:true,codigo:creado}); }
  return R({ok:true}); };
for (const f of ['ver-clave.js','admin.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
w.document.getElementById('a-clave').value='admin123';
w.document.getElementById('a-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
await espera(250);
w.document.querySelector('#a-tabs [data-tab=invitaciones]').click();
ok(w.document.getElementById('inv-nuevo').classList.contains('oculto'),'al inicio no hay aviso de código creado');
w.document.getElementById('inv-nota').value='Laura'; w.document.getElementById('inv-crear').click(); await espera(300);
const caja=w.document.getElementById('inv-nuevo');
ok(!caja.classList.contains('oculto')&&w.document.getElementById('inv-nuevo-codigo').textContent==='K7MP2QXR','al crearlo, el código se ve enseguida en grande');
ok(urls.at(-1).includes('codigos=K7MP2QXR'),'y la página lo pide aparte al servidor');
ok(/K7MP2QXR/.test(w.document.getElementById('inv-lista').textContent),'aparece también en la lista aunque el KV tarde en mostrarlo');
ok(w.document.getElementById('b-inv').textContent==='1','el contador de la pestaña dice 1');
w.document.getElementById('inv-nuevo-copiar').click(); await espera(60);
ok(copiados.length===1&&copiados[0].includes('K7MP2QXR')&&copiados[0].includes('Crear cuenta'),'el botón copia el mensaje para WhatsApp con el código');
ok(JSON.parse(w.localStorage.getItem('agenda_admin_codigos')).includes('K7MP2QXR'),'recuerda el código en este navegador');
// si se recarga la página, sigue apareciendo
urls.length=0; w.document.getElementById('a-recargar').click(); await espera(250);
ok(urls.at(-1).includes('codigos=K7MP2QXR')&&/K7MP2QXR/.test(w.document.getElementById('inv-lista').textContent),'al tocar Actualizar sigue apareciendo');
// cuando el servidor deja de devolverlo (se usó o se anuló), se deja de recordar
creado=null; w.document.getElementById('a-recargar').click(); await espera(250);
ok(!JSON.parse(w.localStorage.getItem('agenda_admin_codigos')).includes('K7MP2QXR')&&!/K7MP2QXR/.test(w.document.getElementById('inv-lista').textContent),'un código usado o anulado desaparece de la lista y de la memoria');

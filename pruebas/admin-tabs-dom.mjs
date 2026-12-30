import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
async function abrir(estado, tabGuardada){
  const html=fs.readFileSync(p+'admin.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.prompt=()=> 'BORRAR';
  w.fetch=async(url,opt={})=>{ if((opt.headers||{})['x-clave']!=='admin123') return R({error:'Clave incorrecta.'},401); if(url==='/api/admin/estado') return R(estado); return R({ok:true}); };
  if(tabGuardada) w.sessionStorage.setItem('agenda_admin_tab',tabGuardada);
  for (const f of ['ver-clave.js','admin.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  w.document.getElementById('a-clave').value='admin123';
  w.document.getElementById('a-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await espera(250);
  return w;
}
const u=(n)=>({uid:'1'.repeat(15)+n,email:`u${n}@x.com`,enlace:'u'+n,negocio:'Negocio '+n,estado:'activo',creado:Date.now(),citas:1,solicitudes:0,fotos:0});
const visibles=(w)=>[...w.document.querySelectorAll('#a-app section.vista.activa')].map(s=>s.id).join();
const activa=(w)=>[...w.document.querySelectorAll('#a-tabs button.activa')].map(b=>b.dataset.tab).join();
const ocultas=(w)=>[...w.document.querySelectorAll('#a-tabs button.oculto')].map(b=>b.dataset.tab).join();
// 1) sin datos de antes
let w=await abrir({usuarios:[u(1),u(2)],invitaciones:[{codigo:'K7MP2QXR',nota:'Ana',creado:Date.now()}],legado:{hay:false,respaldo:false,citas:0,migrado:null,enCurso:null},correo:false});
ok(!w.document.getElementById('a-tabs').classList.contains('oculto'),'después de entrar aparecen las pestañas');
ok(visibles(w)==='a-cuentas'&&activa(w)==='cuentas','abre en Cuentas, y solo esa sección se ve');
ok(ocultas(w)==='antes','sin datos de antes: no existe la pestaña "Datos de antes"');
ok(w.document.querySelectorAll('#u-lista .sol').length===2&&w.document.getElementById('b-cuentas').textContent==='2','Cuentas: lista 2 y el contador dice 2');
ok(w.document.getElementById('b-inv').textContent==='1','Invitaciones: el contador dice 1');
w.document.querySelector('#a-tabs [data-tab=invitaciones]').click();
ok(visibles(w)==='a-invitaciones'&&activa(w)==='invitaciones'&&/K7MP2QXR/.test(w.document.getElementById('inv-lista').textContent),'pestaña Invitaciones: muestra el código');
w.document.querySelector('#a-tabs [data-tab=correo]').click();
ok(visibles(w)==='a-correo'&&/No activado/.test(w.document.getElementById('correo-info').textContent),'pestaña Correo: explica que no está activado');
ok(w.document.getElementById('a-recargar')&&w.document.getElementById('a-salir')&&!w.document.getElementById('a-recargar').closest('section'),'Actualizar y Salir están fuera de las pestañas (se ven siempre)');
ok(w.sessionStorage.getItem('agenda_admin_tab')==='correo','recuerda la pestaña');
// 2) con datos de antes sin pasar
w=await abrir({usuarios:[u(1)],invitaciones:[],legado:{hay:true,respaldo:true,citas:12,migrado:null,enCurso:null},correo:true});
ok(ocultas(w)==='','con datos de antes: aparece la pestaña');
ok(!w.document.getElementById('b-antes').classList.contains('oculto'),'con el "!" porque hay datos sin pasar');
ok(w.document.getElementById('b-inv').classList.contains('oculto'),'sin invitaciones: no hay contador');
w.document.querySelector('#a-tabs [data-tab=antes]').click();
ok(visibles(w)==='a-antes'&&!w.document.getElementById('t-legado').classList.contains('oculto')&&!w.document.getElementById('t-antes').classList.contains('oculto'),'pestaña Datos de antes: muestra "Pasar datos" y "Borrar datos de antes"');
// 3) ya migrado, solo queda el respaldo: sin "!"
w=await abrir({usuarios:[u(1)],invitaciones:[],legado:{hay:false,respaldo:true,citas:0,migrado:'1'.repeat(16),enCurso:null},correo:true});
ok(ocultas(w)===''&&w.document.getElementById('b-antes').classList.contains('oculto'),'solo respaldo: pestaña sin "!"');
// 4) si la pestaña guardada ya no existe, vuelve a Cuentas
w=await abrir({usuarios:[u(1)],invitaciones:[],legado:{hay:false,respaldo:false,citas:0,migrado:null,enCurso:null},correo:true},'antes');
ok(activa(w)==='cuentas'&&visibles(w)==='a-cuentas','pestaña guardada que ya no existe: vuelve a Cuentas');
// 5) una pestaña guardada que sí existe se recupera
w=await abrir({usuarios:[u(1)],invitaciones:[],legado:{hay:false,respaldo:false,citas:0,migrado:null,enCurso:null},correo:true},'invitaciones');
ok(activa(w)==='invitaciones'&&visibles(w)==='a-invitaciones','al volver a abrir, recupera la última pestaña usada');

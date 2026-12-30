import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
const sistemaOscuro={v:false}, oyentes=[];
async function abrir({guardadoModo, perfil={}}={}){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  oyentes.length=0;
  w.matchMedia=(q)=>({ get matches(){ return sistemaOscuro.v; }, addEventListener:(e,f)=>oyentes.push(f) });
  if(guardadoModo) w.localStorage.setItem('agenda_modo',guardadoModo);
  const guardados=[];
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET';
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'N',servicios:[],perfil},citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'n@x.com',enlace:'n',negocio:'N'}});
    if(url==='/api/data'){ guardados.push(JSON.parse(opt.body).config.perfil); return R({ok:true,rev:2}); }
    return R({ok:true}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['modo.js','banner.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  await espera(300);
  return {w,guardados};
}
const modo=(w)=>w.document.documentElement.getAttribute('data-modo');
const activo=(w)=>[...w.document.querySelectorAll('#seg-modo button.activa')].map(b=>b.dataset.modo).join();
let {w,guardados}=await abrir();
ok(modo(w)==='claro'&&activo(w)==='claro','por defecto: claro (como antes), botón Claro marcado');
w.document.querySelector('#seg-modo [data-modo=oscuro]').click();
ok(modo(w)==='oscuro'&&activo(w)==='oscuro'&&w.localStorage.getItem('agenda_modo')==='oscuro','Oscuro: se aplica, se marca y se guarda en el dispositivo');
({w}=await abrir({guardadoModo:'oscuro'})); ok(modo(w)==='oscuro'&&activo(w)==='oscuro','al volver a abrir sigue oscuro');
sistemaOscuro.v=false; ({w}=await abrir({guardadoModo:'auto'})); ok(modo(w)==='claro'&&activo(w)==='auto','Automático con el dispositivo en claro: claro');
sistemaOscuro.v=true; ({w}=await abrir({guardadoModo:'auto'})); ok(modo(w)==='oscuro','Automático con el dispositivo en oscuro: oscuro');
sistemaOscuro.v=false; oyentes.forEach(f=>f()); ok(modo(w)==='claro','Automático: cambia solo cuando el dispositivo cambia');
({w}=await abrir({guardadoModo:'cualquiercosa'})); ok(modo(w)==='claro','valor guardado raro: vuelve a claro');
// atajos de páginas de clientas
({w,guardados}=await abrir({perfil:{color:'#1b4332',fondo:'#ffeeee'}}));
w.document.getElementById('pf-oscuras').click(); await espera(100);
let g=guardados.at(-1);
ok(g.fondo==='#161616'&&g.tarjeta==='#232323'&&g.letras==='#f2f2f2'&&g.color==='#1b4332','Páginas oscuras: fondo, recuadros y letras oscuros; conserva el color del banner');
ok(w.document.getElementById('pf-fondo').value==='#161616','los selectores de color se actualizan');
w.document.getElementById('pf-claras').click(); await espera(100);
g=guardados.at(-1); ok(!('fondo' in g)&&!('tarjeta' in g)&&!('letras' in g)&&g.color==='#1b4332','Páginas claras: quita los tres colores y conserva el banner');
ok(w.document.getElementById('pf-fondo').value==='#f7f7f7','vuelve al fondo claro por defecto');
// la vista previa no se oscurece con el modo del panel
({w}=await abrir({guardadoModo:'oscuro'}));
const prev=w.document.getElementById('prev-pagina');
ok(prev.style.getPropertyValue('--campo')==='#ffffff'&&prev.style.getPropertyValue('--campo-texto')==='#222222','vista previa: los campos siguen claros aunque el panel sea oscuro');
// CSS: toda variable usada tiene definición en modo oscuro
const css=fs.readFileSync(p+'styles.css','utf8');
const bloque=css.slice(css.indexOf('html[data-modo="oscuro"]{'), css.indexOf('}', css.indexOf('html[data-modo="oscuro"]{')));
const usadas=[...new Set([...css.matchAll(/var\(--([a-z0-9-]+)/g)].map(m=>m[1]))].filter(v=>['superficie','superficie-2','superficie-3','campo','campo-texto','apagado','verde-bg','verde-borde'].includes(v));
for(const v of usadas) ok(bloque.includes('--'+v+':'),'modo oscuro define --'+v);

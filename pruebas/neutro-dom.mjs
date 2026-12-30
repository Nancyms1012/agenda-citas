import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
async function abrir({perfil={},modo}={}){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  w.matchMedia=()=>({matches:false,addEventListener(){}});
  if(modo) w.localStorage.setItem('agenda_modo',modo);
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET';
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'N',servicios:[],perfil},citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'n@x.com',enlace:'n',negocio:'N'}});
    return R({ok:true,rev:2}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['modo.js','banner.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  await espera(300);
  return w;
}
const v=(w,k)=>w.document.documentElement.style.getPropertyValue(k);
// ---- valores por defecto: grises, sin color
let w=await abrir();
const sel=(id)=>w.document.getElementById(id).value;
const gris=(h)=>{ const x=(i)=>parseInt(h.slice(1+i*2,3+i*2),16); return Math.abs(x(0)-x(1))<=2&&Math.abs(x(1)-x(2))<=2; };
const ids=['pf-color','pf-colorTexto','pf-fondo','pf-tarjeta','pf-letras','pf-acento'];
ok(ids.every(i=>gris(sel(i))),'los 6 colores por defecto son grises: '+ids.map(sel).join(' '));
ok(sel('pf-color')==='#f2f2f2'&&sel('pf-acento')==='#333333'&&sel('pf-fondo')==='#f7f7f7','banner gris claro, botones gris oscuro, fondo gris muy claro');
ok(v(w,'--rosa')===''&&v(w,'--rosa-claro')==='','sin acento elegido: el panel usa los grises de styles.css (sin estilos propios)');
ok(w.document.querySelector('#prev-banner').style.background.includes('242')||/f2f2f2/i.test(w.document.querySelector('#prev-banner').style.background),'la vista previa del banner sale gris');
const css=fs.readFileSync(p+'styles.css','utf8');
const raiz=css.slice(css.indexOf(':root{'),css.indexOf('}',css.indexOf(':root{')));
const colores=[...raiz.matchAll(/--(rosa[a-z-]*|texto|gris|borde|fondo):\s*(#[0-9a-f]{6})/gi)].map(m=>m[2]);
ok(colores.length>=7&&colores.every(gris),'styles.css :root base: todos los colores del tema son grises ('+colores.join(' ')+')');
const oscuro=css.slice(css.indexOf('html[data-modo="oscuro"]{'),css.indexOf('}',css.indexOf('html[data-modo="oscuro"]{')));
const col2=[...oscuro.matchAll(/--(fondo|texto|gris|borde|tarjeta|superficie[a-z0-9-]*|apagado|campo[a-z-]*|rosa[a-z-]*):\s*(#[0-9a-f]{6})/gi)].map(m=>m[2]);
ok(col2.length>=12&&col2.every(gris),'modo oscuro: también todo gris ('+col2.length+' colores)');
// ---- con acento propio, el panel lo usa
w=await abrir({perfil:{acento:'#2d6a4f'}});
ok(v(w,'--rosa')==='#2d6a4f','con "Botones" elegido, el panel usa ese color ('+v(w,'--rosa')+')');
ok(v(w,'--rosa-claro')!==''&&v(w,'--rosa-osc')!=='','y calcula sus tonos claro/oscuro');
const claro=v(w,'--rosa-claro');
w.document.querySelector('#seg-modo [data-modo=oscuro]').click(); await espera(50);
ok(v(w,'--rosa-claro')!==claro&&w.document.documentElement.getAttribute('data-modo')==='oscuro','al pasar a oscuro, recalcula los tonos para fondo oscuro');
w=await abrir({perfil:{acento:'#111111'},modo:'oscuro'});
ok(v(w,'--rosa')!=='#111111','acento casi negro en modo oscuro: se aclara para que se vea ('+v(w,'--rosa')+')');
// cambiar el color en Ajustes lo aplica en vivo; restablecer lo quita
w=await abrir();
const i=w.document.getElementById('pf-acento'); i.value='#7b2cbf'; i.dispatchEvent(new w.Event('input',{bubbles:true}));
ok(v(w,'--rosa')==='#7b2cbf','elegir un color en Botones cambia el panel al instante');
w.document.getElementById('pf-reset').click(); await espera(80);
ok(v(w,'--rosa')==='','Restablecer colores: vuelve al gris');

import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
async function abrir(perfil){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  const guardados=[];
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET';
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'Uñas',servicios:[],perfil},citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'n@x.com',enlace:'n',negocio:'Uñas'}});
    if(url==='/api/data'){ guardados.push(JSON.parse(opt.body).config.perfil); return R({ok:true,rev:2}); }
    return R({ok:true}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['banner.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  await espera(400);
  return {w,guardados};
}
const cambiar=(w,id,v)=>{ const i=w.document.getElementById(id); i.value=v; i.dispatchEvent(new w.Event('input',{bubbles:true})); i.dispatchEvent(new w.Event('change',{bubbles:true})); };
let {w,guardados}=await abrir({});
let h=w.document.querySelector('header.top');
ok(h.style.background.includes('214, 51, 108')||h.style.background==='#d6336c'||h.style.backgroundColor.includes('214'),'sin perfil: barra rosa por defecto ('+h.style.background+')');
ok(w.document.querySelector('meta[name=theme-color]').content==='#d6336c','color del navegador (theme-color) por defecto');
({w,guardados}=await abrir({color:'#1b4332',colorTexto:'#fefae0'}));
h=w.document.querySelector('header.top');
ok(/27, 67, 50/.test(h.style.backgroundColor||h.style.background),'al abrir: la barra usa el color del banner guardado ('+h.style.backgroundColor+')');
ok(/254, 250, 224/.test(h.style.color),'y las letras del banner ('+h.style.color+')');
cambiar(w,'pf-color','#7b2cbf');
ok(/123, 44, 191/.test(h.style.backgroundColor),'al cambiar el color en Ajustes, la barra cambia al instante');
cambiar(w,'pf-colorTexto','#000000');
ok(/0, 0, 0/.test(h.style.color),'al cambiar el color de las letras, cambia también');
ok(w.document.querySelector('meta[name=theme-color]').content==='#7b2cbf','y el color de la barra del navegador del celular');
ok(guardados.length>0&&guardados.at(-1).color==='#7b2cbf','se guarda en la cuenta');
w.document.getElementById('pf-reset').click(); await espera(100);
ok(/214, 51, 108/.test(h.style.backgroundColor),'Restablecer colores devuelve la barra a rosa');

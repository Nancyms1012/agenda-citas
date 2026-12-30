import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
async function abrir({recordatorios, correoActivo=true, pruebaOk=true}={}){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  const guardados=[], llamadas=[];
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET'; llamadas.push(m+' '+url);
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'N',servicios:[],perfil:{},...(recordatorios?{recordatorios}:{})},citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'nancy@x.com',enlace:'n',negocio:'N'},correoActivo});
    if(url==='/api/data'){ guardados.push(JSON.parse(opt.body).config.recordatorios); return R({ok:true,rev:2}); }
    if(url==='/api/cuenta/recordatorio-prueba') return pruebaOk?R({ok:true,correo:'nancy@x.com',citas:2}):R({error:'El envío de correos todavía no está activado.'},409);
    return R({ok:true}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['modo.js','banner.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  await espera(300);
  return {w,guardados,llamadas};
}
const $=(w,id)=>w.document.getElementById(id);
const cambiar=(w,id,fn)=>{ const e=$(w,id); fn(e); e.dispatchEvent(new w.Event('change',{bubbles:true})); };
let {w,guardados,llamadas}=await abrir();
ok($(w,'rec-correo').textContent==='nancy@x.com','muestra a qué correo llegan');
ok($(w,'rec-diario').checked&&$(w,'rec-semanal').checked&&$(w,'rec-min').value==='60'&&$(w,'rec-hora').value==='07:00','por defecto: diario 1 hora antes y semanal lunes 07:00');
ok($(w,'rec-aviso').classList.contains('oculto'),'con el correo activo no hay aviso');
cambiar(w,'rec-min',e=>e.value='120'); await espera(60);
ok(guardados.at(-1).minutosAntes===120,'cambiar "avisarme" se guarda (120 minutos)');
cambiar(w,'rec-hora',e=>e.value='08:30'); await espera(60);
ok(guardados.at(-1).horaSemanal==='08:30','cambiar la hora del lunes se guarda');
cambiar(w,'rec-diario',e=>e.checked=false); await espera(60);
ok(guardados.at(-1).diario===false&&$(w,'rec-min').disabled===true&&$(w,'rec-hora').disabled===false,'apagar el diario lo guarda y desactiva su selector');
cambiar(w,'rec-semanal',e=>e.checked=false); await espera(60);
ok(guardados.at(-1).semanal===false&&$(w,'rec-hora').disabled===true,'apagar el semanal lo guarda y desactiva su hora');
$(w,'rec-prueba').click(); await espera(80);
ok(llamadas.includes('POST /api/cuenta/recordatorio-prueba')&&/nancy@x\.com/.test($(w,'rec-msg').textContent),'el botón de prueba llama a la API y dice a qué correo llegó');
({w}=await abrir({recordatorios:{diario:true,minutosAntes:90,semanal:false,horaSemanal:'06:00'}}));
ok($(w,'rec-min').value==='90'&&$(w,'rec-semanal').checked===false&&$(w,'rec-hora').value==='06:00'&&$(w,'rec-hora').disabled,'lo guardado en la cuenta se muestra al abrir');
({w}=await abrir({correoActivo:false,pruebaOk:false}));
ok(!$(w,'rec-aviso').classList.contains('oculto'),'sin RESEND_API_KEY aparece el aviso');
$(w,'rec-prueba').click(); await espera(80);
ok(/todavía no está activado/.test($(w,'rec-msg').textContent),'y la prueba explica el motivo');

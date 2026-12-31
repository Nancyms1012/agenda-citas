import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
// ---------- administración
async function admin(respuestaPrompt){
  const html=fs.readFileSync(p+'admin.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true;
  const avisos=[]; w.prompt=(m,d)=>{avisos.push(m); return typeof respuestaPrompt==='function'?respuestaPrompt(m,d):respuestaPrompt;};
  const llamadas=[]; let email='mal@equivocado.con', borrada=false, bor=0;
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET'; if((opt.headers||{})['x-clave']!=='admin123') return R({error:'Clave incorrecta.'},401);
    if(url==='/api/admin/estado') return R({usuarios:borrada?[]:[{uid:'1111111111111111',email,enlace:'mal',negocio:'Negocio Mal',estado:'activo',creado:Date.now(),citas:0,solicitudes:0,fotos:0}],invitaciones:[],legado:{hay:false,respaldo:false,citas:0,migrado:null},correo:true});
    llamadas.push({url,body:opt.body?JSON.parse(opt.body):null});
    if(url.endsWith('/correo')){ email=JSON.parse(opt.body).email; return R({ok:true,email}); }
    if(url.endsWith('/borrar')){ bor++; if(JSON.parse(opt.body).confirmar!=='BORRAR') return R({error:'Para borrar, escribí BORRAR.'},400); if(bor>=2) borrada=true; return R({ok:true,pendiente:bor<2,borradas:3}); }
    return R({ok:true}); };
  for (const f of ['ver-clave.js','admin.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  w.document.getElementById('a-clave').value='admin123';
  w.document.getElementById('a-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await espera(250);
  return {w,avisos,llamadas};
}
const boton=(w,acc)=>w.document.querySelector(`#u-lista button[data-acc=${acc}]`);
let {w,avisos,llamadas}=await admin('bien@correcto.com');
ok(!!boton(w,'correo'),'admin: cada cuenta tiene el botón "Cambiar correo"');
boton(w,'correo').click(); await espera(250);
ok(/mal@equivocado\.con/.test(avisos[0]),'admin: el aviso muestra el correo actual ('+avisos[0].split('\n')[0]+')');
ok(llamadas.some(l=>l.url.endsWith('/correo')&&l.body.email==='bien@correcto.com'),'admin: manda el correo nuevo');
ok(/bien@correcto\.com/.test(w.document.getElementById('u-lista').textContent),'admin: la lista se actualiza con el correo nuevo');
({w,avisos,llamadas}=await admin(null)); boton(w,'correo').click(); await espera(100);
ok(!llamadas.some(l=>l.url.endsWith('/correo')),'admin: si cancela, no cambia nada');
({w,avisos,llamadas}=await admin('BORRAR')); boton(w,'borrar').click(); await espera(2200);
ok(/mal@equivocado\.con/.test(avisos[0])&&/BORRAR/.test(avisos[0])&&/Cambiar correo/.test(avisos[0]),'admin: al borrar muestra el correo, pide escribir BORRAR y sugiere "Cambiar correo"');
ok(llamadas.filter(l=>l.url.endsWith('/borrar')).length===2&&llamadas.every(l=>!l.body||l.body.confirmar==='BORRAR'||l.url.endsWith('/correo')),'admin: borra por tandas enviando BORRAR');
ok(/Todavía no hay cuentas/.test(w.document.getElementById('u-lista').textContent),'admin: la cuenta desaparece de la lista');
// ---------- Ajustes de la cuenta
async function panel(){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  const llamadas=[];
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET';
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'N',servicios:[],perfil:{}},citas:[],fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'mal@equivocado.con',enlace:'n',negocio:'N'},correoActivo:true});
    if(url==='/api/cuenta/correo'){ const b=JSON.parse(opt.body); llamadas.push(b); if(b.clave!=='ok-clave') return R({error:'La contraseña no es correcta.'},400); return R({ok:true,email:b.email.toLowerCase()}); }
    return R({ok:true,rev:2}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const f of ['modo.js','banner.js','ver-clave.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+f,'utf8'); w.document.body.appendChild(s); }
  await espera(300);
  return {w,llamadas};
}
let pn=await panel(); w=pn.w;
const $=(id)=>w.document.getElementById(id);
ok($('cu-email').textContent==='mal@equivocado.con'&&!!$('cu-correo-nuevo'),'Ajustes: muestra el correo actual y el formulario para cambiarlo');
ok($('cu-correo-clave').parentNode.querySelector('.pass-ver'),'Ajustes: la contraseña del cambio de correo también tiene botón Ver');
$('cu-correo-nuevo').value='Bien@Correcto.com'; $('cu-correo-clave').value='mala'; $('cu-correo-guardar').click(); await espera(150);
ok($('cu-email').textContent==='mal@equivocado.con','Ajustes: con contraseña incorrecta no cambia');
$('cu-correo-clave').value='ok-clave'; $('cu-correo-guardar').click(); await espera(150);
ok($('cu-email').textContent==='bien@correcto.com'&&$('rec-correo').textContent==='bien@correcto.com','Ajustes: con la contraseña correcta cambia, y los recordatorios muestran el correo nuevo');
ok($('cu-correo-nuevo').value===''&&$('cu-correo-clave').value==='','Ajustes: limpia los campos');

import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
const espera=(ms)=>new Promise(r=>setTimeout(r,ms));
const R=(o,s=200)=>({ok:s<400,status:s,json:async()=>o});
// Mes actual; días de prueba fijos dentro de él
const hoy=new Date(); const Y=hoy.getFullYear(), M=hoy.getMonth();
const f=(d)=>`${Y}-${String(M+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
const H={}; for(let i=0;i<7;i++) H[i]={abierto:i!==0,desde:'09:00',hasta:'17:00'}; // domingo cerrado; 8 horas
H[6]={abierto:true,desde:'09:00',hasta:'13:00'}; // sábado 4 horas
const dow=(d)=>new Date(Y,M,d).getDay();
const dia=(w,desde=1)=>{ for(let d=desde; d<=28; d++) if(dow(d)===w) return d; };
const lunes=dia(1), martes=lunes+1, miercoles=lunes+2, jueves=lunes+3, viernes=lunes+4, sabado=lunes+5, domingo=lunes+6; // una misma semana, lunes a domingo
let n=0; const c=(fecha,hora,dur,extra={})=>({token:(++n).toString(16).padStart(24,'0'),nombre:'Cliente '+n,servicio:'Manicure',fecha,hora,duracion:dur,precio:1000,estado:'pendiente',...extra});
const citas=[
  c(f(lunes),'09:00',60), c(f(lunes),'13:00',120),                       // lunes: 3 h de 8 h = 38 % (37,5)
  c(f(martes),'10:00',60), c(f(martes),'10:30',60),                      // martes: se traslapan -> 10:00 a 11:30 = 1,5 h de 8 = 19 % (18,75)
  c(f(miercoles),'09:00',240,{estado:'cancelada'}),                      // miércoles: solo cancelada -> 0 %
  c(f(jueves),'16:30',90),                                               // jueves: pasa del cierre -> cuenta 30 min = 6 % (6,25)
  c(f(viernes),'09:00',480,{estado:'realizada'}),                        // viernes: todo el día, realizada cuenta -> 100 %
  c(f(sabado),'09:00',60),                                               // sábado: 1 h de 4 h = 25 %
  c(f(domingo),'10:00',60),                                              // domingo cerrado: sin porcentaje
];
async function abrir(){
  const html=fs.readFileSync(p+'index.html','utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/',pretendToBeVisual:true});
  const w=dom.window; w.alert=()=>{}; w.confirm=()=>true; w.scrollTo=()=>{};
  w.fetch=async(url,opt={})=>{ const m=opt.method||'GET';
    if(url==='/api/data'&&m==='GET') return R({rev:1,config:{negocio:'N',servicios:[],horario:H,intervalo:30,perfil:{}},citas,fotos:{},ubicaciones:{},solicitudes:[],cuenta:{email:'n@x.com',enlace:'n',negocio:'N'}});
    return R({ok:true,rev:2}); };
  w.localStorage.setItem('agenda_sesion','a'.repeat(48));
  for (const x of ['modo.js','banner.js','app.js']) { const s=w.document.createElement('script'); s.textContent=fs.readFileSync(p+x,'utf8'); w.document.body.appendChild(s); }
  await espera(300);
  return w;
}
const w=await abrir(); const d=w.document;
const celda=(dia)=>d.querySelector(`#cal .dia[data-f="${f(dia)}"]`);
const pct=(dia)=>{ const e=celda(dia).querySelector('.oc'); return e?e.textContent:null; };
// ---- mes
ok(pct(lunes)==='38%','lunes: 3 h de 8 h = 38% ('+pct(lunes)+')');
ok(pct(martes)==='19%','martes: dos citas traslapadas cuentan una sola vez = 19% ('+pct(martes)+')');
ok(pct(miercoles)===null&&!celda(miercoles).querySelector('.oc-barra'),'miércoles: una cita cancelada no cuenta, sin porcentaje');
ok(pct(jueves)==='6%','jueves: la parte que pasa del cierre no cuenta = 6% ('+pct(jueves)+')');
ok(pct(viernes)==='100%'&&celda(viernes).querySelector('.oc-barra').style.width==='100%','viernes: una cita realizada cuenta; 100% con barra completa');
ok(pct(sabado)==='25%','sábado (horario de 4 horas): 1 h = 25% ('+pct(sabado)+')');
ok(pct(domingo)===null,'domingo cerrado: no muestra porcentaje aunque tenga una cita');
ok(celda(lunes).querySelector('.oc-barra').style.width==='38%','la barrita del lunes mide 38%');
ok(celda(lunes).title==='Ocupación: 38%','al dejar el dedo/mouse sobre el día dice "Ocupación: 38%"');
const sinCitas=[...d.querySelectorAll('#cal .dia[data-f]')].find(x=>!x.querySelector('.n')&&!x.classList.contains('cerrado'));
ok(!!sinCitas&&!sinCitas.querySelector('.oc'),'un día abierto sin citas no muestra 0%');
// ---- día
celda(lunes).click(); await espera(150);
const oc=d.querySelector('#lista-dia .ocupacion');
ok(!!oc&&/38%/.test(oc.textContent)&&/3 h con citas de 8 h de atención/.test(oc.textContent),'página del día: "38%" y "3 h con citas de 8 h de atención"');
ok(d.querySelector('#lista-dia .ocupacion .oc-barra').style.width==='38%','página del día: barra al 38%');
d.getElementById('volver').click(); await espera(60);
celda(martes).click(); await espera(150);
ok(/1 h 30 min con citas de 8 h/.test(d.querySelector('#lista-dia .ocupacion').textContent),'martes en la página del día: "1 h 30 min con citas de 8 h"');
d.getElementById('volver').click(); await espera(60);
celda(miercoles).click(); await espera(150);
ok(/0%/.test(d.querySelector('#lista-dia .ocupacion').textContent),'día abierto sin citas válidas: la página del día dice 0%');
d.getElementById('volver').click(); await espera(60);
celda(domingo).click(); await espera(150);
ok(!d.querySelector('#lista-dia .ocupacion')&&/Día sin atención/.test(d.getElementById('lista-dia').textContent),'día cerrado: sin barra de ocupación, con el aviso de que no se atiende');
d.getElementById('volver').click(); await espera(60);
// ---- semana (la semana del lunes de prueba)
celda(lunes).click(); await espera(100); d.getElementById('volver').click(); await espera(60);
d.querySelector('#seg-vistas [data-v=semana]').click(); await espera(100);
const cabs=[...d.querySelectorAll('#semana-lista .sem-cab')].map(b=>b.textContent.replace(/\s+/g,' ').trim());
ok(cabs.length===7,'semana: siete días');
ok(/2 citas · 38%/.test(cabs[0]),'semana, lunes: "2 citas · 38%" ('+cabs[0]+')');
ok(/2 citas · 19%/.test(cabs[1]),'semana, martes: "2 citas · 19%" ('+cabs[1]+')');
ok(!/%/.test(cabs[2]),'semana, miércoles (solo cancelada): sin porcentaje ('+cabs[2]+')');
ok(/1 cita · 6%/.test(cabs[3]),'semana, jueves: "1 cita · 6%" ('+cabs[3]+')');
ok(/1 cita · 100%/.test(cabs[4]),'semana, viernes: "1 cita · 100%" ('+cabs[4]+')');
ok(/1 cita · 25%/.test(cabs[5]),'semana, sábado: "1 cita · 25%" ('+cabs[5]+')');
ok(/1 cita/.test(cabs[6])&&!/%/.test(cabs[6]),'semana, domingo cerrado: sin porcentaje ('+cabs[6]+')');

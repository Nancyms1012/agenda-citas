import { JSDOM } from 'jsdom';
import fs from 'fs';
const p=new URL('../public/', import.meta.url).pathname;
const ok=(c,m)=>{console.log(c?'ok':'FALLA',m); if(!c)process.exitCode=1};
for (const [archivo, esperados] of [['index.html',['e-clave','r-clave','n-clave','n-clave2','cu-correo-clave','cu-actual','cu-nueva']],['admin.html',['a-clave']]]) {
  const html=fs.readFileSync(p+archivo,'utf8').replace(/<script src="[^"]+"><\/script>/g,'').replace(/<link[^>]*stylesheet[^>]*>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://agenda.test/'});
  const d=dom.window.document;
  const sc=d.createElement('script'); sc.textContent=fs.readFileSync(p+'ver-clave.js','utf8'); d.body.appendChild(sc);
  const botones=d.querySelectorAll('.pass-ver');
  ok(botones.length===esperados.length,`${archivo}: ${botones.length} botones Ver (esperados ${esperados.length})`);
  for (const id of esperados) {
    const i=d.getElementById(id); const b=i.parentNode.querySelector('.pass-ver');
    ok(i.type==='password'&&b&&b.textContent==='Ver','  '+id+': empieza oculto');
    b.click(); ok(i.type==='text'&&b.textContent==='Ocultar'&&b.getAttribute('aria-label')==='Ocultar contraseña','  '+id+': se ve al tocar Ver');
    b.click(); ok(i.type==='password'&&b.textContent==='Ver','  '+id+': se oculta de nuevo');
  }
  const form=d.getElementById(esperados[0]).closest('form');
  ok(!!form && form.querySelectorAll('button[type=submit]').length>=1 && [...form.querySelectorAll('.pass-ver')].every(b=>b.type==='button'),`${archivo}: el botón Ver no envía el formulario`);
}

'use strict';
/* Administración: invitaciones, cuentas y paso de los datos de antes */
const $ = (s) => document.querySelector(s);
let clave = sessionStorage.getItem('agenda_admin') || ''; // solo mientras la pestaña esté abierta
let E = null;
// Códigos creados desde este navegador (se piden aparte porque la lista de KV tarda en mostrar los nuevos)
let recientes = JSON.parse(localStorage.getItem('agenda_admin_codigos') || '[]');
function mensajeCodigo(c) { return `Hola, te invito a usar la Agenda de Citas. Entrá a ${location.origin}/ , tocá "Crear cuenta" y usá este código de invitación: ${c}`; }

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg, mal) {
  const t = document.createElement('div'); t.className = 'toast' + (mal ? ' mal' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), mal ? 8000 : 3500); // los errores se quedan más tiempo
}
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
async function copiar(t) { try { await navigator.clipboard.writeText(t); toast('Copiado'); } catch (e) { prompt('Copiá:', t); } }
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api/admin/' + path, {
    method, headers: Object.assign({ 'x-clave': clave }, body ? { 'content-type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {}; try { j = await r.json(); } catch (e) { /* vacío */ }
  if (r.status === 401 || r.status === 429) { sessionStorage.removeItem('agenda_admin'); clave = ''; login(j.error); }
  if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status; throw e; }
  return j;
}
function login(msg) {
  $('#a-app').classList.add('oculto'); $('#a-tabs').classList.add('oculto'); $('#a-login').classList.remove('oculto');
  $('#a-error').textContent = msg || '';
}
$('#a-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  clave = $('#a-clave').value.trim();
  try { await cargar(); sessionStorage.setItem('agenda_admin', clave); } catch (err) { if (err.status !== 401) $('#a-error').textContent = err.message; }
});
$('#a-salir').addEventListener('click', () => { sessionStorage.removeItem('agenda_admin'); location.reload(); });
$('#a-recargar').addEventListener('click', () => cargar().catch((e) => toast(e.message, true)));

async function cargar() {
  E = await api('estado' + (recientes.length ? '?codigos=' + encodeURIComponent(recientes.join(',')) : ''));
  // dejar de recordar los que ya se usaron o se anularon (el servidor ya no los devuelve)
  recientes = recientes.filter((c) => E.invitaciones.some((i) => i.codigo === c)); localStorage.setItem('agenda_admin_codigos', JSON.stringify(recientes));
  $('#a-login').classList.add('oculto'); $('#a-app').classList.remove('oculto'); $('#a-tabs').classList.remove('oculto');
  pintar();
}
/* ---------- pestañas ---------- */
let pestana = sessionStorage.getItem('agenda_admin_tab') || 'cuentas';
function mostrarPestana(t) {
  const tab = document.querySelector(`#a-tabs button[data-tab="${t}"]`);
  if (!tab || tab.classList.contains('oculto')) t = 'cuentas'; // la pestaña "Datos de antes" puede no existir
  pestana = t; sessionStorage.setItem('agenda_admin_tab', t);
  document.querySelectorAll('#a-tabs button').forEach((b) => b.classList.toggle('activa', b.dataset.tab === t));
  document.querySelectorAll('#a-app section.vista').forEach((s) => s.classList.toggle('activa', s.id === 'a-' + t));
}
document.querySelectorAll('#a-tabs button').forEach((b) => b.addEventListener('click', () => mostrarPestana(b.dataset.tab)));
function contador(id, n) { const e = $(id); e.textContent = n; e.classList.toggle('oculto', !n); }

const fecha = (ts) => new Date(ts).toLocaleDateString('es-CR', { day: 'numeric', month: 'short', year: 'numeric' });

function pintar() {
  const base = location.origin + '/';
  // invitaciones
  $('#inv-lista').innerHTML = E.invitaciones.length ? E.invitaciones.map((i) => `
    <div class="sol-op"><div><strong style="font-family:monospace;font-size:1.05rem">${esc(i.codigo)}</strong> ${i.nota ? '· ' + esc(i.nota) : ''}<div class="det nota">creado ${fecha(i.creado)}</div></div>
      <div class="fila"><button class="btn sec chico" data-copiar="${esc(i.codigo)}">Copiar mensaje</button><button class="btn rojo chico" data-anular="${esc(i.codigo)}">Anular</button></div></div>`).join('')
    : '<p class="nota">No hay códigos sin usar.</p>';
  // cuentas
  $('#u-lista').innerHTML = E.usuarios.length ? E.usuarios.map((u) => `
    <div class="sol" data-uid="${esc(u.uid)}" style="border-left-color:${u.estado === 'activo' ? 'var(--verde)' : '#aaa'}">
      <div class="quien">${esc(u.negocio)} ${u.estado !== 'activo' ? `<span class="etiqueta gris">${esc(u.estado)}</span>` : ''}</div>
      <div class="det nota">${esc(u.email)} · desde ${fecha(u.creado)}</div>
      <div class="det nota">Enlace: <a href="${esc(base + u.enlace)}" target="_blank" rel="noopener">${esc(base + u.enlace)}</a></div>
      <div class="det nota">${u.citas} citas · ${u.solicitudes} solicitudes · ${u.fotos} fotos</div>
      <div class="acciones">
        ${u.estado === 'activo' ? '<button class="btn sec chico" data-acc="suspender">Suspender</button>' : u.estado === 'suspendido' ? '<button class="btn sec chico" data-acc="activar">Activar</button>' : ''}
        <button class="btn sec chico" data-acc="correo">Cambiar correo</button>
        <button class="btn sec chico" data-acc="reset">Enlace para contraseña nueva</button>
        <button class="btn rojo chico" data-acc="borrar">Borrar cuenta</button>
      </div>
    </div>`).join('') : '<p class="nota">Todavía no hay cuentas. Creá un código de invitación y usalo en la agenda con "Crear cuenta".</p>';
  contador('#b-cuentas', E.usuarios.length);
  contador('#b-inv', E.invitaciones.length);
  // datos de antes
  const L = E.legado;
  const mostrarLegado = L.hay && !L.migrado;
  $('#t-legado').classList.toggle('oculto', !mostrarLegado);
  $('#tab-antes').classList.toggle('oculto', !(L.hay || L.respaldo));
  $('#b-antes').classList.toggle('oculto', !mostrarLegado); // el "!" avisa que hay datos sin pasar
  if (mostrarLegado) {
    $('#legado-info').textContent = `Hay una agenda de antes de las cuentas${L.negocio ? ' ("' + L.negocio + '")' : ''} con ${L.citas} citas. Mientras no la pases a una cuenta, los enlaces que ya mandaste siguen funcionando, pero nadie la puede abrir desde el panel.`;
    const activas = E.usuarios.filter((u) => u.estado === 'activo');
    $('#legado-cuenta').innerHTML = activas.length ? activas.map((u) => `<option value="${esc(u.uid)}">${esc(u.negocio)} (${esc(u.email)})${u.citas ? ' · ya tiene citas' : ''}</option>`).join('') : '<option value="">Primero creá una cuenta</option>';
    $('#legado-pasar').disabled = !activas.length;
    if (L.enCurso) $('#legado-progreso').textContent = 'Hay un traspaso empezado. Tocá "Pasar datos" para terminarlo.';
  }
  // borrar datos de antes
  const hayAntes = L.hay || L.respaldo;
  $('#t-antes').classList.toggle('oculto', !hayAntes);
  if (hayAntes) {
    $('#antes-info').textContent = (L.hay
      ? `Hay una agenda de antes de las cuentas con ${L.citas} citas${L.migrado ? '' : ', que todavía no pasaste a ninguna cuenta'}, con sus fotos y solicitudes.`
      : '') + (L.respaldo ? ' Hay además un respaldo guardado de la agenda de antes (se creó al pasarla a una cuenta).' : '')
      + ' Si es de prueba, podés borrarlo. Las cuentas no se tocan. No se puede deshacer.';
  }
  $('#correo-info').textContent = E.correo
    ? 'Activado (Resend). Se usa para: (1) el enlace de "¿Olvidaste tu contraseña?" y (2) los recordatorios de citas: cada profesional recibe el resumen del día antes de su primera cita y el resumen de la semana los lunes (se configura en su Ajustes). Resend gratis permite 100 correos por día y 3.000 al mes.'
    : 'No activado. Sin correo: quien olvide su contraseña te tiene que pedir un enlace (botón "Enlace para contraseña nueva" en su cuenta) y NO se mandan los recordatorios de citas. Para activarlo, agregá en Cloudflare (Settings > Variables and Secrets) el secreto RESEND_API_KEY.';
  mostrarPestana(pestana);
}

$('#inv-crear').addEventListener('click', async () => {
  try {
    const j = await api('invitaciones', { method: 'POST', body: { nota: $('#inv-nota').value } });
    $('#inv-nota').value = '';
    recientes = [j.codigo, ...recientes.filter((c) => c !== j.codigo)].slice(0, 20); localStorage.setItem('agenda_admin_codigos', JSON.stringify(recientes));
    // se muestra de inmediato, sin esperar a la lista
    $('#inv-nuevo-codigo').textContent = j.codigo; $('#inv-nuevo').dataset.codigo = j.codigo; $('#inv-nuevo').classList.remove('oculto');
    await cargar();
  }
  catch (e) { toast(e.message, true); }
});
$('#inv-nuevo-copiar').addEventListener('click', () => copiar(mensajeCodigo($('#inv-nuevo').dataset.codigo)));
$('#inv-lista').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-copiar]'), x = e.target.closest('[data-anular]');
  if (c) copiar(mensajeCodigo(c.dataset.copiar));
  if (x && confirm('¿Anular este código?')) { try { await api('invitaciones/' + x.dataset.anular, { method: 'DELETE' }); await cargar(); } catch (err) { toast(err.message, true); } }
});
$('#u-lista').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-acc]'); if (!b) return;
  const u = E.usuarios.find((x) => x.uid === b.closest('[data-uid]').dataset.uid); if (!u) return;
  try {
    if (b.dataset.acc === 'suspender' && confirm(`¿Suspender a ${u.negocio}? No va a poder entrar y sus enlaces dejan de funcionar. Sus datos se conservan.`)) {
      await api(`usuarios/${u.uid}/estado`, { method: 'POST', body: { estado: 'suspendido' } }); await cargar();
    }
    if (b.dataset.acc === 'activar') { await api(`usuarios/${u.uid}/estado`, { method: 'POST', body: { estado: 'activo' } }); await cargar(); }
    if (b.dataset.acc === 'reset') {
      const j = await api(`usuarios/${u.uid}/reset`, { method: 'POST' });
      copiar(j.enlace); toast('Enlace copiado. Vence en 1 hora y sirve una vez.');
    }
    if (b.dataset.acc === 'correo') {
      const nuevo = prompt(`Correo actual de ${u.negocio}: ${u.email}\n\nEscribí el correo correcto:`, u.email);
      if (nuevo == null || !nuevo.trim()) return;
      await api(`usuarios/${u.uid}/correo`, { method: 'POST', body: { email: nuevo } });
      toast('Correo cambiado'); await cargar();
    }
    if (b.dataset.acc === 'borrar') {
      const conf = prompt(`Vas a borrar para siempre la cuenta de ${u.negocio} (${u.email}): citas, fotos, solicitudes y su enlace.\n\nSi solo escribió mal el correo, mejor cancelá y usá "Cambiar correo".\n\nPara confirmar, escribí BORRAR:`);
      if (conf == null) return;
      b.disabled = true;
      let j;
      let vueltas = 0;
      do {
        if (vueltas++) await pausa(1500); // el KV tarda en reflejar los borrados
        if (vueltas > 60) throw new Error('Tardó demasiado. Esperá un minuto y tocá "Borrar cuenta" de nuevo para terminar.');
        j = await api(`usuarios/${u.uid}/borrar`, { method: 'POST', body: { confirmar: conf } }); b.textContent = 'Borrando…';
      } while (j.pendiente);
      toast('Cuenta borrada'); await cargar();
    }
  } catch (err) { toast(err.message, true); b.disabled = false; }
});
$('#legado-pasar').addEventListener('click', async () => {
  const uid = $('#legado-cuenta').value;
  const u = E.usuarios.find((x) => x.uid === uid);
  if (!E.legado.enCurso && !confirm(`¿Pasar las ${E.legado.citas} citas de antes a la cuenta de ${u ? u.negocio : ''}?`)) return;
  $('#legado-pasar').disabled = true;
  let total = 0;
  try {
    let j;
    do {
      j = await api('migrar', { method: 'POST', body: { uid } });
      total += j.movidas || 0;
      $('#legado-progreso').textContent = `Pasando… ${total} fotos, ubicaciones y solicitudes.`;
    } while (j.pendiente);
    $('#legado-progreso').textContent = '';
    toast('Datos pasados'); await cargar();
  } catch (e) { toast(e.message, true); $('#legado-progreso').textContent = e.message; }
  $('#legado-pasar').disabled = false;
});

if (clave) cargar().catch((e) => login(e.status === 401 ? 'Clave incorrecta.' : e.message)); else login();

$('#antes-borrar').addEventListener('click', async () => {
  const t = prompt('Esto borra para siempre la agenda de antes de las cuentas (citas, fotos, solicitudes y su respaldo). Las cuentas no se tocan.\n\nPara confirmar, escribí BORRAR:');
  if (t == null) return;
  if (t.trim() !== 'BORRAR') { toast('No se borró nada: hay que escribir BORRAR', true); return; }
  $('#antes-borrar').disabled = true;
  let total = 0;
  try {
    let r;
    let vueltas = 0;
    do {
      if (vueltas++) await pausa(1500);
      if (vueltas > 60) throw new Error('Tardó demasiado. Esperá un minuto y tocá de nuevo para terminar.');
      r = await api('borrar-antes', { method: 'POST', body: { confirmar: 'BORRAR' } }); total += r.borradas || 0; $('#antes-msg').textContent = 'Borrando… ' + total;
    } while (r.pendiente);
    $('#antes-msg').textContent = ''; toast('Datos de antes borrados'); await cargar();
  } catch (e) { toast(e.message, true); $('#antes-msg').textContent = e.message; }
  $('#antes-borrar').disabled = false;
});

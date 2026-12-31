'use strict';
/* Agenda de Citas - panel de la persona que brinda el servicio */

const $ = (s) => document.querySelector(s);
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CAB = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const PLANTILLA = 'Hola {nombre}, te confirmo tu cita de {servicio} el {fecha} a las {hora}. En este enlace podés ver tu cita y subir fotos de referencia: {enlace}';
const PLANTILLA_VIEJA = 'Hola {nombre} 💅 Te confirmo tu cita de {servicio} el {fecha} a las {hora}. Si querés, podés subir fotos de los diseños que te gustan en este enlace: {enlace}';

let S = { rev: 0, config: null, citas: [], fotos: {}, ubic: {}, sol: [] };
let solPendiente = null; // solicitud que se está convirtiendo en cita
let sesion = localStorage.getItem('agenda_sesion') || '';
let cuenta = null; // { email, enlace, negocio }
let correoActivo = false; // el servidor tiene RESEND_API_KEY
localStorage.removeItem('agenda_clave'); // la clave única de antes ya no se usa
let vistas = JSON.parse(localStorage.getItem('agenda_vistas') || '{}');
let mes = new Date(); mes.setDate(1);
let diaSel = iso(new Date());
let editId = null;
let vista = localStorage.getItem('agenda_vista') || 'mes';
if (!['dia', 'semana', 'mes'].includes(vista)) vista = 'mes';
let volverA = null; // vista a la que regresa el botón Volver

/* ---------- utilidades ---------- */
function iso(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function fechaDe(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function dowDe(s) { return fechaDe(s).getDay(); }
function fechaLarga(s) { const d = fechaDe(s); return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`; }
function aMin(h) { const [a, b] = h.split(':').map(Number); return a * 60 + b; }
function deMin(n) { return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
function hora12(h) { const [a, b] = h.split(':').map(Number); const p = a >= 12 ? 'p. m.' : 'a. m.'; return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${p}`; }
function colones(n) { return '₡' + Number(n || 0).toLocaleString('es-CR'); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function nuevoToken() { const a = new Uint8Array(12); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function telWa(t) { const d = String(t || '').replace(/\D/g, ''); if (!d) return ''; return d.length === 8 ? '506' + d : d; }
function enlaceCita(c) { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'c.html?t=' + c.token; }
function mensajeWa(c) {
  const p = (S.config.plantilla || PLANTILLA);
  return p.replace(/\{nombre\}/g, c.nombre.split(' ')[0]).replace(/\{servicio\}/g, c.servicio)
    .replace(/\{fecha\}/g, fechaLarga(c.fecha)).replace(/\{hora\}/g, hora12(c.hora)).replace(/\{enlace\}/g, enlaceCita(c));
}
function hrefWa(c) {
  const n = telWa(c.telefono);
  return n ? `whatsapp://send?phone=${n}&text=${encodeURIComponent(mensajeWa(c))}` : ''; // abre la app directo
}
function toast(msg, mal) {
  const t = document.createElement('div');
  t.className = 'toast' + (mal ? ' mal' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
function estado(t) { $('#estado-guardado').textContent = t; }

/* ---------- configuración por defecto ---------- */
function configDefecto() {
  const horario = {};
  for (let i = 0; i < 7; i++) horario[i] = { abierto: i >= 1 && i <= 6, desde: '09:00', hasta: '18:00' };
  return {
    negocio: 'Agenda de Citas',
    intervalo: 30,
    horario,
    servicios: [
      { id: uid(), nombre: 'Manicure', precio: 8000, duracion: 60 },
      { id: uid(), nombre: 'Manicure en gel', precio: 12000, duracion: 90 },
      { id: uid(), nombre: 'Pedicure', precio: 10000, duracion: 60 },
      { id: uid(), nombre: 'Uñas acrílicas', precio: 20000, duracion: 120 },
    ],
    plantilla: PLANTILLA,
  };
}
function normalizarConfig() {
  const d = configDefecto();
  const c = S.config || {};
  c.negocio = c.negocio || d.negocio;
  c.intervalo = c.intervalo || 30;
  c.horario = c.horario || {};
  for (let i = 0; i < 7; i++) c.horario[i] = Object.assign({}, d.horario[i], c.horario[i] || {});
  c.servicios = Array.isArray(c.servicios) ? c.servicios : d.servicios;
  c.plantilla = c.plantilla || PLANTILLA;
  if (c.plantilla === PLANTILLA_VIEJA) c.plantilla = PLANTILLA; // la anterior traía el ícono de uñas
  c.perfil = c.perfil || {};
  c.recordatorios = Object.assign({ diario: true, minutosAntes: 60, semanal: true, horaSemanal: '07:00' }, c.recordatorios || {});
  if (c.solicitudesActivas === undefined) c.solicitudesActivas = true;
  S.config = c;
}

/* ---------- API ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method,
    headers: Object.assign(sesion ? { authorization: 'Bearer ' + sesion } : {}, body ? { 'content-type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {};
  try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  if (r.status === 401 && !path.startsWith('/api/auth/')) { sesion = ''; localStorage.removeItem('agenda_sesion'); mostrarLogin(j.error || 'Entrá de nuevo.'); }
  if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status; throw e; }
  return j;
}

let guardando = false, pendiente = false, reintentosGuardar = 0;
async function guardar() {
  if (guardando) { pendiente = true; return; }
  guardando = true; estado('Guardando…');
  try {
    const r = await api('/api/data', { method: 'PUT', body: { rev: S.rev, config: S.config, citas: S.citas } });
    S.rev = r.rev; reintentosGuardar = 0; estado('Guardado ✓');
  } catch (e) {
    if (e.status === 409) { alert(e.message); location.reload(); return; }
    estado('⚠️ Sin guardar'); toast(e.message + ' Se reintenta en unos segundos.', true);
    if (reintentosGuardar++ < 3) setTimeout(() => guardar(), 3000); // no dejar cambios sin guardar si fue un fallo pasajero
  } finally {
    guardando = false;
    if (pendiente) { pendiente = false; guardar(); }
  }
}

/* ---------- entrada y cuenta ---------- */
function urlBase() { return location.origin + '/'; }
function mostrarForm(id) {
  document.querySelectorAll('form.auth').forEach((f) => { f.classList.toggle('oculto', f.id !== id); f.querySelector('.error').textContent = ''; });
}
function mostrarLogin(msg) {
  $('#app').classList.add('oculto');
  $('#login').classList.remove('oculto');
  document.querySelectorAll('.enlace-base').forEach((e) => { e.textContent = urlBase().replace(/^https?:\/\//, ''); });
  const reset = new URLSearchParams(location.search).get('reset');
  mostrarForm(reset ? 'f-reset' : 'f-entrar');
  if (msg) $('#f-entrar .error').textContent = msg;
}
document.querySelectorAll('form.auth a[data-ir]').forEach((x) => x.addEventListener('click', (e) => { e.preventDefault(); mostrarForm(x.dataset.ir); }));
function slugDe(t) {
  return String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}
$('#r-negocio').addEventListener('input', () => { if (!$('#r-enlace').dataset.tocado) $('#r-enlace').value = slugDe($('#r-negocio').value); });
$('#r-enlace').addEventListener('input', () => { $('#r-enlace').dataset.tocado = '1'; });
$('#r-enlace').addEventListener('change', () => { $('#r-enlace').value = slugDe($('#r-enlace').value); });

async function entrarCon(form, ruta, body) {
  const err = form.querySelector('.error'), btn = form.querySelector('button[type=submit]');
  err.textContent = ''; btn.disabled = true;
  try {
    const j = await api(ruta, { method: 'POST', body });
    if (j.sesion) {
      sesion = j.sesion; localStorage.setItem('agenda_sesion', sesion);
      if (location.search) history.replaceState(null, '', location.pathname);
      await cargar();
    }
    return j;
  } catch (e) { err.textContent = e.message; return null; }
  finally { btn.disabled = false; }
}
$('#f-entrar').addEventListener('submit', (e) => {
  e.preventDefault();
  entrarCon(e.target, '/api/auth/login', { email: $('#e-email').value, clave: $('#e-clave').value });
});
$('#f-crear').addEventListener('submit', (e) => {
  e.preventDefault();
  $('#r-enlace').value = slugDe($('#r-enlace').value);
  entrarCon(e.target, '/api/auth/registro', {
    codigo: $('#r-codigo').value, negocio: $('#r-negocio').value, enlace: $('#r-enlace').value,
    email: $('#r-email').value, clave: $('#r-clave').value,
  });
});
$('#f-olvido').addEventListener('submit', async (e) => {
  e.preventDefault();
  const j = await entrarCon(e.target, '/api/auth/olvido', { email: $('#o-email').value });
  if (!j) return;
  const msg = e.target.querySelector('.error');
  msg.textContent = j.sinCorreo
    ? 'Todavía no está activado el envío de correos. Pedile a la administradora un enlace para cambiar tu contraseña.'
    : 'Si ese correo tiene cuenta, te llegó un enlace (revisá también la carpeta de spam). Vence en 1 hora.';
});
$('#f-reset').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('#n-clave').value !== $('#n-clave2').value) { e.target.querySelector('.error').textContent = 'Las dos contraseñas no son iguales.'; return; }
  entrarCon(e.target, '/api/auth/restablecer', { token: new URLSearchParams(location.search).get('reset'), clave: $('#n-clave').value });
});
$('#salir').addEventListener('click', async () => {
  try { await api('/api/auth/salir', { method: 'POST' }); } catch (e) { /* igual se sale */ }
  localStorage.removeItem('agenda_sesion'); sesion = ''; location.reload();
});
function pintarCuenta() {
  if (!cuenta) return;
  $('#cu-email').textContent = cuenta.email;
  $('#cu-enlace').value = cuenta.enlace;
  document.querySelectorAll('.enlace-base').forEach((e) => { e.textContent = urlBase().replace(/^https?:\/\//, ''); });
}
$('#cu-enlace-guardar').addEventListener('click', async () => {
  const v = slugDe($('#cu-enlace').value);
  if (v === cuenta.enlace) return;
  if (!confirm(`Tu enlace va a ser ${urlBase()}${v}\nEl anterior deja de funcionar. ¿Seguir?`)) { pintarCuenta(); return; }
  try { cuenta.enlace = (await api('/api/cuenta/enlace', { method: 'PUT', body: { enlace: v } })).enlace; pintarCuenta(); pintarSolicitudes(); toast('Enlace guardado'); }
  catch (e) { toast(e.message, true); pintarCuenta(); }
});
$('#cu-correo-guardar').addEventListener('click', async () => {
  try {
    const j = await api('/api/cuenta/correo', { method: 'POST', body: { email: $('#cu-correo-nuevo').value, clave: $('#cu-correo-clave').value } });
    cuenta.email = j.email; $('#cu-correo-nuevo').value = ''; $('#cu-correo-clave').value = '';
    pintarCuenta(); pintarRecordatorios(); toast('Correo cambiado');
  } catch (e) { toast(e.message, true); }
});
$('#cu-clave-guardar').addEventListener('click', async () => {
  try {
    await api('/api/cuenta/clave', { method: 'POST', body: { actual: $('#cu-actual').value, nueva: $('#cu-nueva').value } });
    $('#cu-actual').value = ''; $('#cu-nueva').value = ''; toast('Contraseña cambiada');
  } catch (e) { toast(e.message, true); }
});

async function cargar() {
  const j = await api('/api/data');
  S.rev = j.rev || 0; S.fotos = j.fotos || {}; S.ubic = j.ubicaciones || {}; S.sol = j.solicitudes || [];
  S.citas = j.citas || [];
  cuenta = j.cuenta || null; correoActivo = !!j.correoActivo;
  S.config = j.vacio ? Object.assign(configDefecto(), cuenta ? { negocio: cuenta.negocio } : {}) : j.config;
  normalizarConfig();
  $('#login').classList.add('oculto');
  $('#app').classList.remove('oculto');
  if (j.vacio) guardar();
  pintarTodo();
}

/* ---------- pestañas ---------- */
document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav.tabs button').forEach((x) => x.classList.toggle('activa', x === b));
  document.querySelectorAll('section.vista').forEach((s) => s.classList.toggle('activa', s.id === 'v-' + b.dataset.vista));
}));

function pintarTodo() {
  document.title = S.config.negocio;
  $('#titulo-negocio').textContent = S.config.negocio;
  pintarCabecera(); pintarVista(); pintarServicios(); pintarAjustes(); pintarSolicitudes(); pintarCuenta();
}

/* ---------- calendario ---------- */
function citasDe(fecha) {
  return S.citas.filter((c) => c.fecha === fecha).sort((a, b) => a.hora.localeCompare(b.hora));
}
function enlacesUbic(u) {
  if (!u) return [];
  if (u.lat != null) return [
    ['Waze', `https://waze.com/ul?ll=${u.lat},${u.lng}&navigate=yes`],
    ['Maps', `https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}`],
  ];
  return [[/waze/i.test(u.link) ? 'Waze' : 'Mapa', u.link]];
}
function nuevasFotos(c) { return (S.fotos[c.token] || 0) > (vistas[c.token] || 0); }

/* Ocupación de un día = minutos con citas ÷ minutos de tu horario de ese día.
   No cuenta las canceladas ni el tiempo fuera del horario, y si dos citas se traslapan ese tiempo se cuenta una sola vez.
   Devuelve null si el día no se atiende. */
function ocupacion(fecha) {
  const h = S.config.horario[dowDe(fecha)];
  if (!h || !h.abierto) return null;
  const ini = aMin(h.desde), fin = aMin(h.hasta), total = fin - ini;
  if (total <= 0) return null;
  const tramos = citasDe(fecha).filter((c) => c.estado !== 'cancelada')
    .map((c) => [Math.max(ini, aMin(c.hora)), Math.min(fin, aMin(c.hora) + (+c.duracion || 0))])
    .filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  let ocupados = 0, cursor = ini;
  for (const [x, y] of tramos) { if (y <= cursor) continue; ocupados += y - Math.max(x, cursor); cursor = y; }
  return { pct: Math.round((100 * ocupados) / total), ocupados, total };
}
function duracionTxt(min) { const h = Math.floor(min / 60), m = min % 60; return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`; }

function pintarCalendario() {
  const y = mes.getFullYear(), m = mes.getMonth();
  $('#mes-titulo').textContent = `${MESES[m]} ${y}`;
  const hoy = iso(new Date());
  let html = DIAS_CAB.map((d) => `<div class="dow">${d}</div>`).join('');
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  for (let i = 0; i < offset; i++) html += '<div class="dia vacio"></div>';
  const total = new Date(y, m + 1, 0).getDate();
  const porFecha = {};
  S.citas.forEach((c) => { if (c.estado !== 'cancelada') (porFecha[c.fecha] = porFecha[c.fecha] || []).push(c); });
  for (let d = 1; d <= total; d++) {
    const f = iso(new Date(y, m, d));
    const lista = porFecha[f] || [];
    const cerrado = !S.config.horario[dowDe(f)].abierto;
    const cls = ['dia', cerrado ? 'cerrado' : '', f === hoy ? 'hoy' : '', f === diaSel ? 'sel' : ''].join(' ');
    const oc = ocupacion(f);
    const barra = oc && oc.pct > 0 ? `<span class="oc">${oc.pct}%</span><span class="oc-barra" style="width:${Math.min(oc.pct, 100)}%"></span>` : '';
    html += `<button class="${cls}" data-f="${f}" ${oc ? `title="Ocupación: ${oc.pct}%"` : ''}>${d}${lista.some(nuevasFotos) ? '<span class="cam">📷</span>' : ''}${lista.length ? `<span class="n">${lista.length}</span>` : ''}${barra}</button>`;
  }
  $('#cal').innerHTML = html;

  const delMes = S.citas.filter((c) => c.fecha.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`) && c.estado !== 'cancelada');
  const real = delMes.filter((c) => c.estado === 'realizada');
  $('#resumen-mes').textContent = `${delMes.length} citas este mes · ${real.length} realizadas · ${colones(real.reduce((s, c) => s + (+c.precio || 0), 0))} cobrado`;
}
$('#cal').addEventListener('click', (e) => {
  const b = e.target.closest('.dia[data-f]');
  if (!b) return;
  abrirDia(b.dataset.f, 'mes');
});
$('#mes-ant').addEventListener('click', () => { mes.setMonth(mes.getMonth() - 1); pintarVista(); });
$('#mes-sig').addEventListener('click', () => { mes.setMonth(mes.getMonth() + 1); pintarVista(); });

/* ---------- vistas: día / semana / mes ---------- */
function sumarDias(f, n) { const d = fechaDe(f); d.setDate(d.getDate() + n); return iso(d); }
function irAFecha(f) { diaSel = f; const d = fechaDe(f); mes = new Date(d.getFullYear(), d.getMonth(), 1); }

function setVista(v, desde) {
  vista = v; volverA = desde || null;
  if (!desde) localStorage.setItem('agenda_vista', v);
  pintarVista();
}
function abrirDia(f, desde) { irAFecha(f); setVista('dia', desde); $('#panel-dia').scrollTop = 0; }

function pintarVista() {
  pintarCalendario(); pintarSemana(); pintarDia();
  const flot = vista === 'dia' && !!volverA; // día abierto como página temporal
  $('#panel-mes').classList.toggle('oculto', !(vista === 'mes' || (flot && volverA === 'mes')));
  $('#panel-semana').classList.toggle('oculto', !(vista === 'semana' || (flot && volverA === 'semana')));
  $('#panel-dia').classList.toggle('oculto', vista !== 'dia');
  $('#panel-dia').classList.toggle('flotante', flot);
  $('#flot-cab').classList.toggle('oculto', !flot);
  document.body.classList.toggle('sin-scroll', flot);
  document.querySelectorAll('#seg-vistas button').forEach((b) => b.classList.toggle('activa', b.dataset.v === (flot ? volverA : vista)));
}

function pintarSemana() {
  const d0 = fechaDe(diaSel); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
  const ini = iso(d0), fin = sumarDias(ini, 6);
  const di = fechaDe(ini), df = fechaDe(fin);
  const corto = (d) => `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;
  $('#sem-titulo').textContent = `${corto(di)} – ${corto(df)} ${df.getFullYear()}`;
  const hoy = iso(new Date());
  let html = '';
  for (let i = 0; i < 7; i++) {
    const f = sumarDias(ini, i);
    const cerrado = !S.config.horario[dowDe(f)].abierto;
    const lista = citasDe(f);
    const nCitas = lista.filter((c) => c.estado !== 'cancelada').length;
    const oc = ocupacion(f);
    const resumen = [nCitas ? `${nCitas} ${nCitas === 1 ? 'cita' : 'citas'}` : '', oc && oc.pct > 0 ? `${oc.pct}%` : ''].filter(Boolean).join(' · ');
    html += `<div class="sem-dia ${cerrado ? 'cerrado' : ''} ${f === hoy ? 'hoy' : ''}">
      <button class="sem-cab" data-f="${f}"><span>${fechaLarga(f)}</span><span>${resumen}</span></button>
      ${lista.map((c) => `<button class="sem-cita ${esc(c.estado)}" data-f="${f}"><span class="h">${hora12(c.hora)}</span>${esc(c.nombre)} · ${esc(c.servicio)}${nuevasFotos(c) ? ' 📷' : ''}${c.estado === 'realizada' ? ' ✔' : ''}${S.ubic[c.token] ? ' 📍' : ''}${c.domicilio ? `<span class="dom">🏠 ${esc(c.domicilio)}</span>` : ''}</button>`).join('')
        || `<div class="sem-vacia">${cerrado ? 'Sin atención' : 'Sin citas'}</div>`}
    </div>`;
  }
  $('#semana-lista').innerHTML = html;
}
$('#semana-lista').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (b) abrirDia(b.dataset.f, 'semana');
});
$('#sem-ant').addEventListener('click', () => { irAFecha(sumarDias(diaSel, -7)); pintarVista(); });
$('#sem-sig').addEventListener('click', () => { irAFecha(sumarDias(diaSel, 7)); pintarVista(); });
$('#dia-ant').addEventListener('click', () => { irAFecha(sumarDias(diaSel, -1)); pintarVista(); });
$('#dia-sig').addEventListener('click', () => { irAFecha(sumarDias(diaSel, 1)); pintarVista(); });
['#ir-hoy', '#ir-hoy-sem', '#ir-hoy-dia'].forEach((s) => $(s).addEventListener('click', () => { irAFecha(iso(new Date())); pintarVista(); }));
$('#volver').addEventListener('click', () => setVista(volverA || 'mes'));
$('#nueva-cita-dia').addEventListener('click', () => abrirCita(null));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && vista === 'dia' && volverA && !document.querySelector('dialog[open]')) setVista(volverA); });
document.querySelectorAll('#seg-vistas button').forEach((b) => b.addEventListener('click', () => {
  if (vista === 'mes') { // si se navegó a otro mes, las vistas día/semana parten de ese mes
    const hoy = iso(new Date()), d = fechaDe(diaSel);
    if (d.getMonth() !== mes.getMonth() || d.getFullYear() !== mes.getFullYear()) diaSel = hoy.startsWith(iso(mes).slice(0, 7)) ? hoy : iso(mes);
  }
  setVista(b.dataset.v);
}));

/* ---------- citas del día ---------- */
function pintarDia() {
  $('#dia-titulo').textContent = fechaLarga(diaSel);
  const lista = citasDe(diaSel);
  const h = S.config.horario[dowDe(diaSel)];
  let html = h.abierto ? '' : '<p class="nota">Día sin atención según tu horario.</p>';
  const oc = ocupacion(diaSel);
  if (oc) html += `<div class="ocupacion"><div class="ocupacion-cab"><span>Ocupación</span><strong>${oc.pct}%</strong></div><div class="ocupacion-fondo"><span class="oc-barra" style="width:${Math.min(oc.pct, 100)}%"></span></div><div class="nota">${duracionTxt(oc.ocupados)} con citas de ${duracionTxt(oc.total)} de atención</div></div>`;
  if (!lista.length) html += '<div class="vacio-msg">No hay citas este día.</div>';
  html += lista.map((c) => {
    const fin = deMin(aMin(c.hora) + (+c.duracion || 0));
    const n = S.fotos[c.token] || 0;
    const wa = hrefWa(c);
    const et = c.estado === 'realizada' ? '<span class="etiqueta verde">Realizada</span>' : c.estado === 'cancelada' ? '<span class="etiqueta gris">Cancelada</span>' : '';
    return `<div class="cita ${esc(c.estado)}" data-id="${esc(c.id)}">
      <div><span class="hora">${hora12(c.hora)} – ${hora12(fin)}</span>${et}</div>
      <div class="quien">${esc(c.nombre)}</div>
      <div class="det">${esc(c.servicio)}${c.precio ? ' · ' + colones(c.precio) : ''}${c.telefono ? ' · ' + esc(c.telefono) : ''}</div>
      ${c.aDomicilio && !c.domicilio ? '<div class="det">🏠 A domicilio (sin dirección todavía)</div>' : ''}
      ${c.domicilio ? `<div class="det">🏠 ${esc(c.domicilio)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.domicilio)}" target="_blank" rel="noopener">Ver mapa</a></div>` : ''}
      ${S.ubic[c.token] ? `<div class="ubic-cita">📍 <strong>Ubicación de la clienta:</strong> ${enlacesUbic(S.ubic[c.token]).map(([n, h]) => `<a class="btn sec chico" target="_blank" rel="noopener" href="${esc(h)}">Abrir en ${n}</a>`).join(' ')}${S.ubic[c.token].referencias ? `<div class="det">Señas: ${esc(S.ubic[c.token].referencias)}</div>` : ''}</div>` : ''}
      ${c.notas ? `<div class="det">📝 ${esc(c.notas)}</div>` : ''}
      <div class="acciones">
        ${wa ? `<a class="btn verde chico" href="${esc(wa)}">WhatsApp</a>` : ''}
        <button class="btn sec chico" data-acc="enlace">🔗 Enlace</button>
        <button class="btn sec chico" data-acc="fotos">📷 Fotos (${n})${nuevasFotos(c) ? '<span class="etiqueta nueva">nuevas</span>' : ''}</button>
        <button class="btn sec chico" data-acc="editar">Editar</button>
        ${c.estado === 'pendiente' ? '<button class="btn sec chico" data-acc="realizada">✔ Realizada</button>' : ''}
        <button class="btn rojo chico" data-acc="eliminar">Eliminar</button>
      </div>
    </div>`;
  }).join('');
  $('#lista-dia').innerHTML = html;
}

$('#lista-dia').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-acc]');
  if (!btn) return;
  const c = S.citas.find((x) => x.id === btn.closest('.cita').dataset.id);
  if (!c) return;
  const acc = btn.dataset.acc;
  if (acc === 'editar') abrirCita(c);
  if (acc === 'realizada') { c.estado = 'realizada'; guardar(); pintarVista(); }
  if (acc === 'enlace') copiar(enlaceCita(c));
  if (acc === 'fotos') abrirFotos(c);
  if (acc === 'eliminar') {
    if (!confirm(`¿Eliminar la cita de ${c.nombre}? También se borran sus fotos y su ubicación.`)) return;
    try { await api('/api/fotos/' + c.token, { method: 'DELETE' }); } catch (err) { /* sigue */ }
    try { await api('/api/ubicacion/' + c.token, { method: 'DELETE' }); } catch (err) { /* sigue */ }
    delete S.ubic[c.token];
    S.citas = S.citas.filter((x) => x !== c); delete S.fotos[c.token];
    guardar(); pintarVista();
  }
});

async function copiar(t) {
  try { await navigator.clipboard.writeText(t); toast('Enlace copiado'); }
  catch (e) { prompt('Copiá el enlace:', t); }
}

/* ---------- formulario de cita ---------- */
function slots(fecha, dur, incluir) {
  const h = S.config.horario[dowDe(fecha)];
  const paso = +S.config.intervalo || 30;
  const cerrado = !h.abierto;
  const ini = cerrado ? 360 : aMin(h.desde), fin = cerrado ? 1260 : aMin(h.hasta);
  let out = [];
  for (let t = ini; t + dur <= fin; t += paso) out.push(deMin(t));
  if (!out.length) for (let t = ini; t < fin; t += paso) out.push(deMin(t));
  if (incluir && !out.includes(incluir)) { out.push(incluir); out.sort(); }
  return { out, cerrado, fin };
}
function pintarHoras(seleccion) {
  const fecha = $('#c-fecha').value;
  if (!fecha) { $('#c-hora').innerHTML = ''; return; }
  const dur = +$('#c-dur').value || 30;
  const prev = seleccion || $('#c-hora').value;
  const { out } = slots(fecha, dur, prev);
  $('#c-hora').innerHTML = out.map((h) => `<option value="${h}">${hora12(h)}</option>`).join('');
  if (prev && out.includes(prev)) $('#c-hora').value = prev;
  avisoCita();
}
function avisoCita() {
  const fecha = $('#c-fecha').value, hora = $('#c-hora').value, dur = +$('#c-dur').value || 0;
  let msg = '';
  if (fecha) {
    const h = S.config.horario[dowDe(fecha)];
    if (!h.abierto) msg = 'Ese día no se atiende según tu horario.';
    else if (hora && aMin(hora) + dur > aMin(h.hasta)) msg = `La cita termina después del cierre (${hora12(h.hasta)}).`;
    else if (hora && aMin(hora) < aMin(h.desde)) msg = `La cita empieza antes de la apertura (${hora12(h.desde)}).`;
  }
  $('#c-aviso').textContent = msg ? '⚠️ ' + msg : '';
}
function pintarSelectServicio(c) {
  const opts = S.config.servicios.map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)}</option>`);
  opts.push('<option value="">Otro (personalizado)</option>');
  $('#c-servicio').innerHTML = opts.join('');
  const m = c && S.config.servicios.find((s) => s.id === c.servicioId);
  $('#c-servicio').value = m ? m.id : (c ? '' : (S.config.servicios[0] ? S.config.servicios[0].id : ''));
}
function abrirCita(c) {
  editId = c ? c.id : null;
  solPendiente = null;
  $('#cita-titulo').textContent = c ? 'Editar cita' : 'Nueva cita';
  pintarSelectServicio(c);
  $('#c-nombre').value = c ? c.nombre : '';
  $('#c-tel').value = c ? c.telefono || '' : '';
  $('#c-fecha').value = c ? c.fecha : diaSel;
  $('#c-estado').value = c ? c.estado : 'pendiente';
  $('#c-notas').value = c ? c.notas || '' : '';
  $('#c-domicilio').value = c ? c.domicilio || '' : '';
  $('#c-adom').checked = !!(c && (c.aDomicilio || c.domicilio));
  mostrarDomicilio();
  if (c) { $('#c-dur').value = c.duracion; $('#c-precio').value = c.precio || ''; }
  else aplicarServicio();
  pintarHoras(c ? c.hora : '');
  $('#dlg-cita').showModal();
}
function aplicarServicio() {
  const s = S.config.servicios.find((x) => x.id === $('#c-servicio').value);
  if (s) { $('#c-dur').value = s.duracion; $('#c-precio').value = s.precio; }
  else if (!$('#c-dur').value) $('#c-dur').value = 60;
}
$('#c-servicio').addEventListener('change', () => { aplicarServicio(); pintarHoras(); });
$('#c-fecha').addEventListener('change', () => pintarHoras());
$('#c-dur').addEventListener('change', () => pintarHoras());
$('#c-hora').addEventListener('change', avisoCita);
function mostrarDomicilio() { $('#c-dom-box').classList.toggle('oculto', !$('#c-adom').checked); }
$('#c-adom').addEventListener('change', () => { mostrarDomicilio(); if ($('#c-adom').checked) $('#c-domicilio').focus(); });
$('#nueva-cita').addEventListener('click', () => abrirCita(null));
$('#c-cancelar').addEventListener('click', () => $('#dlg-cita').close());

$('#form-cita').addEventListener('submit', (e) => {
  e.preventDefault();
  const fecha = $('#c-fecha').value, hora = $('#c-hora').value, dur = +$('#c-dur').value;
  const estadoC = $('#c-estado').value;
  if (!hora) { toast('Elegí una hora', true); return; }
  if (estadoC !== 'cancelada') {
    const ini = aMin(hora), fin = ini + dur;
    const choque = S.citas.find((x) => x.id !== editId && x.fecha === fecha && x.estado !== 'cancelada' && ini < aMin(x.hora) + (+x.duracion) && fin > aMin(x.hora));
    if (choque && !confirm(`Se traslapa con la cita de ${choque.nombre} (${hora12(choque.hora)}). ¿Guardar igual?`)) return;
  }
  const sId = $('#c-servicio').value;
  const srv = S.config.servicios.find((s) => s.id === sId);
  const previa = editId ? S.citas.find((x) => x.id === editId) : null;
  const datos = {
    nombre: $('#c-nombre').value.trim(),
    telefono: $('#c-tel').value.trim(),
    servicioId: sId,
    servicio: srv ? srv.nombre : (previa && !previa.servicioId ? previa.servicio : (previa && previa.servicio) || 'Personalizado'),
    fecha, hora, duracion: dur,
    precio: +$('#c-precio').value || 0,
    estado: estadoC,
    notas: $('#c-notas').value.trim(),
    aDomicilio: $('#c-adom').checked,
    domicilio: $('#c-adom').checked ? $('#c-domicilio').value.trim() : '',
  };
  const solId = previa ? null : solPendiente;
  solPendiente = null;
  let c;
  if (previa) { Object.assign(previa, datos); c = previa; }
  else { c = Object.assign({ id: uid(), token: nuevoToken() }, datos); S.citas.push(c); }
  $('#dlg-cita').close();
  diaSel = fecha; const d = fechaDe(fecha); mes = new Date(d.getFullYear(), d.getMonth(), 1);
  guardar(); pintarVista();
  if (solId) convertirSolicitud(solId, c);
  if (!previa) mostrarListo(c);
});

function mostrarListo(c) {
  const wa = hrefWa(c);
  const a = $('#listo-wa');
  if (wa) { a.href = wa; a.classList.remove('oculto'); } else { a.classList.add('oculto'); }
  $('#dlg-listo').showModal();
}
$('#listo-cerrar').addEventListener('click', () => $('#dlg-listo').close());
$('#listo-wa').addEventListener('click', () => setTimeout(() => $('#dlg-listo').close(), 300));

/* ---------- fotos ---------- */
async function abrirFotos(c) {
  $('#fotos-titulo').textContent = `Fotos de ${c.nombre}`;
  $('#fotos-nota').textContent = 'Cargando…';
  $('#fotos-grid').innerHTML = '';
  $('#dlg-fotos').showModal();
  try {
    const j = await api('/api/fotos/' + c.token);
    S.fotos[c.token] = j.fotos.length; vistas[c.token] = j.fotos.length;
    localStorage.setItem('agenda_vistas', JSON.stringify(vistas));
    const nota = (j.fotos.find((f) => f.nota) || {}).nota;
    $('#fotos-nota').textContent = j.fotos.length ? (nota ? `Nota de la clienta: ${nota}` : 'Tocá una foto para verla grande.') : 'Todavía no ha subido fotos.';
    $('#fotos-grid').innerHTML = j.fotos.map((f) => `<div class="f"><img src="${f.data}" alt="Foto de referencia" data-id="${esc(f.id)}"><button class="x" data-del="${esc(f.id)}" aria-label="Borrar">✕</button></div>`).join('');
    $('#fotos-grid').dataset.token = c.token;
    pintarVista();
  } catch (e) { $('#fotos-nota').textContent = e.message; }
}
$('#fotos-grid').addEventListener('click', async (e) => {
  const token = $('#fotos-grid').dataset.token;
  const img = e.target.closest('img');
  if (img) {
    const lb = document.createElement('div');
    lb.className = 'lightbox';
    const im = document.createElement('img'); im.src = img.src;
    lb.appendChild(im); lb.addEventListener('click', () => lb.remove());
    document.body.appendChild(lb);
  }
  const del = e.target.closest('button[data-del]');
  if (del && confirm('¿Borrar esta foto?')) {
    try {
      await api(`/api/fotos/${token}/${del.dataset.del}`, { method: 'DELETE' });
      del.closest('.f').remove();
      S.fotos[token] = Math.max(0, (S.fotos[token] || 1) - 1); vistas[token] = S.fotos[token];
      localStorage.setItem('agenda_vistas', JSON.stringify(vistas));
      pintarVista();
    } catch (err) { toast(err.message, true); }
  }
});
$('#fotos-cerrar').addEventListener('click', () => $('#dlg-fotos').close());

/* ---------- servicios ---------- */
function pintarServicios() {
  $('#lista-servicios').innerHTML = S.config.servicios.map((s, i) => `
    <div class="srv-fila">
      <input type="text" value="${esc(s.nombre)}" data-i="${i}" data-k="nombre" maxlength="60" aria-label="Nombre">
      <input type="number" value="${+s.precio || 0}" data-i="${i}" data-k="precio" min="0" step="500" aria-label="Precio">
      <input type="number" value="${+s.duracion || 30}" data-i="${i}" data-k="duracion" min="5" step="5" aria-label="Minutos">
      <button class="icono-btn" data-del="${i}" aria-label="Eliminar">🗑️</button>
    </div>`).join('') || '<p class="nota">No hay servicios todavía.</p>';
}
$('#lista-servicios').addEventListener('change', (e) => {
  const i = e.target.dataset.i;
  if (i == null) return;
  const k = e.target.dataset.k;
  S.config.servicios[i][k] = k === 'nombre' ? e.target.value.trim() : +e.target.value || 0;
  guardar();
});
$('#lista-servicios').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-del]');
  if (!b) return;
  const s = S.config.servicios[b.dataset.del];
  if (!confirm(`¿Eliminar "${s.nombre}"? Las citas ya creadas conservan su nombre.`)) return;
  S.config.servicios.splice(b.dataset.del, 1);
  guardar(); pintarServicios();
});
$('#add-servicio').addEventListener('click', () => {
  S.config.servicios.push({ id: uid(), nombre: 'Nuevo servicio', precio: 0, duracion: 60 });
  guardar(); pintarServicios();
});

/* ---------- ajustes ---------- */
function pintarAjustes() {
  pintarModo();
  pintarPerfil();
  pintarRecordatorios();
  $('#aj-negocio').value = S.config.negocio;
  $('#aj-intervalo').value = String(S.config.intervalo);
  $('#aj-plantilla').value = S.config.plantilla;
  $('#aj-horario').innerHTML = ORDEN_SEMANA.map((d) => {
    const h = S.config.horario[d];
    return `<div class="hor-fila">
      <label><input type="checkbox" data-d="${d}" data-k="abierto" ${h.abierto ? 'checked' : ''}> ${DIAS[d]}</label>
      <input type="time" data-d="${d}" data-k="desde" value="${h.desde}" ${h.abierto ? '' : 'disabled'}>
      <input type="time" data-d="${d}" data-k="hasta" value="${h.hasta}" ${h.abierto ? '' : 'disabled'}>
    </div>`;
  }).join('');
}
$('#aj-horario').addEventListener('change', (e) => {
  const d = e.target.dataset.d, k = e.target.dataset.k;
  if (d == null) return;
  const h = S.config.horario[d];
  if (k === 'abierto') h.abierto = e.target.checked;
  else if (e.target.value) h[k] = e.target.value;
  if (aMin(h.hasta) <= aMin(h.desde)) { toast('La hora de cierre debe ser después de la apertura', true); h.hasta = deMin(Math.min(aMin(h.desde) + 60, 1439)); }
  guardar(); pintarAjustes(); pintarVista();
});
$('#aj-negocio').addEventListener('change', (e) => {
  S.config.negocio = e.target.value.trim() || 'Agenda de Citas';
  guardar(); pintarTodo();
});
$('#aj-intervalo').addEventListener('change', (e) => { S.config.intervalo = +e.target.value; guardar(); });
$('#aj-plantilla').addEventListener('change', (e) => { S.config.plantilla = e.target.value.trim() || PLANTILLA; guardar(); pintarVista(); });

/* ---------- sincronizar calendario ---------- */
function pintarEnlaceCal(t) {
  const url = `${location.origin}/api/feed/${t}.ics`;
  $('#cal-url').value = url;
  $('#cal-webcal').href = url.replace(/^https?:/, 'webcal:');
  $('#cal-gcal').href = 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(url.replace(/^https?:/, 'webcal:'));
  $('#cal-box').classList.remove('oculto');
  $('#cal-mostrar').classList.add('oculto');
}
$('#cal-mostrar').addEventListener('click', async () => {
  try { pintarEnlaceCal((await api('/api/calendario')).token); } catch (e) { toast(e.message, true); }
});
$('#cal-copiar').addEventListener('click', () => copiar($('#cal-url').value));
$('#cal-regenerar').addEventListener('click', async () => {
  if (!confirm('El enlace actual dejará de funcionar y tendrás que volver a suscribir tus calendarios. ¿Continuar?')) return;
  try { pintarEnlaceCal((await api('/api/calendario/regenerar', { method: 'POST' })).token); toast('Enlace nuevo generado'); }
  catch (e) { toast(e.message, true); }
});

/* ---------- solicitudes (enlace para pedir cita) ---------- */
function enlacePublico() { return urlBase() + (cuenta ? cuenta.enlace : ''); }
function durServicio(id) { const s = S.config.servicios.find((x) => x.id === id); return s ? +s.duracion : 60; }
function choqueCon(fecha, hora, dur) {
  const ini = aMin(hora), fin = ini + dur;
  return S.citas.find((x) => x.fecha === fecha && x.estado !== 'cancelada' && ini < aMin(x.hora) + (+x.duracion) && fin > aMin(x.hora));
}
function pintarSolicitudes() {
  const n = S.sol.length;
  $('#sol-badge').textContent = n; $('#sol-badge').classList.toggle('oculto', !n);
  $('#pub-abrir').href = enlacePublico();
  $('#pub-apagado').classList.toggle('oculto', S.config.solicitudesActivas !== false);
  if (!n) { $('#lista-sol').innerHTML = '<div class="vacio-msg">No hay solicitudes pendientes.</div>'; return; }
  $('#lista-sol').innerHTML = S.sol.map((s) => {
    const dur = durServicio(s.servicioId);
    const ops = s.opciones.map((o, i) => {
      const ch = choqueCon(o.fecha, o.hora, dur);
      const cerrado = !S.config.horario[dowDe(o.fecha)].abierto;
      return `<div class="sol-op"><div><strong>${i + 1}.</strong> ${fechaLarga(o.fecha)}, ${hora12(o.hora)}
        ${ch ? `<span class="etiqueta gris">ocupado: ${esc(ch.nombre)}</span>` : ''}${cerrado ? '<span class="etiqueta gris">día cerrado</span>' : ''}</div>
        <button class="btn chico" data-acc="agendar" data-op="${i}">Agendar</button></div>`;
    }).join('');
    const recibida = new Date(s.ts).toLocaleString('es-CR', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<div class="sol" data-id="${esc(s.id)}">
      <div class="quien">${esc(s.nombre)}</div>
      <div class="det">${esc(s.servicio)} · ${esc(s.telefono)} · recibida ${esc(recibida)}</div>
      ${s.aDomicilio ? `<div class="det">🏠 A domicilio${s.domicilio ? ': ' + esc(s.domicilio) : ''}</div>` : ''}
      ${s.ubicacion ? `<div class="ubic-cita">📍 ${enlacesUbic(s.ubicacion).map(([n, h]) => `<a class="btn sec chico" target="_blank" rel="noopener" href="${esc(h)}">Abrir en ${n}</a>`).join(' ')}${s.ubicacion.referencias ? `<div class="det">Señas: ${esc(s.ubicacion.referencias)}</div>` : ''}</div>` : ''}
      ${s.notas ? `<div class="det">📝 ${esc(s.notas)}</div>` : ''}
      ${s.fotos ? `<button class="btn sec chico" data-acc="fotos" style="margin-top:.4rem">📷 Ver fotos (${s.fotos})</button>` : ''}
      <div style="margin-top:.4rem">${ops}</div>
      <div class="acciones">
        ${telWa(s.telefono) ? `<a class="btn verde chico" href="${esc(waSolicitud(s))}">WhatsApp</a>` : ''}
        <button class="btn rojo chico" data-acc="descartar">Descartar</button>
      </div>
    </div>`;
  }).join('');
}
function waSolicitud(s) {
  const txt = `Hola ${s.nombre.split(' ')[0]}, recibí tu solicitud de cita de ${s.servicio}. `;
  return `whatsapp://send?phone=${telWa(s.telefono)}&text=${encodeURIComponent(txt)}`;
}
function agendarSolicitud(s, i) {
  const o = s.opciones[i];
  abrirCita(null);
  $('#cita-titulo').textContent = 'Agendar solicitud';
  $('#c-nombre').value = s.nombre;
  $('#c-tel').value = s.telefono;
  if (S.config.servicios.some((x) => x.id === s.servicioId)) $('#c-servicio').value = s.servicioId;
  else $('#c-servicio').value = '';
  aplicarServicio();
  $('#c-fecha').value = o.fecha;
  $('#c-notas').value = s.notas || '';
  $('#c-adom').checked = !!s.aDomicilio; $('#c-domicilio').value = s.domicilio || ''; mostrarDomicilio();
  pintarHoras(o.hora);
  solPendiente = s.id; // al guardar la cita, la solicitud se quita de la lista
}
async function convertirSolicitud(id, c) {
  try {
    const r = await api(`/api/solicitudes/${encodeURIComponent(id)}/convertir`, { method: 'POST', body: { token: c.token, fecha: c.fecha } });
    if (r.fotos) S.fotos[c.token] = (S.fotos[c.token] || 0) + r.fotos; // quedan marcadas como nuevas
    if (r.ubicacion) S.ubic[c.token] = r.ubicacion;
    S.sol = S.sol.filter((x) => x.id !== id);
    pintarSolicitudes(); pintarVista();
  } catch (e) { toast('La cita se guardó, pero no se pudieron pasar las fotos: ' + e.message, true); }
}
async function verFotosSolicitud(s) {
  $('#fotos-titulo').textContent = `Fotos de ${s.nombre}`;
  $('#fotos-nota').textContent = 'Cargando…';
  $('#fotos-grid').innerHTML = ''; $('#fotos-grid').dataset.token = '';
  $('#dlg-fotos').showModal();
  try {
    const j = await api(`/api/solicitudes/${encodeURIComponent(s.id)}/fotos`);
    $('#fotos-nota').textContent = 'Al agendar la solicitud, estas fotos pasan a la cita. Tocá una para verla grande.';
    $('#fotos-grid').innerHTML = j.fotos.map((f) => `<div class="f"><img src="${f.data}" alt="Foto de referencia"></div>`).join('');
  } catch (e) { $('#fotos-nota').textContent = e.message; }
}
async function borrarSolicitud(id, silencioso) {
  try {
    await api('/api/solicitudes/' + encodeURIComponent(id), { method: 'DELETE' });
    S.sol = S.sol.filter((x) => x.id !== id); pintarSolicitudes();
    if (!silencioso) toast('Solicitud descartada');
  } catch (e) { toast(e.message, true); }
}
$('#lista-sol').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-acc]');
  if (!b) return;
  const s = S.sol.find((x) => x.id === b.closest('.sol').dataset.id);
  if (!s) return;
  if (b.dataset.acc === 'agendar') agendarSolicitud(s, +b.dataset.op);
  if (b.dataset.acc === 'fotos') verFotosSolicitud(s);
  if (b.dataset.acc === 'descartar' && confirm(`¿Descartar la solicitud de ${s.nombre}? También se borran sus fotos.`)) borrarSolicitud(s.id);
});
$('#pub-copiar').addEventListener('click', () => copiar(enlacePublico()));
$('#sol-recargar').addEventListener('click', async () => {
  try { S.sol = (await api('/api/solicitudes')).solicitudes; pintarSolicitudes(); toast('Actualizado'); } catch (e) { toast(e.message, true); }
});

/* ---------- página pública y banner ---------- */
const CAMPOS_PERFIL = { 'pf-titulo': 'titulo', 'pf-subtitulo': 'subtitulo', 'pf-tel': 'telefono', 'pf-ig': 'instagram', 'pf-zona': 'zona',
  'pf-color': 'color', 'pf-colorTexto': 'colorTexto', 'pf-fondo': 'fondo', 'pf-tarjeta': 'tarjeta', 'pf-letras': 'letras', 'pf-acento': 'acento' };
const COLORES = ['color', 'colorTexto', 'fondo', 'tarjeta', 'letras', 'acento'];
function pintarPrevia() { pintarBanner($('#prev-banner'), perfilVista()); aplicarTema($('#prev-pagina'), S.config.perfil); pintarCabecera(); }
/* Barra superior del panel: sin color por defecto (sigue el modo claro/oscuro). Si la persona eligió un
   color de banner, la barra usa ese color y esas letras. Los botones usan el color de "Botones" si lo eligió. */
function pintarCabecera() {
  const p = (S.config && S.config.perfil) || {};
  const h = document.querySelector('header.top');
  const propio = /^#[0-9a-f]{6}$/i.test(p.color || '');
  const t = tema(p);
  h.style.background = propio ? t.color : ''; h.style.color = propio ? t.colorTexto : '';
  const oscuro = document.documentElement.getAttribute('data-modo') === 'oscuro';
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = propio ? t.color : (oscuro ? '#1e1e1e' : '#ffffff');
  aplicarAcentoPanel(p);
}
document.addEventListener('modo-cambio', () => { if (S.config) pintarCabecera(); });
function perfilVista() { return Object.assign({ negocio: S.config.negocio }, S.config.perfil); }
function pintarPerfil() {
  const p = S.config.perfil;
  const t = tema(p);
  for (const [id, k] of Object.entries(CAMPOS_PERFIL)) $('#' + id).value = COLORES.includes(k) ? t[k] : p[k] || '';
  $('#pf-activas').checked = S.config.solicitudesActivas !== false;
  $('#pf-foto-img').classList.toggle('oculto', !p.foto);
  $('#pf-foto-quitar').classList.toggle('oculto', !p.foto);
  if (p.foto) $('#pf-foto-img').src = p.foto;
  pintarPrevia();
}
for (const [id, k] of Object.entries(CAMPOS_PERFIL)) {
  $('#' + id).addEventListener('input', (e) => { S.config.perfil[k] = e.target.value.trim(); pintarPrevia(); });
  $('#' + id).addEventListener('change', (e) => {
    let v = e.target.value.trim();
    if (k === 'instagram') { v = v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?].*$/, ''); e.target.value = v ? '@' + v : ''; }
    S.config.perfil[k] = v; guardar(); pintarPrevia();
  });
}
$('#pf-activas').addEventListener('change', (e) => { S.config.solicitudesActivas = e.target.checked; guardar(); pintarSolicitudes(); });
function pintarModo() {
  const m = window.modoPanel ? window.modoPanel.get() : 'claro';
  document.querySelectorAll('#seg-modo button').forEach((b) => b.classList.toggle('activa', b.dataset.modo === m));
}
document.querySelectorAll('#seg-modo button').forEach((b) => b.addEventListener('click', () => { window.modoPanel.set(b.dataset.modo); pintarModo(); }));
$('#pf-claras').addEventListener('click', () => { ['fondo', 'tarjeta', 'letras'].forEach((k) => delete S.config.perfil[k]); guardar(); pintarPerfil(); });
$('#pf-oscuras').addEventListener('click', () => { Object.assign(S.config.perfil, { fondo: '#161616', tarjeta: '#232323', letras: '#f2f2f2' }); guardar(); pintarPerfil(); });
$('#pf-reset').addEventListener('click', () => {
  COLORES.forEach((k) => delete S.config.perfil[k]);
  guardar(); pintarPerfil();
});
$('#pf-foto-btn').addEventListener('click', () => $('#pf-foto').click());
$('#pf-foto-quitar').addEventListener('click', () => { delete S.config.perfil.foto; guardar(); pintarPerfil(); });
$('#pf-foto').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    let d = await reducirImagen(f, 400, 0.85);
    if (d.length > 250000) d = await reducirImagen(f, 280, 0.7);
    S.config.perfil.foto = d; guardar(); pintarPerfil();
  } catch (err) { toast(err.message, true); }
});
function reducirImagen(file, max, calidad) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', calidad));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

/* ---------- borrar citas y fotos (datos de prueba) ---------- */
$('#vaciar').addEventListener('click', async () => {
  const n = S.citas.length, f = Object.values(S.fotos).reduce((x, y) => x + y, 0);
  const txt = prompt(`Vas a borrar para siempre ${n} citas, ${f} fotos y ${S.sol.length} solicitudes.\nSe conservan servicios, horario, banner y colores.\n\nPara confirmar, escribí BORRAR:`);
  if (txt == null) return;
  if (txt.trim() !== 'BORRAR') { toast('No se borró nada: hay que escribir BORRAR', true); return; }
  $('#vaciar').disabled = true;
  const msg = $('#vaciar-msg'); let total = 0;
  try {
    let j;
    let vueltas = 0;
    do {
      if (vueltas++) await new Promise((r) => setTimeout(r, 1500)); // el KV tarda en reflejar los borrados
      if (vueltas > 60) throw new Error('Tardó demasiado. Esperá un minuto y tocá de nuevo para terminar.');
      j = await api('/api/cuenta/vaciar', { method: 'POST', body: { confirmar: 'BORRAR' } }); total += j.borradas || 0; msg.textContent = 'Borrando… ' + total;
    } while (j.pendiente);
    await cargar(); // vuelve a leer la cuenta ya vacía
    msg.textContent = ''; toast('Listo: citas y fotos borradas');
  } catch (e) { toast(e.message, true); msg.textContent = e.message; }
  $('#vaciar').disabled = false;
});

/* ---------- recordatorios por correo ---------- */
function pintarRecordatorios() {
  const r = S.config.recordatorios;
  $('#rec-correo').textContent = cuenta ? cuenta.email : '';
  $('#rec-diario').checked = r.diario; $('#rec-semanal').checked = r.semanal;
  $('#rec-min').value = String(r.minutosAntes); if (!$('#rec-min').value) $('#rec-min').value = '60';
  $('#rec-hora').value = r.horaSemanal;
  $('#rec-min').disabled = !r.diario; $('#rec-hora').disabled = !r.semanal;
  $('#rec-aviso').classList.toggle('oculto', correoActivo);
}
$('#rec-diario').addEventListener('change', (e) => { S.config.recordatorios.diario = e.target.checked; guardar(); pintarRecordatorios(); });
$('#rec-semanal').addEventListener('change', (e) => { S.config.recordatorios.semanal = e.target.checked; guardar(); pintarRecordatorios(); });
$('#rec-min').addEventListener('change', (e) => { S.config.recordatorios.minutosAntes = +e.target.value; guardar(); });
$('#rec-hora').addEventListener('change', (e) => { if (e.target.value) { S.config.recordatorios.horaSemanal = e.target.value; guardar(); } else pintarRecordatorios(); });
$('#rec-prueba').addEventListener('click', async () => {
  const msg = $('#rec-msg'); msg.textContent = 'Enviando…'; $('#rec-prueba').disabled = true;
  try { const j = await api('/api/cuenta/recordatorio-prueba', { method: 'POST' }); msg.textContent = `✅ Listo: revisá ${j.correo} (y la carpeta de spam).`; }
  catch (e) { msg.textContent = e.message; }
  $('#rec-prueba').disabled = false;
});

/* ---------- respaldo ---------- */
$('#exportar').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ config: S.config, citas: S.citas }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `agenda-citas-${iso(new Date())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
});
$('#importar').addEventListener('click', () => $('#archivo-import').click());
$('#archivo-import').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j.config || !Array.isArray(j.citas)) throw new Error('El archivo no parece un respaldo de la agenda.');
    if (!confirm(`Se reemplazarán las citas y ajustes actuales por los del archivo (${j.citas.length} citas). ¿Continuar?`)) return;
    S.config = j.config;
    S.citas = j.citas.map((c) => Object.assign({ id: uid() }, c, { token: /^[a-f0-9]{24}$/.test(c.token || '') ? c.token : nuevoToken() }));
    normalizarConfig(); guardar(); pintarTodo(); toast('Respaldo importado');
  } catch (err) { toast(err.message, true); }
});

/* ---------- inicio ---------- */
(async function init() {
  if (!sesion || new URLSearchParams(location.search).get('reset')) { mostrarLogin(); return; }
  try { await cargar(); }
  catch (e) { if (e.status !== 401) { mostrarLogin(e.message); } }
})();

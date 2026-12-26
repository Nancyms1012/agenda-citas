'use strict';
/* Página de la clienta: ve su cita y sube fotos de diseños */

const $ = (s) => document.querySelector(s);
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const token = new URLSearchParams(location.search).get('t') || '';
let info = null;
let pend = []; // dataURLs listas para enviar

function fechaLarga(s) { const [y, m, d] = s.split('-').map(Number); const f = new Date(y, m - 1, d); return `${DIAS[f.getDay()]} ${d} de ${MESES[m - 1]}`; }
function hora12(h) { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a >= 12 ? 'p. m.' : 'a. m.'}`; }

function error(msg) {
  $('#cargando').classList.add('oculto');
  $('#contenido').classList.add('oculto');
  const e = $('#error'); e.textContent = msg; e.classList.remove('oculto');
}

async function cargar() {
  if (!/^[a-f0-9]{24}$/.test(token)) return error('Este enlace no es válido. Pedile uno nuevo a tu manicurista.');
  try {
    const r = await fetch('/api/cita/' + token, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) return error(j.error || 'No se encontró tu cita.');
    info = j; pintar();
  } catch (e) { error('No se pudo cargar. Revisá tu conexión e intentá de nuevo.'); }
}

function pintar() {
  $('#cargando').classList.add('oculto');
  $('#contenido').classList.remove('oculto');
  pintarBanner($('#banner'), info.perfil || { negocio: info.negocio });
  colorPagina(info.perfil);
  document.title = 'Tu cita · ' + info.negocio;
  $('#saludo').textContent = `Hola, ${info.nombre} 👋`;
  $('#datos').innerHTML = '';
  [['Servicio', info.servicio], ['Fecha', fechaLarga(info.fecha)], ['Hora', hora12(info.hora)]].forEach(([k, v]) => {
    const d = document.createElement('div');
    const b = document.createElement('strong'); b.textContent = k + ': ';
    d.appendChild(b); d.appendChild(document.createTextNode(v));
    $('#datos').appendChild(d);
  });
  $('#bloque-ubic').classList.toggle('oculto', !info.aDomicilio);
  pintarCalendario();
  pintarUbicacion();
  if (info.estado === 'cancelada') {
    $('#bloque-fotos').classList.add('oculto');
    $('#bloque-cal').classList.add('oculto');
    $('#bloque-ubic').classList.add('oculto');
    const e = document.createElement('p'); e.className = 'error'; e.textContent = 'Esta cita fue cancelada.';
    $('#datos').appendChild(e);
    return;
  }
  const quedan = info.max - info.fotos;
  $('#ya-enviadas').textContent = info.fotos ? `Ya enviaste ${info.fotos} foto${info.fotos > 1 ? 's' : ''}. Podés agregar ${quedan} más.` : `Máximo ${info.max} fotos.`;
  $('#elegir').disabled = quedan <= 0;
  if (quedan <= 0) $('#ya-enviadas').textContent = 'Ya llegaste al máximo de fotos para esta cita. ¡Gracias!';
  actualizarPrevias();
}

function reducir(file, max, calidad) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      const k = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * k); h = Math.round(h * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', calidad));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer una de las imágenes.')); };
    img.src = url;
  });
}

function actualizarPrevias() {
  const g = $('#previas'); g.innerHTML = '';
  pend.forEach((d, i) => {
    const f = document.createElement('div'); f.className = 'f';
    const im = document.createElement('img'); im.src = d; im.alt = 'Foto ' + (i + 1);
    const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Quitar');
    x.addEventListener('click', () => { pend.splice(i, 1); actualizarPrevias(); });
    f.appendChild(im); f.appendChild(x); g.appendChild(f);
  });
  $('#enviar').disabled = pend.length === 0;
}

$('#elegir').addEventListener('click', () => $('#archivos').click());
$('#archivos').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  $('#msg').textContent = '';
  const cupo = info.max - info.fotos - pend.length;
  if (files.length > cupo) $('#msg').textContent = `Solo caben ${Math.max(cupo, 0)} foto(s) más; se tomaron las primeras.`;
  $('#elegir').disabled = true;
  try {
    for (const f of files.slice(0, Math.max(cupo, 0))) {
      let d = await reducir(f, 1280, 0.8);
      if (d.length > 800000) d = await reducir(f, 1000, 0.6);
      pend.push(d);
    }
  } catch (err) { $('#msg').textContent = err.message; }
  $('#elegir').disabled = info.max - info.fotos - pend.length <= 0;
  actualizarPrevias();
});

$('#enviar').addEventListener('click', async () => {
  $('#enviar').disabled = true; $('#msg').textContent = '';
  $('#enviar').textContent = 'Enviando…';
  try {
    const r = await fetch(`/api/cita/${token}/fotos`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fotos: pend, nota: $('#nota').value.trim() }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'No se pudieron enviar las fotos.');
    pend = []; $('#nota').value = '';
    await cargar();
    $('#msg').className = 'nota'; $('#msg').textContent = '✅ ¡Fotos enviadas! Tu manicurista ya puede verlas.';
  } catch (e) {
    $('#msg').className = 'error'; $('#msg').textContent = e.message;
    $('#enviar').disabled = pend.length === 0;
  }
  $('#enviar').textContent = 'Enviar fotos';
});

/* ---------- agregar al calendario ---------- */
function pintarCalendario() {
  const p = (n) => String(n).padStart(2, '0');
  const [y, mo, d] = info.fecha.split('-').map(Number);
  const [h, mi] = info.hora.split(':').map(Number);
  const f = (min) => { const t = new Date(Date.UTC(y, mo - 1, d, h, mi + min)); return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`; };
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${info.servicio} · ${info.negocio}`,
    dates: `${f(0)}/${f(info.duracion || 60)}`,
    ctz: 'America/Costa_Rica',
    details: `Tu cita de ${info.servicio}. Detalles y fotos: ${location.href}`,
  });
  $('#cal-google').href = 'https://calendar.google.com/calendar/render?' + q.toString();
  $('#cal-ics').href = `/api/cita/${token}/ics`;
}

/* ---------- ubicación ---------- */
let coords = null; // { lat, lng } obtenidas con el GPS del celular

function enlacesDe(u) {
  if (u.lat != null) return [
    ['Waze', `https://waze.com/ul?ll=${u.lat},${u.lng}&navigate=yes`],
    ['Google Maps', `https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}`],
  ];
  return [[/waze/i.test(u.link) ? 'Waze' : 'el mapa', u.link]];
}

function pintarUbicacion() {
  const u = info.ubicacion;
  const box = $('#ubic-actual');
  box.innerHTML = '';
  if (!u) { box.classList.add('oculto'); $('#ubic-enviar').textContent = 'Enviar ubicación'; return; }
  box.classList.remove('oculto');
  const t = document.createElement('div'); t.innerHTML = '<strong>✅ Ya enviaste tu ubicación.</strong> Podés cambiarla abajo.';
  box.appendChild(t);
  const fila = document.createElement('div'); fila.className = 'fila';
  enlacesDe(u).forEach(([n, href]) => {
    const a = document.createElement('a'); a.className = 'btn sec chico'; a.target = '_blank'; a.rel = 'noopener';
    a.href = href; a.textContent = 'Ver en ' + n; fila.appendChild(a);
  });
  box.appendChild(fila);
  if (u.referencias) { const r = document.createElement('div'); r.className = 'nota'; r.textContent = 'Señas: ' + u.referencias; box.appendChild(r); }
  $('#ubic-enviar').textContent = 'Actualizar ubicación';
}

$('#ubic-gps').addEventListener('click', () => {
  const msg = $('#ubic-msg'); msg.className = 'error'; msg.textContent = '';
  if (!navigator.geolocation) { msg.textContent = 'Tu navegador no permite obtener la ubicación. Pegá el enlace de Waze o Maps.'; return; }
  $('#ubic-gps').disabled = true; $('#ubic-gps').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition((p) => {
    coords = { lat: p.coords.latitude, lng: p.coords.longitude };
    $('#ubic-link').value = '';
    $('#ubic-gps').disabled = false; $('#ubic-gps').textContent = '📍 Ubicación tomada ✓ (tocá para repetir)';
    msg.className = 'nota';
    msg.textContent = `Precisión aproximada: ${Math.round(p.coords.accuracy)} m. Tocá "Enviar ubicación" para mandarla.`;
  }, (err) => {
    $('#ubic-gps').disabled = false; $('#ubic-gps').textContent = '📍 Usar mi ubicación actual';
    msg.textContent = err.code === 1
      ? 'No diste permiso para usar tu ubicación. Podés permitirlo en los ajustes del navegador o pegar el enlace de Waze o Maps.'
      : 'No se pudo obtener tu ubicación. Pegá el enlace de Waze o Maps.';
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});
$('#ubic-link').addEventListener('input', () => {
  if ($('#ubic-link').value.trim()) { coords = null; $('#ubic-gps').textContent = '📍 Usar mi ubicación actual'; }
});

$('#ubic-enviar').addEventListener('click', async () => {
  const msg = $('#ubic-msg'); msg.className = 'error'; msg.textContent = '';
  let link = $('#ubic-link').value.trim();
  const m = link.match(/https:\/\/\S+/); // el texto copiado a veces trae palabras antes del enlace
  if (m) link = m[0];
  if (!coords && !link) { msg.textContent = 'Tocá "Usar mi ubicación actual" o pegá un enlace.'; return; }
  const body = coords ? { lat: coords.lat, lng: coords.lng } : { link };
  body.referencias = $('#ubic-ref').value.trim();
  $('#ubic-enviar').disabled = true;
  try {
    const r = await fetch(`/api/cita/${token}/ubicacion`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'No se pudo enviar la ubicación.');
    info.ubicacion = j.ubicacion; coords = null;
    $('#ubic-link').value = ''; $('#ubic-gps').textContent = '📍 Usar mi ubicación actual';
    pintarUbicacion();
    msg.className = 'nota'; msg.textContent = '✅ ¡Ubicación enviada!';
  } catch (e) { msg.textContent = e.message; }
  $('#ubic-enviar').disabled = false;
});

cargar();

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
  $('#negocio').textContent = '💅 ' + info.negocio;
  document.title = 'Tu cita · ' + info.negocio;
  $('#saludo').textContent = `Hola, ${info.nombre} 👋`;
  $('#datos').innerHTML = '';
  [['Servicio', info.servicio], ['Fecha', fechaLarga(info.fecha)], ['Hora', hora12(info.hora)]].forEach(([k, v]) => {
    const d = document.createElement('div');
    const b = document.createElement('strong'); b.textContent = k + ': ';
    d.appendChild(b); d.appendChild(document.createTextNode(v));
    $('#datos').appendChild(d);
  });
  if (info.estado === 'cancelada') {
    $('#bloque-fotos').classList.add('oculto');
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

cargar();

'use strict';
/* Página pública para pedir cita: la clienta propone hasta 3 fechas y horas. */

const $ = (s) => document.querySelector(s);
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
let P = null; // datos públicos
const ENLACE = (new URLSearchParams(location.search).get('u') || '').toLowerCase();
let numOpciones = 1;
let fotos = [];      // dataURL JPEG ya reducidas
let coords = null;   // { lat, lng } del GPS

function aMin(h) { const [a, b] = h.split(':').map(Number); return a * 60 + b; }
function deMin(n) { return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
function hora12(h) { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a >= 12 ? 'p. m.' : 'a. m.'}`; }
function dowDe(f) { const [y, m, d] = f.split('-').map(Number); return new Date(y, m - 1, d).getDay(); }
function fechaLarga(f) { const [y, m, d] = f.split('-').map(Number); return `${DIAS[new Date(y, m - 1, d).getDay()]} ${d} de ${MESES[m - 1]}`; }

function error(msg) {
  $('#cargando').classList.add('oculto');
  const e = $('#error'); e.textContent = msg; e.classList.remove('oculto');
}

async function cargar() {
  try {
    if (!/^[a-z0-9-]{3,30}$/.test(ENLACE)) return error('Este enlace está incompleto. Pedile el enlace correcto a quien te atiende.');
    const r = await fetch('/api/publico/' + ENLACE, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) return error(j.error || 'No se pudo cargar la página.');
    P = j;
  } catch (e) { return error('No se pudo cargar. Revisá tu conexión e intentá de nuevo.'); }
  pintarBanner($('#banner'), P.perfil);
  colorPagina(P.perfil);
  document.title = 'Pedí tu cita · ' + (P.perfil.titulo || P.perfil.negocio);
  $('#cargando').classList.add('oculto');
  if (!P.activas) { $('#cerradas').classList.remove('oculto'); return; }

  const sel = $('#s-servicio');
  P.servicios.forEach((s) => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.nombre; sel.appendChild(o); });
  const otro = document.createElement('option'); otro.value = ''; otro.textContent = 'Otro / no sé'; sel.appendChild(otro);
  $('#form').classList.remove('oculto');
  $('#fotos-info').textContent += ` Máximo ${P.maxFotos || 5}.`;
  pintarOpciones();
}

function duracion() {
  const s = P.servicios.find((x) => x.id === $('#s-servicio').value);
  return s ? s.duracion : 60;
}

/* Horas libres de un día según horario, intervalo, duración y citas ya ocupadas */
function horasLibres(fecha) {
  const h = (P.horario || {})[dowDe(fecha)];
  if (!h || !h.abierto) return null;
  const dur = duracion(), paso = P.intervalo || 30;
  const ocup = P.ocupados.filter((o) => o.fecha === fecha).map((o) => [aMin(o.hora), aMin(o.hora) + o.duracion]);
  const out = [];
  for (let t = aMin(h.desde); t + dur <= aMin(h.hasta); t += paso) {
    if (fecha === P.hoy) { // hoy: solo horas que no han pasado (hora de Costa Rica)
      const ahora = new Date(Date.now() - 6 * 3600000);
      if (t <= ahora.getUTCHours() * 60 + ahora.getUTCMinutes()) continue;
    }
    if (!ocup.some(([a, b]) => t < b && t + dur > a)) out.push(deMin(t));
  }
  return out;
}

function leerOpciones() {
  return [...document.querySelectorAll('#opciones .opcion')].map((d) => ({ fecha: d.querySelector('input').value, hora: d.querySelector('select').value }));
}
function pintarOpciones(previas) {
  previas = previas || leerOpciones();
  const cont = $('#opciones');
  cont.textContent = '';
  for (let i = 0; i < numOpciones; i++) {
    const d = document.createElement('div'); d.className = 'opcion';
    const cab = document.createElement('div'); cab.className = 'opcion-cab';
    const t = document.createElement('strong'); t.textContent = `Opción ${i + 1}` + (i === 0 ? '' : ' (opcional)');
    cab.appendChild(t);
    if (i > 0) {
      const x = document.createElement('button'); x.type = 'button'; x.className = 'icono-btn'; x.textContent = '✕'; x.setAttribute('aria-label', 'Quitar opción');
      x.addEventListener('click', () => { const v = leerOpciones(); v.splice(i, 1); numOpciones--; pintarOpciones(v); });
      cab.appendChild(x);
    }
    d.appendChild(cab);
    const fila = document.createElement('div'); fila.className = 'dos';
    const f = document.createElement('input'); f.type = 'date'; f.min = P.hoy; f.max = P.hasta; f.setAttribute('aria-label', `Fecha opción ${i + 1}`);
    const h = document.createElement('select'); h.setAttribute('aria-label', `Hora opción ${i + 1}`);
    const aviso = document.createElement('p'); aviso.className = 'aviso';
    fila.appendChild(f); fila.appendChild(h);
    d.appendChild(fila); d.appendChild(aviso);
    f.addEventListener('change', () => llenarHoras(f, h, aviso));
    if (previas[i]) { f.value = previas[i].fecha; llenarHoras(f, h, aviso, previas[i].hora); }
    else llenarHoras(f, h, aviso);
    cont.appendChild(d);
  }
  $('#add-opcion').classList.toggle('oculto', numOpciones >= (P.maxOpciones || 3));
}
function llenarHoras(f, h, aviso, elegir) {
  h.textContent = ''; aviso.textContent = '';
  const ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Hora'; h.appendChild(ph);
  if (!f.value) { h.disabled = true; return; }
  if (f.value < P.hoy || f.value > P.hasta) { aviso.textContent = '⚠️ Elegí una fecha entre hoy y los próximos meses.'; h.disabled = true; return; }
  const libres = horasLibres(f.value);
  if (libres === null) { const d = DIAS[dowDe(f.value)]; aviso.textContent = `⚠️ Los ${/s$/.test(d) ? d : d + 's'} no se atiende. Elegí otro día.`; h.disabled = true; return; }
  if (!libres.length) { aviso.textContent = '⚠️ No quedan horas libres ese día. Elegí otro.'; h.disabled = true; return; }
  h.disabled = false;
  libres.forEach((x) => { const o = document.createElement('option'); o.value = x; o.textContent = hora12(x); h.appendChild(o); });
  if (elegir && libres.includes(elegir)) h.value = elegir;
}

$('#add-opcion').addEventListener('click', () => { if (numOpciones < (P.maxOpciones || 3)) { numOpciones++; pintarOpciones(); } });
$('#s-servicio').addEventListener('change', () => pintarOpciones()); // la duración cambia las horas libres
$('#s-adom').addEventListener('change', () => $('#s-dom-box').classList.toggle('oculto', !$('#s-adom').checked));

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#msg'); msg.textContent = '';
  const nombre = $('#s-nombre').value.trim(), telefono = $('#s-tel').value.trim();
  if (nombre.length < 2) { msg.textContent = 'Escribí tu nombre.'; $('#s-nombre').focus(); return; }
  if (telefono.replace(/\D/g, '').length < 8) { msg.textContent = 'Escribí tu número de WhatsApp.'; $('#s-tel').focus(); return; }
  const opciones = leerOpciones().filter((o) => o.fecha && o.hora);
  if (!opciones.length) { msg.textContent = 'Elegí al menos una fecha y hora.'; return; }
  const incompletas = leerOpciones().some((o) => o.fecha && !o.hora);
  const link = $('#ubic-link').value.trim();
  if ($('#s-adom').checked && link && !/https:\/\/\S+/.test(link)) { msg.textContent = 'El enlace de ubicación debe empezar con https://'; return; }
  if (incompletas && !confirm('Una de las opciones tiene fecha pero no hora y no se va a enviar. ¿Seguir?')) return;
  $('#enviar').disabled = true; $('#enviar').textContent = 'Enviando…';
  try {
    const r = await fetch('/api/solicitud/' + ENLACE, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nombre, telefono, servicioId: $('#s-servicio').value, opciones,
        aDomicilio: $('#s-adom').checked, domicilio: $('#s-domicilio').value.trim(),
        notas: $('#s-notas').value.trim(), sitio: $('#s-sitio').value,
        fotos, ubicacion: ubicacionElegida(),
      }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'No se pudo enviar la solicitud.');
    $('#form').classList.add('oculto');
    const resumen = document.createElement('ul');
    opciones.forEach((o) => { const li = document.createElement('li'); li.textContent = `${fechaLarga(o.fecha)}, ${hora12(o.hora)}`; resumen.appendChild(li); });
    $('#listo').insertBefore(resumen, $('#listo .nota'));
    $('#listo').classList.remove('oculto');
    window.scrollTo(0, 0);
  } catch (err) {
    msg.textContent = err.message;
    $('#enviar').disabled = false; $('#enviar').textContent = 'Enviar solicitud';
  }
});

/* ---------- fotos ---------- */
function reducir(file, max, calidad) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', calidad));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer una de las imágenes.')); };
    img.src = url;
  });
}
function pintarPrevias() {
  const g = $('#previas'); g.textContent = '';
  fotos.forEach((d, i) => {
    const f = document.createElement('div'); f.className = 'f';
    const im = document.createElement('img'); im.src = d; im.alt = 'Foto ' + (i + 1);
    const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Quitar foto');
    x.addEventListener('click', () => { fotos.splice(i, 1); pintarPrevias(); });
    f.appendChild(im); f.appendChild(x); g.appendChild(f);
  });
  $('#elegir').disabled = fotos.length >= (P.maxFotos || 5);
}
$('#elegir').addEventListener('click', () => $('#archivos').click());
$('#archivos').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  const cupo = (P.maxFotos || 5) - fotos.length;
  if (files.length > cupo) toastMsg(`Solo caben ${cupo} foto(s) más; se tomaron las primeras.`);
  $('#elegir').disabled = true;
  try {
    for (const f of files.slice(0, Math.max(cupo, 0))) {
      let d = await reducir(f, 1280, 0.8);
      if (d.length > 800000) d = await reducir(f, 1000, 0.6);
      fotos.push(d);
    }
  } catch (err) { toastMsg(err.message); }
  pintarPrevias();
});
function toastMsg(t) { $('#msg').className = 'error'; $('#msg').textContent = t; }

/* ---------- ubicación (solo si es a domicilio) ---------- */
function ubicacionElegida() {
  if (!$('#s-adom').checked) return null;
  const ref = $('#ubic-ref').value.trim();
  if (coords) return { lat: coords.lat, lng: coords.lng, referencias: ref };
  const m = $('#ubic-link').value.trim().match(/https:\/\/\S+/); // el texto copiado a veces trae palabras antes del enlace
  return m ? { link: m[0], referencias: ref } : null;
}
$('#ubic-gps').addEventListener('click', () => {
  const est = $('#ubic-estado');
  if (!navigator.geolocation) { est.textContent = 'Tu navegador no permite obtener la ubicación. Pegá el enlace de Waze o Maps.'; return; }
  $('#ubic-gps').disabled = true; $('#ubic-gps').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition((p) => {
    coords = { lat: p.coords.latitude, lng: p.coords.longitude };
    $('#ubic-link').value = '';
    $('#ubic-gps').disabled = false; $('#ubic-gps').textContent = '📍 Ubicación tomada ✓ (tocá para repetir)';
    est.textContent = `✅ Se va a enviar tu ubicación actual (precisión aproximada: ${Math.round(p.coords.accuracy)} m).`;
  }, (err) => {
    coords = null;
    $('#ubic-gps').disabled = false; $('#ubic-gps').textContent = '📍 Usar mi ubicación actual';
    est.textContent = err.code === 1
      ? 'No diste permiso para usar tu ubicación. Podés permitirlo en los ajustes del navegador o pegar el enlace de Waze o Maps.'
      : 'No se pudo obtener tu ubicación. Pegá el enlace de Waze o Maps.';
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});
$('#ubic-link').addEventListener('input', () => {
  if ($('#ubic-link').value.trim() && coords) { coords = null; $('#ubic-gps').textContent = '📍 Usar mi ubicación actual'; $('#ubic-estado').textContent = 'Se va a enviar el enlace que pegaste.'; }
});

cargar();

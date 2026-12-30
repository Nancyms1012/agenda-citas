'use strict';
/* Banner personalizable (página de la cita, página para pedir cita y vista previa en Ajustes).
   Se arma con nodos DOM (sin innerHTML) porque los textos vienen de la configuración. */
function pintarBanner(el, p) {
  p = p || {};
  el.textContent = '';
  el.className = 'banner';
  const t = tema(p);
  el.style.background = t.color;
  el.style.color = t.colorTexto;
  const nuevo = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };

  if (p.foto && /^data:image\/jpeg;base64,/.test(p.foto)) {
    const img = nuevo('img', 'banner-foto'); img.src = p.foto; img.alt = '';
    el.appendChild(img);
  }
  const titulo = p.titulo || p.negocio || 'Agenda de Citas';
  el.appendChild(nuevo('h1', 'banner-titulo', titulo));
  if (p.titulo && p.negocio && p.negocio !== p.titulo && p.negocio !== 'Agenda de Citas') el.appendChild(nuevo('div', 'banner-negocio', p.negocio));
  if (p.subtitulo) el.appendChild(nuevo('div', 'banner-sub', p.subtitulo));

  const datos = nuevo('div', 'banner-datos');
  const tel = String(p.telefono || '').replace(/\D/g, '');
  if (tel.length >= 8) {
    const a = nuevo('a', 'banner-chip', '📞 ' + p.telefono);
    a.href = 'whatsapp://send?phone=' + (tel.length === 8 ? '506' + tel : tel);
    datos.appendChild(a);
  }
  const ig = String(p.instagram || '').replace(/^@/, '');
  if (/^[A-Za-z0-9._]{1,30}$/.test(ig)) {
    const a = nuevo('a', 'banner-chip', '📷 @' + ig);
    a.href = 'https://instagram.com/' + ig; a.target = '_blank'; a.rel = 'noopener';
    datos.appendChild(a);
  }
  if (p.zona) datos.appendChild(nuevo('span', 'banner-chip', '📍 ' + p.zona));
  if (datos.childNodes.length) el.appendChild(datos);
}

/* Tema de colores de las páginas públicas (también se usa en la vista previa de Ajustes) */
var TEMA_DEFECTO = { color: '#f2f2f2', colorTexto: '#222222', fondo: '#f7f7f7', tarjeta: '#ffffff', letras: '#222222', acento: '#333333' }; // sin color: grises
function hexOk(v) { return /^#[0-9a-f]{6}$/i.test(v || ''); }
function mezclar(a, b, t) { // mezcla dos colores #hex: t=0 -> a, t=1 -> b
  const x = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2].map((i) => Math.round(x(a, i) * (1 - t) + x(b, i) * t).toString(16).padStart(2, '0')).join('');
}
function tema(p) {
  p = p || {};
  const v = (k) => (hexOk(p[k]) ? p[k] : TEMA_DEFECTO[k]);
  const color = v('color');
  return { color, colorTexto: v('colorTexto'), fondo: v('fondo'), tarjeta: v('tarjeta'), letras: v('letras'), acento: v('acento') };
}
function aplicarTema(el, p) {
  const t = tema(p);
  const s = el.style;
  s.setProperty('--fondo', t.fondo);
  s.setProperty('--tarjeta', t.tarjeta);
  s.setProperty('--texto', t.letras);
  s.setProperty('--gris', mezclar(t.letras, t.tarjeta, 0.35));
  s.setProperty('--borde', mezclar(t.letras, t.tarjeta, 0.85));
  s.setProperty('--rosa', t.acento);
  s.setProperty('--rosa-osc', mezclar(t.acento, '#000000', 0.25));
  s.setProperty('--rosa-claro', mezclar(t.acento, '#ffffff', 0.86));
  s.setProperty('--rosa-medio', mezclar(t.acento, '#ffffff', 0.7));
  s.setProperty('--campo', '#ffffff'); s.setProperty('--campo-texto', '#222222'); // los campos de las páginas públicas siempre claros
}
/* Páginas públicas: aplica el tema a toda la página */
function colorPagina(p) { aplicarTema(document.documentElement, p); }

/* Acento del panel: si la persona eligió un color para los botones, el panel lo usa (claro u oscuro).
   Si no, se quitan los valores y quedan los grises de styles.css. */
function luz(h) { const x = (i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255; return 0.2126 * x(0) + 0.7152 * x(1) + 0.0722 * x(2); }
function aplicarAcentoPanel(p) {
  const s = document.documentElement.style;
  const claves = ['--rosa', '--rosa-osc', '--rosa-claro', '--rosa-medio'];
  if (!p || !hexOk(p.acento)) { claves.forEach((k) => s.removeProperty(k)); return; }
  const oscuro = document.documentElement.getAttribute('data-modo') === 'oscuro';
  let a = p.acento;
  if (oscuro) {
    if (luz(a) < 0.3) a = mezclar(a, '#ffffff', 0.35); // que se vea sobre fondo oscuro
    s.setProperty('--rosa', a);
    s.setProperty('--rosa-osc', mezclar(a, '#ffffff', 0.55));
    s.setProperty('--rosa-claro', mezclar(a, '#000000', 0.72));
    s.setProperty('--rosa-medio', mezclar(a, '#000000', 0.55));
  } else {
    s.setProperty('--rosa', a);
    s.setProperty('--rosa-osc', mezclar(a, '#000000', 0.25));
    s.setProperty('--rosa-claro', mezclar(a, '#ffffff', 0.86));
    s.setProperty('--rosa-medio', mezclar(a, '#ffffff', 0.7));
  }
}

'use strict';
/* Banner personalizable (página de la cita, página para pedir cita y vista previa en Ajustes).
   Se arma con nodos DOM (sin innerHTML) porque los textos vienen de la configuración. */
function pintarBanner(el, p) {
  p = p || {};
  el.textContent = '';
  el.className = 'banner';
  el.style.background = /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#d6336c';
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

/* En las páginas públicas, los botones toman el color del banner */
function colorPagina(p) {
  if (p && /^#[0-9a-f]{6}$/i.test(p.color || '')) document.documentElement.style.setProperty('--rosa', p.color);
}

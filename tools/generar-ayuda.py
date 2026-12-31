#!/usr/bin/env python3
"""Genera public/ayuda.html a partir de GUIA_USUARIOS.md (así la guía del repo y la de la app nunca se desfasan).
Uso:  python3 tools/generar-ayuda.py
Formato admitido en el .md: "# título", "## sección", párrafos, listas "- " y "1. ", **negrita**, `código`."""
import html, re, pathlib, sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
md = (RAIZ / 'GUIA_USUARIOS.md').read_text(encoding='utf-8').splitlines()

def en_linea(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    return t

def slug(t):
    t = re.sub(r'^\d+\.\s*', '', t).lower()
    for a, b in zip('áéíóúñ', 'aeioun'): t = t.replace(a, b)
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')

titulo = 'Guía de uso'
secciones, actual, lista = [], None, None
parrafo = []
def cerrar_parrafo():
    global parrafo
    if parrafo and actual is not None: actual['html'].append('<p>' + en_linea(' '.join(parrafo)) + '</p>')
    parrafo = []
def cerrar_lista():
    global lista
    if lista and actual is not None:
        etiqueta = lista[0]
        actual['html'].append(f'<{etiqueta}>' + ''.join(f'<li>{en_linea(x)}</li>' for x in lista[1:]) + f'</{etiqueta}>')
    lista = None

intro = []
for linea in md:
    if linea.startswith('# '):
        titulo = linea[2:].strip(); continue
    if linea.startswith('## '):
        cerrar_parrafo(); cerrar_lista()
        actual = {'titulo': linea[3:].strip(), 'html': []}; secciones.append(actual); continue
    m_ul = re.match(r'^- (.*)', linea); m_ol = re.match(r'^\d+\. (.*)', linea)
    if m_ul or m_ol:
        cerrar_parrafo()
        et = 'ul' if m_ul else 'ol'
        if lista and lista[0] != et: cerrar_lista()
        if not lista: lista = [et]
        lista.append((m_ul or m_ol).group(1)); continue
    if not linea.strip():
        cerrar_parrafo(); cerrar_lista(); continue
    if actual is None:
        intro.append(linea.strip()); continue
    cerrar_lista()
    parrafo.append(linea.strip())
cerrar_parrafo(); cerrar_lista()

def sin_numero(t): return re.sub(r'^\d+\.\s*', '', t)
toc = ''.join('<li><a href="#%s">%s</a></li>' % (slug(s['titulo']), html.escape(sin_numero(s['titulo']))) for s in secciones)
cuerpo = ''.join('<section class="tarjeta guia" id="%s"><h2>%s</h2>%s</section>' % (slug(s['titulo']), html.escape(s['titulo']), ''.join(s['html'])) for s in secciones)
intro_html = ''.join(f'<p class="nota">{en_linea(x)}</p>' for x in intro)

pagina = f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>{html.escape(titulo)} · Agenda de Citas</title>
<script src="modo.js?v=2"></script>
<link rel="stylesheet" href="styles.css?v=19">
</head>
<body>
<!-- ARCHIVO GENERADO: no editar a mano. Editá GUIA_USUARIOS.md y ejecutá: python3 tools/generar-ayuda.py -->
<header class="top"><h1>{html.escape(titulo)}</h1><a href="/" style="color:inherit;font-size:.85rem">Ir a la agenda</a></header>
<main>
  <div class="tarjeta guia">
    {intro_html}
    <p class="nota">Dirección de esta app: <strong id="dir"></strong></p>
    <h2>Contenido</h2>
    <ol class="toc">{toc}</ol>
  </div>
  {cuerpo}
  <p class="nota" style="text-align:center"><a href="#" onclick="window.scrollTo(0,0);return false">↑ Volver arriba</a></p>
</main>
<script>document.getElementById('dir').textContent = location.origin + '/';</script>
</body>
</html>
'''
destino = RAIZ / 'public' / 'ayuda.html'
if '--check' in sys.argv:  # no escribe: avisa si hay que regenerar
    if not destino.exists() or destino.read_text(encoding='utf-8') != pagina:
        print('ayuda.html NO coincide con GUIA_USUARIOS.md: ejecutá python3 tools/generar-ayuda.py'); sys.exit(1)
    print('ayuda.html está al día'); sys.exit(0)
destino.write_text(pagina, encoding='utf-8')
print(f'ayuda.html generado: {len(secciones)} secciones')

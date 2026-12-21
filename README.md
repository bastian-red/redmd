# Red.MD

[![CI](https://github.com/bastian-red/redmd/actions/workflows/ci.yml/badge.svg)](https://github.com/bastian-red/redmd/actions/workflows/ci.yml)

Editor y visor de Markdown con vista previa en vivo, pestañas, KaTeX y Mermaid 11.
Exporta a PDF, a imágenes PNG/JPG por página A4 y cada diagrama Mermaid como SVG aparte.

| Plataforma | Código | Stack |
|---|---|---|
| Linux | `redmd.py` | Python 3, GTK4 / libadwaita, WebKitGTK 6, GtkSourceView 5, markdown-it-py, Pygments |
| Windows 11 | [`windows/`](windows/README.md) | Electron, CodeMirror 6, markdown-it, highlight.js, pdf.js |

## Linux

Dependencias (Debian/Ubuntu):

```sh
sudo apt install python3-gi gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-webkit-6.0 gir1.2-gtksource-5 \
  python3-markdown-it python3-mdit-py-plugins python3-linkify-it python3-pygments libjs-katex poppler-utils
```

```sh
./redmd.py archivo.md            # ejecutar desde el código
./build-deb.sh                   # genera redmd_<VERSION>_all.deb (la versión sale de ./VERSION)
sudo apt install /tmp/redmd_$(cat VERSION)_all.deb
```

## Tests

```sh
python3 -m unittest tests/test_unit.py     # funciones puras, <1 s
python3 -m unittest tests/test_webkit.py   # app real + WebKit, ~1 min, requiere sesión gráfica
```

Detalle en [`tests/README.md`](tests/README.md). El diseño del icono está en [`design/filosofia.md`](design/filosofia.md).

## Dependencias incluidas

`mermaid.min.js` (11.17.2) no se versiona: `./scripts/fetch-mermaid.sh` lo descarga y verifica su sha256 (`build-deb.sh` lo llama solo). Se distribuye en los paquetes (licencia MIT, © Knut Sveidqvist y colaboradores).

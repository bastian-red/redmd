# Red.MD para Windows

Versión Windows 11 de Red.MD hecha con Electron. Reutiliza de la carpeta padre `style.css`, `mermaid.min.js` (11.17.2) e `io.github.redmd.svg`; `npm run sync` los copia a `assets/`. Si cambias el estilo o el icono en Linux, la próxima compilación de Windows los recoge.

| Linux (`../redmd.py`) | Windows (`src/`) |
|---|---|
| `render()`, `normalize_mermaid()` (markdown-it-py, Pygments) | `render.mjs` (markdown-it, highlight.js) |
| `export_dirs`, `svg_document`, `write_svgs`, `collect_pages` | `export.mjs` (`writePages` sustituye a `collect_pages`) |
| `shell_html()` en WebKitGTK | `preview.html` en un iframe por pestaña |
| `Doc` / `Window` (GTK4, GtkSourceView) | `renderer/app.js` (CodeMirror 6) + `main.mjs` (menú, diálogos, archivos) |
| PDF con `WebKit.PrintOperation`, páginas con `pdftoppm` | `printToPDF` en una ventana oculta, páginas con pdf.js a 150 dpi |

## Comandos

```sh
npm ci                # dependencias (versiones fijas en package.json)
npm test              # gate: 29 tests de funciones puras, <1 s
npm run test:e2e      # integración: la app real con ../tests/fixtures/diagramas.md, ~1 min, necesita sesión gráfica
npm start -- ../prueba.md   # abrir la app en Linux (mismo Chromium que en Windows)
npm run dist:win      # dist/RedMD-Setup-<v>.exe y dist/RedMD-<v>-portable.exe
```

`dist:win` compila desde Linux y necesita Wine con soporte de 32 bits, porque el instalador NSIS es de 32 bits:

```sh
sudo dpkg --add-architecture i386 && sudo apt update && sudo apt install wine64 wine32
export WINEPREFIX=$HOME/.cache/redmd-wine   # prefijo propio; uno creado antes de instalar wine32 no sirve
```

## Entregables

- **`RedMD-Setup-<v>.exe`**: instalador en español, por usuario y sin permisos de administrador. Crea un acceso en el menú Inicio y en el escritorio, asocia `.md`, `.markdown`, `.mdown` y `.mkd`, y se registra en "Aplicaciones instaladas" para poder desinstalarlo.
- **`RedMD-<v>-portable.exe`**: un solo archivo, sin instalar. Al abrirlo se descomprime en `%TEMP%`, así que tarda unos segundos más en arrancar.

Los `.exe` no van firmados. La primera vez, SmartScreen muestra "Windows protegió su PC": pulsa "Más información" y luego "Ejecutar de todas formas".

## Probado

- **Linux, con la app real:** `npm test` y `npm run test:e2e`, ambos en verde.
- **Wine 10, con el instalador:** el asistente gráfico arranca con el icono. En una variante solo de prueba, que omite la comprobación de "app abierta" porque usa `tasklist` y Wine no lo tiene, la instalación silenciosa crea los archivos, el acceso en el menú Inicio y la asociación con `.md` en el registro, y el desinstalador lo borra todo.
- **No probado en Wine: la app abierta.** Electron 43 no abre ventanas en Wine 10; incluso una `BrowserWindow` vacía se cierra con código 3, sin relación con Red.MD. La primera prueba real de la app en Windows 11 queda pendiente.

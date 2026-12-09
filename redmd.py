#!/usr/bin/python3
"""Red.MD: editor y visor de Markdown con un estilo de lectura cálido."""
import html
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

import gi
gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("WebKit", "6.0")
gi.require_version("GtkSource", "5")
from gi.repository import Adw, Gio, GLib, Gtk, GtkSource, WebKit

from markdown_it import MarkdownIt
from mdit_py_plugins.dollarmath import dollarmath_plugin
from mdit_py_plugins.footnote import footnote_plugin
from mdit_py_plugins.tasklists import tasklists_plugin
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import get_lexer_by_name
from pygments.util import ClassNotFound

HERE = Path(__file__).resolve().parent
KATEX = Path("/usr/share/javascript/katex")

# ---------------------------------------------------------------- render

COLON_LABEL_DIAGRAMS = {"classDiagram", "classDiagram-v2", "stateDiagram", "stateDiagram-v2"}
COLON_SKIP = re.compile(r"\s*(?:%%|classDef\s|style\s|class\s|cssClass\s|click\s|link\s|callback\s|"
                        r"acc(?:Title|Descr)\b|direction\s)")
LONE_COLON = re.compile(r"(?<!:):(?!:)")


def normalize_mermaid(src):
    """En diagramas de clases y estados, ':' separa nodo y etiqueta, y Mermaid (aún en 11.17) falla con
    un segundo ':' dentro de la etiqueta ("A --> B : x: y"). Se escapan los ':' extra como '#58;',
    la entidad de Mermaid, que se ve igual. Los demás tipos de diagrama no se tocan."""
    lines = src.split("\n")
    i = 0
    if lines and lines[0].strip() == "---":  # frontmatter YAML de configuración
        i = next((k + 1 for k in range(1, len(lines)) if lines[k].strip() == "---"), len(lines))
    head = next((ln.split()[0] for ln in lines[i:] if ln.strip() and not ln.lstrip().startswith("%%")), "")
    if head not in COLON_LABEL_DIAGRAMS:
        return src
    depth, in_note = 0, False  # depth: cuerpo de "class X {", donde ':' es parte del miembro
    for k in range(i, len(lines)):
        ln = lines[k]
        s = ln.strip()
        if in_note:
            in_note = s != "end note"
            continue
        if head.startswith("class"):
            depth += s.count("{") - s.count("}")
            if depth > 0 or "{" in s or "}" in s:
                continue
        elif re.match(r"note\s+(?:left|right)\s+of\s+[^:]+$", s):  # nota multilínea: texto libre
            in_note = True
            continue
        m = LONE_COLON.search(ln)  # ':::' es la sintaxis de clase CSS, no un separador
        if not m or COLON_SKIP.match(ln) or ln.count('"', 0, m.start()) % 2:
            continue
        lines[k] = ln[:m.end()] + LONE_COLON.sub("#58;", ln[m.end():])
    return "\n".join(lines)


def _fence(self, tokens, idx, options, env):
    t = tokens[idx]
    lang = t.info.split()[0] if t.info.strip() else ""
    line = t.map[0] if t.map else 0
    if lang == "mermaid":
        return f'<div class="mermaid" data-line="{line}">{html.escape(normalize_mermaid(t.content))}</div>\n'
    try:
        code = highlight(t.content, get_lexer_by_name(lang), HtmlFormatter(nowrap=True))
    except ClassNotFound:
        code = html.escape(t.content)
    label = html.escape(lang or "text")
    return (f'<div class="code" data-line="{line}"><div class="code-lang">{label}</div>'
            f'<pre class="hl"><code>{code}</code></pre></div>\n')


def _source_lines(state):
    # data-line en cada bloque para el scroll sincronizado
    for t in state.tokens:
        if t.map and t.nesting == 1:
            t.attrSet("data-line", str(t.map[0]))


md = (MarkdownIt("commonmark", {"html": False, "linkify": True})  # ponytail: sin HTML crudo
      .enable(["table", "strikethrough", "linkify"])
      .use(tasklists_plugin).use(footnote_plugin).use(dollarmath_plugin, double_inline=True))
md.add_render_rule("fence", _fence)
md.core.ruler.push("source_lines", _source_lines)


def render(text):
    return md.render(text)


# ---------------------------------------------------------------- exportación (funciones puras)

def export_dirs(path):
    """Carpetas hermanas del archivo exportado: (páginas, diagramas)."""
    path = Path(path)
    return path.parent / f"{path.stem}_paginas", path.parent / f"{path.stem}_diagramas"


def svg_document(svg):
    """Convierte el <svg> de mermaid en un archivo .svg autónomo con tamaño fijo."""
    m = re.match(r"\s*<svg\b[^>]*>", svg)
    if not m:
        raise ValueError("no es un SVG")
    tag = m.group(0)
    vb = re.search(r'\sviewBox="([^"]+)"', tag)
    parts = vb.group(1).replace(",", " ").split() if vb else []
    if len(parts) == 4:
        # mermaid usa width="100%" + max-width, que fuera del navegador se ve diminuto o gigante
        w, h = float(parts[2]), float(parts[3])
        tag = re.sub(r'\s(?:width|height)="[^"]*"', "", tag)
        tag = re.sub(r"max-width:\s*[^;\"]*;?\s*", "", tag)
        tag = tag.replace("<svg", f'<svg width="{w:g}" height="{h:g}"', 1)
    if "xmlns=" not in tag:
        tag = tag.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    if "xml:space=" not in tag:
        # mermaid pone cada palabra en un <tspan> con el espacio delante; sin esto librsvg/Inkscape lo comen
        tag = tag.replace("<svg", '<svg xml:space="preserve"', 1)
    # con etiquetas <text> mermaid no decodifica el '#58;' de normalize_mermaid y queda escapado como texto
    body = svg[m.end():].replace("&amp;#58;", ":")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + tag + body + "\n"


def write_svgs(folder, svgs):
    """Escribe diagrama-N.svg en folder, borrando solo los diagrama-N.svg de una exportación anterior."""
    folder = Path(folder)
    if folder.is_dir():
        for p in folder.iterdir():
            if re.fullmatch(r"diagrama-\d+\.svg", p.name):
                p.unlink()
    if not svgs:
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()
        return []
    folder.mkdir(parents=True, exist_ok=True)
    out = []
    for i, svg in enumerate(svgs, 1):
        p = folder / f"diagrama-{i}.svg"
        p.write_text(svg_document(svg), encoding="utf-8")
        out.append(p)
    return out


def collect_pages(src, dest, stem, ext):
    """Mueve las páginas de pdftoppm (page-1.png o page-01.png…) a dest/<stem>-N<ext>, en orden."""
    src, dest = Path(src), Path(dest)
    found = sorted((int(m.group(1)), p) for p in src.iterdir()
                   if (m := re.fullmatch(r"page-(\d+)\.(?:png|jpg)", p.name)))
    dest.mkdir(parents=True, exist_ok=True)
    for p in dest.iterdir():  # páginas sobrantes de una exportación anterior más larga
        if re.fullmatch(rf"{re.escape(stem)}-\d+\.(?:png|jpe?g)", p.name):
            p.unlink()
    out = []
    for i, (_, p) in enumerate(found, 1):
        target = dest / f"{stem}-{i}{ext}"
        shutil.move(p, target)
        out.append(target)
    return out


def pdftoppm_argv(pdf, prefix, ext, dpi=150):
    fmt = ["-png"] if ext == ".png" else ["-jpeg", "-jpegopt", "quality=92"]
    return ["pdftoppm", "-r", str(dpi), *fmt, str(pdf), str(prefix)]


def plural(n, one, many):
    return f"{n} {one if n == 1 else many}"

# ---------------------------------------------------------------- vista previa (HTML)

def shell_html():
    light = HtmlFormatter(style="friendly").get_style_defs("html:not(.dark) .hl")
    dark = HtmlFormatter(style="github-dark").get_style_defs("html.dark .hl")
    css = (HERE / "style.css").read_text()
    return f"""<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="{(KATEX / 'katex.min.css').as_uri()}">
<style>{light}\n{dark}\n{css}</style>
<script src="{(KATEX / 'katex.min.js').as_uri()}"></script>
<script src="{(HERE / 'mermaid.min.js').as_uri()}"></script>
<script>
let theme = 'light', mid = 0, gen = 0;
const mermaidConfig = extra => Object.assign({{startOnLoad: false, securityLevel: 'strict',
  suppressErrorRendering: true, theme: theme === 'dark' ? 'dark' : 'default'}}, extra);
async function renderExtras() {{
  const my = ++gen;  // si llega contenido nuevo mientras renderizamos, este render queda obsoleto
  for (const el of document.querySelectorAll('.math')) {{
    el.dataset.src ??= el.textContent;
    try {{ katex.render(el.dataset.src, el, {{displayMode: el.classList.contains('block'), throwOnError: false}}); }} catch (e) {{}}
  }}
  mermaid.initialize(mermaidConfig());
  for (const el of document.querySelectorAll('.mermaid')) {{
    if (my !== gen) return;
    el.dataset.src ??= el.textContent;
    try {{
      const {{svg}} = await mermaid.render('m' + (mid++), el.dataset.src);
      if (my === gen) el.innerHTML = svg;
    }} catch (e) {{
      if (my !== gen) return;
      el.innerHTML = '<pre class="mermaid-error"></pre>';
      el.firstChild.textContent = 'Error de Mermaid: ' + String(e.message || e);
    }}
  }}
}}
// SVG autónomos de cada diagrama: tema claro y etiquetas en <text> (sin foreignObject) para visores externos
async function exportSvgs() {{
  const out = [];
  mermaid.initialize(mermaidConfig({{theme: 'default', htmlLabels: false, flowchart: {{htmlLabels: false}}}}));
  try {{
    for (const el of document.querySelectorAll('.mermaid')) {{
      let svg = null;
      try {{ svg = (await mermaid.render('x' + (mid++), el.dataset.src ?? el.textContent)).svg; }}
      catch (e) {{ svg = el.querySelector('svg')?.outerHTML ?? null; }}
      if (!svg) continue;  // diagrama con error de sintaxis: no hay nada que exportar
      const box = document.createElement('div');
      box.innerHTML = svg;
      out.push(new XMLSerializer().serializeToString(box.querySelector('svg')));
    }}
  }} finally {{
    mermaid.initialize(mermaidConfig());
  }}
  return out;
}}
function setContent(h) {{ document.body.innerHTML = h; return renderExtras(); }}
function setTheme(t) {{
  theme = t; document.documentElement.classList.toggle('dark', t === 'dark');
  for (const el of document.querySelectorAll('.mermaid')) el.textContent = el.dataset.src || el.textContent;
  return renderExtras();
}}
function scrollToLine(n) {{
  let prev = null, next = null;
  for (const e of document.querySelectorAll('[data-line]')) {{
    if (+e.dataset.line <= n) prev = e; else {{ next = e; break; }}
  }}
  if (!prev) return window.scrollTo(0, 0);
  const top = e => e.getBoundingClientRect().top + scrollY;
  let y = top(prev);
  if (next) y += (top(next) - y) * (n - prev.dataset.line) / (next.dataset.line - prev.dataset.line);
  window.scrollTo(0, y - 16);
}}
</script></head><body></body></html>"""

# ---------------------------------------------------------------- documento (una pestaña)

class Doc(Gtk.Paned):
    def __init__(self, win, path=None):
        super().__init__(orientation=Gtk.Orientation.HORIZONTAL, wide_handle=True)
        self.win, self.path, self._pending, self.page, self.ready = win, None, 0, None, False

        self.buffer = GtkSource.Buffer(language=GtkSource.LanguageManager.get_default().get_language("markdown"))
        self.view = GtkSource.View(buffer=self.buffer, monospace=True, show_line_numbers=True,
                                   highlight_current_line=True, wrap_mode=Gtk.WrapMode.WORD_CHAR,
                                   tab_width=4, left_margin=8, top_margin=8)
        self.scroll = Gtk.ScrolledWindow(child=self.view, hexpand=True)
        self.set_start_child(self.scroll)

        self.web = WebKit.WebView(hexpand=True)
        s = self.web.get_settings()
        s.set_allow_file_access_from_file_urls(True)
        s.set_print_backgrounds(True)
        self.web.connect("decide-policy", self._on_policy)
        self.web.connect("load-changed", lambda w, e: e == WebKit.LoadEvent.FINISHED and self._loaded())
        self.set_end_child(self.web)

        self.buffer.connect("changed", self._on_changed)
        self.buffer.connect("modified-changed", lambda *_: self.update_title())
        self.scroll.get_vadjustment().connect("value-changed", lambda *_: self.sync_scroll())
        self.update_scheme()
        if path:
            self.load(path)
        else:
            self._load_shell()

    # --- archivo
    def load(self, path):
        self.path = Path(path)
        self.buffer.begin_irreversible_action()
        self.buffer.set_text(self.path.read_text(encoding="utf-8", errors="replace"))
        self.buffer.end_irreversible_action()
        self.buffer.set_modified(False)
        self.buffer.place_cursor(self.buffer.get_start_iter())
        self._load_shell()

    def save(self, path=None):
        if path:
            self.path = Path(path)
            self._load_shell()  # cambia la carpeta base para imágenes relativas
        self.path.write_text(self.text(), encoding="utf-8")
        self.buffer.set_modified(False)

    def text(self):
        return self.buffer.get_text(self.buffer.get_start_iter(), self.buffer.get_end_iter(), True)

    def is_blank(self):
        return self.path is None and not self.buffer.get_modified() and self.buffer.get_char_count() == 0

    def title(self):
        name = self.path.name if self.path else "Sin título"
        return ("• " if self.buffer.get_modified() else "") + name

    def update_title(self):
        if self.page:
            self.page.set_title(self.title())
            self.page.set_tooltip(str(self.path or ""))
        self.win.update_title()

    # --- vista previa
    def _load_shell(self):
        self.ready = False
        base = (self.path.parent if self.path else Path.home()).as_uri() + "/"
        self.web.load_html(shell_html(), base)

    def _loaded(self):
        self.ready = True
        self.js(f"setTheme({json.dumps(self.win.theme())})")
        self.refresh()

    def _on_changed(self, *_):
        if self._pending:
            GLib.source_remove(self._pending)
        self._pending = GLib.timeout_add(250, self._debounced)

    def _debounced(self):
        self._pending = 0
        self.refresh()
        return False

    def refresh(self):
        self.js(f"setContent({json.dumps(render(self.text()))})", self.sync_scroll)

    def sync_scroll(self):
        if not self.win.sync_enabled():
            return
        y = self.scroll.get_vadjustment().get_value()
        it, top = self.view.get_line_at_y(int(y))
        _, h = self.view.get_line_yrange(it)
        self.js(f"scrollToLine({it.get_line() + (y - top) / max(h, 1):.3f})")

    def js(self, code, done=None):
        if not self.ready:  # la página aún carga; _loaded() refresca todo
            return
        # call_async_javascript_function espera a que la promesa (p.ej. mermaid) termine
        self.web.call_async_javascript_function(f"return {code}", -1, None, None, None, None, self._js_done, done)

    def _js_done(self, web, result, done):
        try:
            web.call_async_javascript_function_finish(result)
        except GLib.Error as e:
            print("JS:", e.message, file=sys.stderr)
        if done:
            done()

    def js_json(self, code, done):
        """Evalúa code (puede ser una promesa) y entrega su valor JSON a done(valor, error)."""
        def finish(web, result, _):
            try:
                value = web.call_async_javascript_function_finish(result).to_string()
            except GLib.Error as e:
                return done(None, e.message)
            done(json.loads(value), None)
        self.web.call_async_javascript_function(f"return JSON.stringify(await {code})", -1, None, None, None,
                                                None, finish, None)

    def update_scheme(self):
        name = "Adwaita-dark" if self.win.theme() == "dark" else "Adwaita"
        self.buffer.set_style_scheme(GtkSource.StyleSchemeManager.get_default().get_scheme(name))

    def _on_policy(self, web, decision, kind):
        if kind != WebKit.PolicyDecisionType.NAVIGATION_ACTION:
            return False
        action = decision.get_navigation_action()
        uri = action.get_request().get_uri()
        if action.get_navigation_type() == WebKit.NavigationType.LINK_CLICKED:
            if uri.split("#")[0] != web.get_uri().split("#")[0]:
                decision.ignore()
                Gtk.UriLauncher.new(uri).launch(self.win, None, None)
                return True
        return False

    # --- exportar (siempre en tema claro)
    # PDF: archivo.pdf. Imagen: el mismo PDF A4 rasterizado, una imagen por página en archivo_paginas/.
    # Ambos: cada diagrama Mermaid como SVG en archivo_diagramas/.
    def export(self, path, on_finish=None):
        path = Path(path)
        ext = path.suffix.lower()
        pages_dir, svg_dir = export_dirs(path)
        if not self.ready:
            return self.win.toast("La vista previa aún está cargando; intenta de nuevo")
        tmp = tempfile.TemporaryDirectory(prefix="redmd-")

        def finish(msg, error=None):
            tmp.cleanup()
            self.js(f"setTheme({json.dumps(self.win.theme())})")
            self.win.toast(f"Error: {error}" if error else msg)
            print(f"export {path.name}: {error or msg}", file=sys.stderr)
            on_finish and on_finish(error)

        def svgs(msg):
            def done(value, error):
                if error:
                    return finish(None, f"diagramas SVG: {error}")
                try:
                    n = len(write_svgs(svg_dir, value))
                except (OSError, ValueError) as e:
                    return finish(None, f"diagramas SVG: {e}")
                finish(msg + (f" y {plural(n, 'diagrama SVG', 'diagramas SVG')} en {svg_dir.name}/" if n else ""))
            self.js_json("exportSvgs()", done)

        def pages():
            def done(proc, result):
                try:
                    _, _, err = proc.communicate_utf8_finish(result)
                except GLib.Error as e:
                    return finish(None, e.message)
                if not proc.get_successful():
                    return finish(None, f"pdftoppm: {(err or '').strip()}")
                try:
                    n = len(collect_pages(tmp.name, pages_dir, path.stem, ext))
                except OSError as e:
                    return finish(None, str(e))
                if not n:
                    return finish(None, "pdftoppm no generó páginas")
                svgs(f"Exportadas {plural(n, 'página', 'páginas')} en {pages_dir.name}/")
            try:
                proc = Gio.Subprocess.new(pdftoppm_argv(Path(tmp.name) / "doc.pdf", Path(tmp.name) / "page", ext),
                                          Gio.SubprocessFlags.STDERR_PIPE)
            except GLib.Error as e:  # sin poppler-utils
                return finish(None, f"no se pudo ejecutar pdftoppm ({e.message})")
            proc.communicate_utf8_async(None, None, done)

        def go():
            if ext == ".pdf":
                self._export_pdf(path, lambda: svgs(f"Exportado: {path.name}"), lambda e: finish(None, e))
            else:
                self._export_pdf(Path(tmp.name) / "doc.pdf", pages, lambda e: finish(None, e))

        self.js("setTheme('light')", go)

    def _export_pdf(self, path, on_done, on_error):
        settings = Gtk.PrintSettings()
        settings.set_printer("Print to File")
        settings.set(Gtk.PRINT_SETTINGS_OUTPUT_FILE_FORMAT, "pdf")
        settings.set(Gtk.PRINT_SETTINGS_OUTPUT_URI, path.as_uri())
        setup = Gtk.PageSetup()
        setup.set_paper_size(Gtk.PaperSize.new(Gtk.PAPER_NAME_A4))
        for side in ("top", "bottom", "left", "right"):
            getattr(setup, f"set_{side}_margin")(18, Gtk.Unit.MM)
        op = WebKit.PrintOperation.new(self.web)
        op.set_print_settings(settings)
        op.set_page_setup(setup)
        failed = []  # WebKit emite "failed" y después "finished"
        op.connect("failed", lambda o, e: failed.append(e.message))
        op.connect("finished", lambda *_: on_error(failed[0]) if failed else on_done())
        op.print_()

# ---------------------------------------------------------------- ventana

def md_filter():
    f = Gtk.FileFilter(name="Markdown")
    for p in ("*.md", "*.markdown", "*.mdown", "*.mkd", "*.txt"):
        f.add_pattern(p)
    store = Gio.ListStore.new(Gtk.FileFilter)
    store.append(f)
    return store


class Window(Adw.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, default_width=1300, default_height=850)
        self.style = Adw.StyleManager.get_default()
        self.style.connect("notify::dark", self._on_theme)

        self.tabs = Adw.TabView()
        self.tabs.connect("notify::selected-page", lambda *_: self.update_title())
        self.tabs.connect("close-page", self._on_close_page)
        self.tabs.connect("create-window", lambda *_: None)

        header = Adw.HeaderBar()
        self.wtitle = Adw.WindowTitle()
        header.set_title_widget(self.wtitle)
        for icon, action, tip in (("document-open-symbolic", "win.open", "Abrir (Ctrl+O)"),
                                  ("tab-new-symbolic", "win.new", "Nueva pestaña (Ctrl+T)")):
            header.pack_start(Gtk.Button(icon_name=icon, action_name=action, tooltip_text=tip))
        menu = Gio.Menu()
        sec = Gio.Menu()
        sec.append("Guardar", "win.save")
        sec.append("Guardar como…", "win.save-as")
        menu.append_section(None, sec)
        sec = Gio.Menu()
        sec.append("Exportar a PDF…", "win.export-pdf")
        sec.append("Exportar a imagen (PNG/JPG)…", "win.export-img")
        menu.append_section(None, sec)
        sec = Gio.Menu()
        sec.append("Mostrar editor", "win.show-editor")
        sec.append("Scroll sincronizado", "win.sync-scroll")
        menu.append_section(None, sec)
        header.pack_end(Gtk.MenuButton(icon_name="open-menu-symbolic", menu_model=menu, primary=True))
        header.pack_end(Gtk.Button(icon_name="document-save-symbolic", action_name="win.save",
                                   tooltip_text="Guardar (Ctrl+S)"))

        self.toasts = Adw.ToastOverlay(child=self.tabs)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        box.append(header)
        box.append(Adw.TabBar(view=self.tabs, autohide=False))
        box.append(self.toasts)
        self.toasts.set_vexpand(True)
        self.set_content(box)

        for name, cb in (("new", lambda *_: self.new_tab()), ("open", self.on_open), ("save", self.on_save),
                         ("save-as", self.on_save_as), ("close-tab", self.on_close_tab),
                         ("export-pdf", lambda *_: self.on_export(".pdf")),
                         ("export-img", lambda *_: self.on_export(".png"))):
            a = Gio.SimpleAction(name=name)
            a.connect("activate", cb)
            self.add_action(a)
        self.show_editor = Gio.SimpleAction.new_stateful("show-editor", None, GLib.Variant.new_boolean(True))
        self.show_editor.connect("change-state", self._on_show_editor)
        self.add_action(self.show_editor)
        self.sync = Gio.SimpleAction.new_stateful("sync-scroll", None, GLib.Variant.new_boolean(True))
        self.sync.connect("change-state", lambda a, v: (a.set_state(v), v.get_boolean() and self.doc and self.doc.sync_scroll()))
        self.add_action(self.sync)
        self.connect("close-request", self._on_close_request)

    # --- utilidades
    @property
    def doc(self):
        page = self.tabs.get_selected_page()
        return page.get_child() if page else None

    def docs(self):
        return [self.tabs.get_nth_page(i).get_child() for i in range(self.tabs.get_n_pages())]

    def theme(self):
        return "dark" if self.style.get_dark() else "light"

    def sync_enabled(self):
        return self.sync.get_state().get_boolean()

    def toast(self, msg):
        self.toasts.add_toast(Adw.Toast(title=msg, timeout=3))

    def update_title(self):
        d = self.doc
        self.wtitle.set_title(d.title() if d else "Red.MD")
        self.wtitle.set_subtitle(str(d.path.parent) if d and d.path else "")

    def new_tab(self, path=None):
        d = self.doc
        if path and d and d.is_blank():  # reutiliza una pestaña vacía
            d.load(path)
            d.update_title()
            return d
        d = Doc(self, path)
        d.get_start_child().set_visible(self.show_editor.get_state().get_boolean())
        d.page = self.tabs.append(d)
        d.update_title()
        self.tabs.set_selected_page(d.page)
        GLib.idle_add(lambda: d.set_position(d.get_width() // 2) and False)
        return d

    def open_path(self, path):
        for d in self.docs():
            if d.path and d.path.resolve() == Path(path).resolve():
                self.tabs.set_selected_page(d.page)
                return
        try:
            self.new_tab(path)
        except OSError as e:
            self.toast(f"No se pudo abrir: {e}")

    def _on_theme(self, *_):
        for d in self.docs():
            d.update_scheme()
            d.js(f"setTheme({json.dumps(self.theme())})")

    def _on_show_editor(self, action, value):
        action.set_state(value)
        for d in self.docs():
            d.get_start_child().set_visible(value.get_boolean())

    # --- acciones de archivo
    def on_open(self, *_):
        dlg = Gtk.FileDialog(title="Abrir Markdown", filters=md_filter())

        def done(dlg, res):
            try:
                files = dlg.open_multiple_finish(res)
            except GLib.Error:
                return
            for i in range(files.get_n_items()):
                self.open_path(files.get_item(i).get_path())
        dlg.open_multiple(self, None, done)

    def on_save(self, *_, then=None):
        d = self.doc
        if not d:
            return
        if d.path is None:
            return self.on_save_as(then=then)
        try:
            d.save()
            then and then()
        except OSError as e:
            self.toast(f"Error al guardar: {e}")

    def on_save_as(self, *_, then=None):
        d = self.doc
        if not d:
            return
        dlg = Gtk.FileDialog(title="Guardar como", initial_name=d.path.name if d.path else "documento.md",
                             filters=md_filter())

        def done(dlg, res):
            try:
                path = dlg.save_finish(res).get_path()
                d.save(path)
                d.update_title()
                then and then()
            except GLib.Error:
                pass
            except OSError as e:
                self.toast(f"Error al guardar: {e}")
        dlg.save(self, None, done)

    def on_export(self, ext):
        d = self.doc
        if not d:
            return
        stem = d.path.stem if d.path else "documento"
        f = Gtk.FileFilter(name="PDF" if ext == ".pdf" else "Imagen (PNG, JPG, JPEG)")
        for p in (["*.pdf"] if ext == ".pdf" else ["*.png", "*.jpg", "*.jpeg"]):
            f.add_pattern(p)
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(f)
        dlg = Gtk.FileDialog(title="Exportar", initial_name=stem + ext, filters=store)
        if d.path:
            dlg.set_initial_folder(Gio.File.new_for_path(str(d.path.parent)))

        def done(dlg, res):
            try:
                path = Path(dlg.save_finish(res).get_path())
            except GLib.Error:
                return
            if ext != ".pdf" and path.suffix.lower() not in (".png", ".jpg", ".jpeg"):
                path = path.with_suffix(".png")
            d.export(path)
        dlg.save(self, None, done)

    # --- cierre con cambios sin guardar
    def on_close_tab(self, *_):
        page = self.tabs.get_selected_page()
        if page:
            self.tabs.close_page(page)

    def _ask_discard(self, heading, body, on_response):
        dlg = Adw.AlertDialog(heading=heading, body=body)
        dlg.add_response("cancel", "Cancelar")
        dlg.add_response("discard", "Descartar")
        dlg.add_response("save", "Guardar")
        dlg.set_response_appearance("discard", Adw.ResponseAppearance.DESTRUCTIVE)
        dlg.set_response_appearance("save", Adw.ResponseAppearance.SUGGESTED)
        dlg.set_default_response("save")
        dlg.set_close_response("cancel")
        dlg.connect("response", lambda _, r: on_response(r))
        dlg.present(self)

    def _on_close_page(self, view, page):
        d = page.get_child()
        if not d.buffer.get_modified():
            view.close_page_finish(page, True)
            if view.get_n_pages() == 0:
                self.new_tab()
            return True

        def resp(r):
            if r == "save":
                view.set_selected_page(page)
                view.close_page_finish(page, False)
                self.on_save(then=lambda: view.close_page(page))
            else:
                view.close_page_finish(page, r == "discard")
                if r == "discard" and view.get_n_pages() == 0:
                    self.new_tab()
        self._ask_discard(f"¿Guardar cambios en «{d.title().lstrip('• ')}»?",
                          "Si no los guardas, se perderán.", resp)
        return True

    def _on_close_request(self, *_):
        dirty = [d for d in self.docs() if d.buffer.get_modified()]
        if not dirty:
            return False

        def resp(r):
            if r == "discard":
                self.destroy()
            elif r == "save":
                self._save_all_then_close(dirty)
        names = ", ".join(d.title().lstrip("• ") for d in dirty)
        self._ask_discard("¿Guardar cambios antes de salir?", f"Documentos sin guardar: {names}", resp)
        return True

    def _save_all_then_close(self, dirty):
        if not dirty:
            return self.destroy()
        self.tabs.set_selected_page(dirty[0].page)
        self.on_save(then=lambda: self._save_all_then_close(dirty[1:]))

# ---------------------------------------------------------------- app

class App(Adw.Application):
    def __init__(self):
        super().__init__(application_id="io.github.redmd", flags=Gio.ApplicationFlags.HANDLES_OPEN)
        for action, keys in (("win.new", ["<Ctrl>n", "<Ctrl>t"]), ("win.open", ["<Ctrl>o"]),
                             ("win.save", ["<Ctrl>s"]), ("win.save-as", ["<Ctrl><Shift>s"]),
                             ("win.close-tab", ["<Ctrl>w"]), ("win.export-pdf", ["<Ctrl>p"]),
                             ("win.export-img", ["<Ctrl><Shift>e"]), ("win.show-editor", ["F9"])):
            self.set_accels_for_action(action, keys)

    def window(self):
        win = self.get_active_window()
        if not win:
            win = Window(self)
            win.present()
        return win

    def do_activate(self):
        win = self.window()
        if not win.docs():
            win.new_tab()

    def do_open(self, files, n, hint):
        win = self.window()
        for f in files:
            win.open_path(f.get_path())
        if not win.docs():
            win.new_tab()


def selftest():
    out = render("# T\n\n- [x] a\n\n|a|b|\n|-|-|\n|1|2|\n\n$x^2$\n\n```mermaid\ngraph LR\nA-->B\n```\n\n"
                 "```python\nx = 1\n```\n\nhttps://example.com\n")
    for needle in ('data-line="0"', "task-list-item", "<table", 'class="math inline"',
                   'class="mermaid"', 'class="code-lang">python', 'href="https://example.com"'):
        assert needle in out, needle
    assert "<script>" not in render("<script>alert(1)</script>")
    print("selftest OK")


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        selftest()
    else:
        sys.exit(App().run(sys.argv))

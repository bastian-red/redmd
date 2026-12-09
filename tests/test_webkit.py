"""Integración: la app real (Window + Doc + WebKit) renderiza y exporta. Necesita sesión gráfica, ~15 s.

    python3 -m unittest tests/test_webkit.py
"""
import json
import os
import re
import struct
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import redmd  # noqa: E402
from redmd import Adw, Gio, GLib  # noqa: E402

FIXTURE = HERE / "fixtures" / "diagramas.md"
N_DIAGRAMS = FIXTURE.read_text().count("```mermaid")
STATUS = """(async () => {{ await {call};
  return [...document.querySelectorAll('.mermaid')].map(e => e.querySelector('.mermaid-error')
    ? 'ERR ' + e.textContent : e.querySelector('svg') ? 'ok' : 'vacío'); }})()"""
SINGLE = '<div class="mermaid">graph LR\nA-->B</div>'
BROKEN = '<div class="mermaid">stateDiagram-v2\nnó-a --> B</div>'
RACE = f"""(async () => {{
  await Promise.all([setContent({json.dumps(BROKEN * 3)}), setContent({json.dumps(SINGLE)})]);
  return {{svgs: document.querySelectorAll('.mermaid svg').length,
          errors: document.querySelectorAll('.mermaid-error').length,
          blocks: document.querySelectorAll('.mermaid').length,
          stray: [...document.body.children].filter(e => !e.classList.contains('mermaid')).length}};
}})()"""


def svg_text(svg):
    """Texto visible de un SVG (sin <style>), con espacios normalizados: mermaid parte etiquetas en <tspan>."""
    root = ET.fromstring(svg.encode())
    words = [w for el in root.iter() if el.tag.split("}")[-1] in ("text", "tspan", "div", "span", "p")
             for w in (el.text or "").split()]
    return " ".join(words)


def jpeg_size(path):
    data = Path(path).read_bytes()
    i = 2
    while i < len(data):
        marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + length
    raise ValueError("sin SOF")


@unittest.skipUnless(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"), "necesita sesión gráfica")
class WebKitEndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls._tmp.name)
        cls.r = {}
        app = Adw.Application(application_id=None, flags=Gio.ApplicationFlags.NON_UNIQUE)
        steps = []

        def step(fn):
            steps.append(fn)
            return fn

        def nxt(*_):
            GLib.idle_add(lambda: (steps.pop(0)() if steps else app.quit()) and False)

        def activate(app):
            cls.win = redmd.Window(app)
            cls.win.present()
            cls.doc = cls.win.new_tab(str(FIXTURE))
            GLib.timeout_add(100, wait_ready)
            GLib.timeout_add_seconds(120, lambda: (cls.r.setdefault("timeout", True), app.quit()) and False)

        def wait_ready():
            if not cls.doc.ready:
                return True
            nxt()
            return False

        def js(key, code):
            def done(value, error):
                cls.r[key] = error or value
                nxt()
            cls.doc.js_json(code, done)

        def export(key, name):
            def done(error):
                cls.r[key] = error
                pages = cls.out / "doc_paginas"
                cls.r[key + "_files"] = sorted(f.name for f in pages.iterdir()) if pages.is_dir() else []
                nxt()
            cls.doc.export(cls.out / name, on_finish=done)

        step(lambda: js("light", STATUS.format(call="setTheme('light')")))
        step(lambda: js("dark", STATUS.format(call="setTheme('dark')")))
        step(lambda: js("labels", "(async () => [...document.querySelectorAll('.mermaid svg')].map(e => e.textContent).join(' '))()"))
        step(lambda: js("svgs", "exportSvgs()"))
        step(lambda: js("theme_after_svgs", "(async () => mermaid.mermaidAPI.getConfig().theme)()"))
        step(lambda: export("pdf", "doc.pdf"))
        step(lambda: export("png", "doc.png"))
        step(lambda: export("jpg", "doc.jpg"))
        step(lambda: js("race", RACE))
        step(lambda: js("dark_restored", "(async () => document.documentElement.classList.contains('dark'))()"))

        app.connect("activate", activate)
        cls.win_theme = None
        app.run([])
        cls.win_theme = cls.win.theme()

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_0_no_timeout(self):
        self.assertNotIn("timeout", self.r)

    def test_todos_los_diagramas_renderizan_en_claro_y_oscuro(self):
        for theme in ("light", "dark"):
            with self.subTest(theme=theme):
                self.assertEqual(len(self.r[theme]), N_DIAGRAMS)
                bad = [(i + 1, s) for i, s in enumerate(self.r[theme]) if s != "ok"]
                self.assertEqual(bad, [])

    def test_export_svgs_un_xml_valido_por_diagrama(self):
        svgs = self.r["svgs"]
        self.assertEqual(len(svgs), N_DIAGRAMS)
        for i, svg in enumerate(svgs, 1):
            with self.subTest(diagrama=i):
                root = ET.fromstring(redmd.svg_document(svg).encode())
                self.assertEqual(root.tag, "{http://www.w3.org/2000/svg}svg")
                self.assertGreater(float(root.get("width")), 0)

    def test_etiquetas_con_dos_puntos_se_ven_bien(self):
        labels = self.r["labels"]
        for text in ("primário: segue-o e aplica o log", "votos: mayoría", "réplica: síncrona",
                     "cada 50 ms", "https://mermaid.js.org"):
            self.assertIn(text, labels)
        self.assertNotIn("#58;", labels)
        exported = " ".join(svg_text(redmd.svg_document(svg)) for svg in self.r["svgs"])
        self.assertNotIn("#58;", exported)
        for text in ("primário: segue-o e aplica o log", "réplica: síncrona", "https://mermaid.js.org"):
            self.assertIn(text, exported)

    def test_export_svgs_restaura_config(self):
        self.assertEqual(self.r["theme_after_svgs"], "dark")

    def test_pdf_y_diagramas(self):
        self.assertIsNone(self.r["pdf"])
        self.assertEqual((self.out / "doc.pdf").read_bytes()[:5], b"%PDF-")
        svgs = sorted((self.out / "doc_diagramas").iterdir(), key=lambda p: int(re.search(r"\d+", p.name)[0]))
        self.assertEqual([p.name for p in svgs], [f"diagrama-{i}.svg" for i in range(1, N_DIAGRAMS + 1)])
        for p in svgs:
            ET.parse(p)
        # la etiqueta del caso reportado (dos «:») llega al SVG
        self.assertTrue(any("primário: segue-o e aplica o log" in svg_text(p.read_text()) for p in svgs))

    def test_png_una_imagen_por_pagina_a4(self):
        self.assertIsNone(self.r["png"])
        names = self.r["png_files"]  # listado justo después de exportar PNG (la exportación JPG lo reemplaza)
        self.assertGreater(len(names), 1)
        self.assertEqual(sorted(names), sorted(f"doc-{i}.png" for i in range(1, len(names) + 1)))
        self.assertFalse((self.out / "doc.png").exists())

    def test_jpg_reemplaza_paginas_png(self):
        names = self.r["jpg_files"]
        self.assertEqual(len(names), len(self.r["png_files"]))
        self.assertTrue(all(n.endswith(".jpg") for n in names))

    def test_jpg_paginas(self):
        self.assertIsNone(self.r["jpg"])
        pages = list((self.out / "doc_paginas").glob("doc-*.jpg"))
        self.assertGreater(len(pages), 1)
        for p in pages:
            w, h = jpeg_size(p)
            self.assertAlmostEqual(h / w, 297 / 210, places=2)  # A4
            self.assertAlmostEqual(w, 1240, delta=2)  # 210 mm a 150 dpi

    def test_render_concurrente_gana_el_ultimo(self):
        self.assertEqual(self.r["race"], {"svgs": 1, "errors": 0, "blocks": 1, "stray": 0})

    def test_tema_restaurado_tras_exportar(self):
        self.assertEqual(self.r["dark_restored"], self.win_theme == "dark")


if __name__ == "__main__":
    unittest.main()

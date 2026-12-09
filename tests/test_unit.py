"""Gate tests: funciones puras de render y exportación. Sin pantalla, <1 s.

    python3 -m unittest tests/test_unit.py
"""
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import redmd  # noqa: E402

SVG_NS = "{http://www.w3.org/2000/svg}"
MERMAID_SVG = ('<svg aria-roledescription="stateDiagram" role="graphics-document document" '
               'viewBox="0 0 320.5 184" style="max-width: 320.5px; background-color: white;" '
               'xmlns="http://www.w3.org/2000/svg" width="100%" id="x0">'
               '<g><rect stroke-width="1" width="10" height="5"/><text>Primário: ok</text></g></svg>')


class SvgDocument(unittest.TestCase):
    def test_xml_valido_con_tamano_del_viewbox(self):
        doc = redmd.svg_document(MERMAID_SVG)
        self.assertTrue(doc.startswith('<?xml version="1.0" encoding="UTF-8"?>\n<svg'))
        root = ET.fromstring(doc.encode())
        self.assertEqual(root.tag, SVG_NS + "svg")
        self.assertEqual((root.get("width"), root.get("height")), ("320.5", "184"))
        self.assertNotIn("max-width", root.get("style"))
        self.assertIn("background-color: white", root.get("style"))

    def test_no_toca_atributos_internos(self):
        root = ET.fromstring(redmd.svg_document(MERMAID_SVG).encode())
        rect = root.find(f"{SVG_NS}g/{SVG_NS}rect")
        self.assertEqual((rect.get("width"), rect.get("height"), rect.get("stroke-width")), ("10", "5", "1"))
        self.assertEqual(root.find(f"{SVG_NS}g/{SVG_NS}text").text, "Primário: ok")

    def test_decodifica_dos_puntos_escapados(self):
        svg = '<svg viewBox="0 0 1 1"><text><tspan>votos&amp;#58;</tspan><tspan> mayoría</tspan></text></svg>'
        root = ET.fromstring(redmd.svg_document(svg).encode())
        self.assertEqual("".join(root.itertext()), "votos: mayoría")

    def test_preserva_espacios_entre_tspan(self):
        root = ET.fromstring(redmd.svg_document(MERMAID_SVG).encode())
        self.assertEqual(root.get("{http://www.w3.org/XML/1998/namespace}space"), "preserve")

    def test_agrega_xmlns_si_falta(self):
        root = ET.fromstring(redmd.svg_document('<svg viewBox="0 0 10 20"><g/></svg>').encode())
        self.assertEqual(root.tag, SVG_NS + "svg")
        self.assertEqual((root.get("width"), root.get("height")), ("10", "20"))

    def test_sin_viewbox_deja_tamano(self):
        root = ET.fromstring(redmd.svg_document('<svg width="7" height="8"/>').encode())
        self.assertEqual((root.get("width"), root.get("height")), ("7", "8"))

    def test_rechaza_no_svg(self):
        with self.assertRaises(ValueError):
            redmd.svg_document("<div>nope</div>")


class Rutas(unittest.TestCase):
    def test_carpetas_hermanas(self):
        pages, svgs = redmd.export_dirs("/x/informe.final.png")
        self.assertEqual(pages, Path("/x/informe.final_paginas"))
        self.assertEqual(svgs, Path("/x/informe.final_diagramas"))

    def test_pdftoppm_argv(self):
        self.assertEqual(redmd.pdftoppm_argv("/t/d.pdf", "/t/page", ".png"),
                         ["pdftoppm", "-r", "150", "-png", "/t/d.pdf", "/t/page"])
        self.assertEqual(redmd.pdftoppm_argv("/t/d.pdf", "/t/page", ".jpeg")[3:6],
                         ["-jpeg", "-jpegopt", "quality=92"])

    def test_plural(self):
        self.assertEqual(redmd.plural(1, "página", "páginas"), "1 página")
        self.assertEqual(redmd.plural(3, "página", "páginas"), "3 páginas")


class Archivos(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def test_collect_pages_orden_numerico_con_ceros(self):
        src, dest = self.tmp / "src", self.tmp / "doc_paginas"
        src.mkdir()
        for n in (1, 2, 10, 11):  # pdftoppm rellena con ceros si hay >9 páginas: page-01 … page-11
            (src / f"page-{n:02d}.png").write_text(str(n))
        (src / "doc.pdf").write_text("pdf")
        out = redmd.collect_pages(src, dest, "doc", ".png")
        self.assertEqual([p.name for p in out], ["doc-1.png", "doc-2.png", "doc-3.png", "doc-4.png"])
        self.assertEqual([p.read_text() for p in out], ["1", "2", "10", "11"])
        self.assertTrue((src / "doc.pdf").exists())

    def test_collect_pages_borra_sobrantes_y_respeta_otros(self):
        src, dest = self.tmp / "src", self.tmp / "doc_paginas"
        src.mkdir()
        dest.mkdir()
        for n in range(1, 6):
            (dest / f"doc-{n}.jpg").write_text("viejo")
        (dest / "notas.txt").write_text("mío")
        (dest / "otro-1.png").write_text("mío")
        (src / "page-1.jpg").write_text("nuevo")
        out = redmd.collect_pages(src, dest, "doc", ".jpeg")
        self.assertEqual(sorted(p.name for p in dest.iterdir()), ["doc-1.jpeg", "notas.txt", "otro-1.png"])
        self.assertEqual(out[0].read_text(), "nuevo")

    def test_collect_pages_stem_con_caracteres_regex(self):
        src, dest = self.tmp / "src", self.tmp / "d"
        src.mkdir()
        dest.mkdir()
        (dest / "a.b+c-9.png").write_text("viejo")
        (dest / "aXb+c-9.png").write_text("ajeno")
        (src / "page-1.png").write_text("1")
        redmd.collect_pages(src, dest, "a.b+c", ".png")
        self.assertEqual(sorted(p.name for p in dest.iterdir()), ["a.b+c-1.png", "aXb+c-9.png"])

    def test_write_svgs(self):
        folder = self.tmp / "doc_diagramas"
        folder.mkdir()
        for n in range(1, 4):
            (folder / f"diagrama-{n}.svg").write_text("viejo")
        (folder / "logo.svg").write_text("mío")
        out = redmd.write_svgs(folder, [MERMAID_SVG])
        self.assertEqual([p.name for p in out], ["diagrama-1.svg"])
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["diagrama-1.svg", "logo.svg"])
        ET.parse(out[0])

    def test_write_svgs_sin_diagramas_no_crea_carpeta(self):
        folder = self.tmp / "doc_diagramas"
        self.assertEqual(redmd.write_svgs(folder, []), [])
        self.assertFalse(folder.exists())

    def test_write_svgs_sin_diagramas_limpia_carpeta_propia(self):
        folder = self.tmp / "doc_diagramas"
        folder.mkdir()
        (folder / "diagrama-1.svg").write_text("viejo")
        redmd.write_svgs(folder, [])
        self.assertFalse(folder.exists())


class NormalizeMermaid(unittest.TestCase):
    n = staticmethod(redmd.normalize_mermaid)

    def test_caso_reportado_estado(self):
        src = "stateDiagram-v2\nP --> S : Recebe heartbeat do primário: segue-o e aplica o log"
        self.assertEqual(self.n(src).split("\n")[1],
                         "P --> S : Recebe heartbeat do primário#58; segue-o e aplica o log")

    def test_descripcion_y_nota_en_linea(self):
        out = self.n("stateDiagram\nS : a: b: c\nnote right of S : x: y").split("\n")
        self.assertEqual(out[1:], ["S : a#58; b#58; c", "note right of S : x#58; y"])

    def test_un_solo_dos_puntos_no_cambia(self):
        src = "stateDiagram-v2\n[*] --> A : inicio\nA : estado"
        self.assertEqual(self.n(src), src)

    def test_clase_relacion_si_cuerpo_no(self):
        src = "classDiagram\nclass A {\n  +nombre: String\n  +f(x: int) bool\n}\nA --> B : usa: mucho\nA : +x: int"
        out = self.n(src).split("\n")
        self.assertEqual(out[2:5], ["  +nombre: String", "  +f(x: int) bool", "}"])
        self.assertEqual(out[5:], ["A --> B : usa#58; mucho", "A : +x#58; int"])

    def test_no_toca_estilos_comentarios_ni_comillas(self):
        src = ("stateDiagram-v2\n%% nota: x: y\nclassDef rojo fill:#f88,stroke:#333\nstyle A fill:#fff,color:#000\n"
               'state "Esperando: entrada: ya" as E\nclass A rojo\naccTitle: t: u')
        self.assertEqual(self.n(src), src)

    def test_sintaxis_triple_dos_puntos(self):
        out = self.n("stateDiagram-v2\nA:::rojo --> B : x: y\nC --> D:::azul").split("\n")
        self.assertEqual(out[1:], ["A:::rojo --> B : x#58; y", "C --> D:::azul"])

    def test_nota_multilinea_intacta(self):
        src = "stateDiagram-v2\nnote left of A\n  texto: libre: aquí\nend note\nA --> B : x: y"
        out = self.n(src).split("\n")
        self.assertEqual(out[2], "  texto: libre: aquí")
        self.assertEqual(out[4], "A --> B : x#58; y")

    def test_frontmatter_y_directiva(self):
        src = "---\ntitle: T: x\n---\n%%{init: {'theme': 'dark'}}%%\nstateDiagram-v2\nA --> B : x: y"
        out = self.n(src).split("\n")
        self.assertEqual(out[:4], src.split("\n")[:4])
        self.assertEqual(out[5], "A --> B : x#58; y")

    def test_otros_diagramas_intactos(self):
        for src in ("sequenceDiagram\nA->>B: x: y", "flowchart LR\nA -->|a: b| B", "gantt\ntitle a: b",
                    "erDiagram\nA ||--o{ B : \"x: y\"", "pie title P\n\"a: b\" : 1", "", "   "):
            with self.subTest(src=src):
                self.assertEqual(self.n(src), src)

    def test_render_aplica_normalizacion(self):
        out = redmd.render("```mermaid\nstateDiagram-v2\nA --> B : x: y\n```\n")
        self.assertIn("A --&gt; B : x#58; y", out)


class Render(unittest.TestCase):
    def test_selftest(self):
        redmd.selftest()

    def test_mermaid_escapa_html(self):
        out = redmd.render("```mermaid\nflowchart LR\nA[\"<b>x</b>\"] --> B\n```\n")
        self.assertIn('class="mermaid"', out)
        self.assertIn("&lt;b&gt;", out)  # textContent lo decodifica antes de pasarlo a mermaid


if __name__ == "__main__":
    unittest.main()

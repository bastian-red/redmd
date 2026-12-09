// Gate tests: port de ../../tests/test_unit.py a las funciones JS. Sin pantalla, <1 s.
//   npm test
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { render, normalizeMermaid as n } from "../src/render.mjs";
import { exportDirs, svgDocument, writeSvgs, writePages, plural } from "../src/export.mjs";

const MERMAID_SVG = '<svg aria-roledescription="stateDiagram" role="graphics-document document" ' +
  'viewBox="0 0 320.5 184" style="max-width: 320.5px; background-color: white;" ' +
  'xmlns="http://www.w3.org/2000/svg" width="100%" id="x0">' +
  '<g><rect stroke-width="1" width="10" height="5"/><text>Primário: ok</text></g></svg>';

// Atributos de la etiqueta raíz <svg …> del documento generado
const rootAttrs = doc => {
  const tag = /<svg\b[^>]*>/.exec(doc)[0];
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
};
const text = doc => doc.replace(/<\?xml[^>]*\?>/, "").replace(/<[^>]+>/g, "");

describe("svgDocument", () => {
  test("xml válido con tamaño del viewBox", () => {
    const doc = svgDocument(MERMAID_SVG);
    assert.ok(doc.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg'));
    const a = rootAttrs(doc);
    assert.deepEqual([a.width, a.height], ["320.5", "184"]);
    assert.ok(!a.style.includes("max-width"));
    assert.ok(a.style.includes("background-color: white"));
    assert.equal(doc.match(/<svg\b/g).length, 1);
  });
  test("no toca atributos internos", () => {
    const doc = svgDocument(MERMAID_SVG);
    assert.ok(doc.includes('<rect stroke-width="1" width="10" height="5"/>'));
    assert.ok(doc.includes("<text>Primário: ok</text>"));
  });
  test("decodifica dos puntos escapados", () => {
    const svg = '<svg viewBox="0 0 1 1"><text><tspan>votos&amp;#58;</tspan><tspan> mayoría</tspan></text></svg>';
    assert.equal(text(svgDocument(svg)).trim(), "votos: mayoría");
  });
  test("preserva espacios entre tspan", () => {
    assert.equal(rootAttrs(svgDocument(MERMAID_SVG))["xml:space"], "preserve");
  });
  test("agrega xmlns si falta", () => {
    const a = rootAttrs(svgDocument('<svg viewBox="0 0 10 20"><g/></svg>'));
    assert.equal(a.xmlns, "http://www.w3.org/2000/svg");
    assert.deepEqual([a.width, a.height], ["10", "20"]);
  });
  test("sin viewBox deja tamaño", () => {
    const a = rootAttrs(svgDocument('<svg width="7" height="8"/>'));
    assert.deepEqual([a.width, a.height], ["7", "8"]);
  });
  test("rechaza no SVG", () => assert.throws(() => svgDocument("<div>nope</div>"), /no es un SVG/));
});

describe("rutas", () => {
  test("carpetas hermanas", () => {
    const [pages, svgs] = exportDirs(path.join("x", "informe.final.png"));
    assert.equal(pages, path.join("x", "informe.final_paginas"));
    assert.equal(svgs, path.join("x", "informe.final_diagramas"));
  });
  test("plural", () => {
    assert.equal(plural(1, "página", "páginas"), "1 página");
    assert.equal(plural(3, "página", "páginas"), "3 páginas");
  });
});

describe("archivos", () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), "redmd-test-")); });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const names = dir => fs.readdirSync(dir).sort();

  test("writePages numera en orden", () => {
    const dest = path.join(tmp, "doc_paginas");
    const out = writePages(dest, "doc", ".png", ["1", "2", "10", "11"].map(s => Buffer.from(s)));
    assert.deepEqual(out.map(p => path.basename(p)), ["doc-1.png", "doc-2.png", "doc-3.png", "doc-4.png"]);
    assert.deepEqual(out.map(p => fs.readFileSync(p, "utf8")), ["1", "2", "10", "11"]);
  });
  test("writePages borra sobrantes y respeta otros", () => {
    const dest = path.join(tmp, "doc_paginas");
    fs.mkdirSync(dest);
    for (let i = 1; i <= 5; i++) fs.writeFileSync(path.join(dest, `doc-${i}.jpg`), "viejo");
    fs.writeFileSync(path.join(dest, "notas.txt"), "mío");
    fs.writeFileSync(path.join(dest, "otro-1.png"), "mío");
    const out = writePages(dest, "doc", ".jpeg", [Buffer.from("nuevo")]);
    assert.deepEqual(names(dest), ["doc-1.jpeg", "notas.txt", "otro-1.png"]);
    assert.equal(fs.readFileSync(out[0], "utf8"), "nuevo");
  });
  test("writePages con stem con caracteres regex", () => {
    const dest = path.join(tmp, "d");
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, "a.b+c-9.png"), "viejo");
    fs.writeFileSync(path.join(dest, "aXb+c-9.png"), "ajeno");
    writePages(dest, "a.b+c", ".png", [Buffer.from("1")]);
    assert.deepEqual(names(dest), ["a.b+c-1.png", "aXb+c-9.png"]);
  });
  test("writeSvgs", () => {
    const folder = path.join(tmp, "doc_diagramas");
    fs.mkdirSync(folder);
    for (let i = 1; i <= 3; i++) fs.writeFileSync(path.join(folder, `diagrama-${i}.svg`), "viejo");
    fs.writeFileSync(path.join(folder, "logo.svg"), "mío");
    const out = writeSvgs(folder, [MERMAID_SVG]);
    assert.deepEqual(out.map(p => path.basename(p)), ["diagrama-1.svg"]);
    assert.deepEqual(names(folder), ["diagrama-1.svg", "logo.svg"]);
    assert.ok(fs.readFileSync(out[0], "utf8").startsWith("<?xml"));
  });
  test("writeSvgs sin diagramas no crea carpeta", () => {
    const folder = path.join(tmp, "doc_diagramas");
    assert.deepEqual(writeSvgs(folder, []), []);
    assert.ok(!fs.existsSync(folder));
  });
  test("writeSvgs sin diagramas limpia carpeta propia", () => {
    const folder = path.join(tmp, "doc_diagramas");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "diagrama-1.svg"), "viejo");
    writeSvgs(folder, []);
    assert.ok(!fs.existsSync(folder));
  });
});

describe("normalizeMermaid", () => {
  test("caso reportado estado", () => {
    const src = "stateDiagram-v2\nP --> S : Recebe heartbeat do primário: segue-o e aplica o log";
    assert.equal(n(src).split("\n")[1], "P --> S : Recebe heartbeat do primário#58; segue-o e aplica o log");
  });
  test("descripción y nota en línea", () => {
    const out = n("stateDiagram\nS : a: b: c\nnote right of S : x: y").split("\n");
    assert.deepEqual(out.slice(1), ["S : a#58; b#58; c", "note right of S : x#58; y"]);
  });
  test("un solo dos puntos no cambia", () => {
    const src = "stateDiagram-v2\n[*] --> A : inicio\nA : estado";
    assert.equal(n(src), src);
  });
  test("clase: relación sí, cuerpo no", () => {
    const src = "classDiagram\nclass A {\n  +nombre: String\n  +f(x: int) bool\n}\nA --> B : usa: mucho\nA : +x: int";
    const out = n(src).split("\n");
    assert.deepEqual(out.slice(2, 5), ["  +nombre: String", "  +f(x: int) bool", "}"]);
    assert.deepEqual(out.slice(5), ["A --> B : usa#58; mucho", "A : +x#58; int"]);
  });
  test("no toca estilos, comentarios ni comillas", () => {
    const src = "stateDiagram-v2\n%% nota: x: y\nclassDef rojo fill:#f88,stroke:#333\nstyle A fill:#fff,color:#000\n" +
      'state "Esperando: entrada: ya" as E\nclass A rojo\naccTitle: t: u';
    assert.equal(n(src), src);
  });
  test("sintaxis triple dos puntos", () => {
    const out = n("stateDiagram-v2\nA:::rojo --> B : x: y\nC --> D:::azul").split("\n");
    assert.deepEqual(out.slice(1), ["A:::rojo --> B : x#58; y", "C --> D:::azul"]);
  });
  test("nota multilínea intacta", () => {
    const out = n("stateDiagram-v2\nnote left of A\n  texto: libre: aquí\nend note\nA --> B : x: y").split("\n");
    assert.equal(out[2], "  texto: libre: aquí");
    assert.equal(out[4], "A --> B : x#58; y");
  });
  test("frontmatter y directiva", () => {
    const src = "---\ntitle: T: x\n---\n%%{init: {'theme': 'dark'}}%%\nstateDiagram-v2\nA --> B : x: y";
    const out = n(src).split("\n");
    assert.deepEqual(out.slice(0, 4), src.split("\n").slice(0, 4));
    assert.equal(out[5], "A --> B : x#58; y");
  });
  test("otros diagramas intactos", () => {
    for (const src of ["sequenceDiagram\nA->>B: x: y", "flowchart LR\nA -->|a: b| B", "gantt\ntitle a: b",
      'erDiagram\nA ||--o{ B : "x: y"', 'pie title P\n"a: b" : 1', "", "   "]) assert.equal(n(src), src);
  });
  test("render aplica normalización", () => {
    assert.ok(render("```mermaid\nstateDiagram-v2\nA --> B : x: y\n```\n").includes("A --&gt; B : x#58; y"));
  });
});

describe("render", () => {
  test("selftest (mismo que redmd.py --selftest)", () => {
    const out = render("# T\n\n- [x] a\n\n|a|b|\n|-|-|\n|1|2|\n\n$x^2$\n\n```mermaid\ngraph LR\nA-->B\n```\n\n" +
      "```python\nx = 1\n```\n\nhttps://example.com\n");
    for (const needle of ['data-line="0"', "task-list-item", "<table", 'class="math inline"',
      'class="mermaid"', 'class="code-lang">python', 'href="https://example.com"']) assert.ok(out.includes(needle), needle);
    assert.ok(!render("<script>alert(1)</script>").includes("<script>"));
  });
  test("mermaid escapa html", () => {
    const out = render('```mermaid\nflowchart LR\nA["<b>x</b>"] --> B\n```\n');
    assert.ok(out.includes('class="mermaid"'));
    assert.ok(out.includes("&lt;b&gt;"));
  });
  test("código resaltado y lenguaje desconocido escapado", () => {
    assert.ok(render("```python\ndef f(): pass\n```\n").includes('<span class="hljs-keyword">def</span>'));
    assert.ok(render("```nolang\n<x>\n```\n").includes("&lt;x&gt;"));
  });
  test("bloque $$ en display", () => {
    assert.ok(render("$$\nx^2\n$$\n").includes('class="math block"'));
  });
});

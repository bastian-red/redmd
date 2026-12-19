// Copia a assets/ lo que comparte con la app Linux (estilo, Mermaid, icono) y las librerías de la vista previa.
// Una sola fuente de verdad: style.css, mermaid.min.js e io.github.redmd.svg viven en la carpeta padre.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import pngToIco from "png-to-ico";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const linux = path.resolve(root, "..");
const nm = p => path.join(root, "node_modules", p);
const out = path.join(root, "assets");
fs.mkdirSync(out, { recursive: true });

const copy = (from, to = path.basename(from)) => fs.cpSync(from, path.join(out, to), { recursive: true });
copy(path.join(linux, "style.css"));
const mermaid = path.join(linux, "mermaid.min.js");
if (!fs.existsSync(mermaid)) {
  throw new Error("Falta mermaid.min.js: ejecuta ../scripts/fetch-mermaid.sh (descarga y verifica el checksum).");
}
copy(mermaid);
copy(nm("katex/dist/katex.min.css"));
copy(nm("katex/dist/katex.min.js"));
copy(nm("katex/dist/fonts"), "fonts");
copy(nm("pdfjs-dist/build/pdf.min.mjs"));
copy(nm("pdfjs-dist/build/pdf.worker.min.mjs"));

// Colores de código: temas de highlight.js anidados bajo el tema de la página (CSS nesting de Chromium)
const theme = f => fs.readFileSync(nm(`highlight.js/styles/${f}`), "utf8");
fs.writeFileSync(path.join(out, "hljs.css"),
  `html:not(.dark) .hl {\n${theme("github.css")}\n}\nhtml.dark .hl {\n${theme("github-dark.css")}\n}\n`);

// Icono: el mismo SVG de Linux rasterizado a cada tamaño que usa Windows
const svg = fs.readFileSync(path.join(linux, "io.github.redmd.svg"));
const png = size => Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng());
const sizes = [16, 24, 32, 48, 64, 128, 256];
fs.writeFileSync(path.join(out, "icon.ico"), await pngToIco(sizes.map(png)));
fs.writeFileSync(path.join(out, "icon.png"), png(256));

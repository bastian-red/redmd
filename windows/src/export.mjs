// Port de las funciones puras de exportación de ../redmd.py (export_dirs, svg_document, write_svgs, plural).
// write_pages reemplaza a collect_pages: en Windows no hay pdftoppm, pdf.js entrega las páginas ya en memoria.
import fs from "node:fs";
import path from "node:path";

/** Carpetas hermanas del archivo exportado: [páginas, diagramas]. */
export function exportDirs(file) {
  const { dir, name } = path.parse(file);
  return [path.join(dir, `${name}_paginas`), path.join(dir, `${name}_diagramas`)];
}

/** Convierte el <svg> de mermaid en un archivo .svg autónomo con tamaño fijo. */
export function svgDocument(svg) {
  const m = /^\s*<svg\b[^>]*>/.exec(svg);
  if (!m) throw new Error("no es un SVG");
  let tag = m[0];
  const vb = /\sviewBox="([^"]+)"/.exec(tag);
  const parts = vb ? vb[1].replace(/,/g, " ").trim().split(/\s+/) : [];
  if (parts.length === 4) {
    // mermaid usa width="100%" + max-width, que fuera del navegador se ve diminuto o gigante
    const w = +parts[2], h = +parts[3];
    tag = tag.replace(/\s(?:width|height)="[^"]*"/g, "").replace(/max-width:\s*[^;"]*;?\s*/g, "");
    tag = tag.replace("<svg", `<svg width="${w}" height="${h}"`);
  }
  if (!tag.includes("xmlns=")) tag = tag.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  // mermaid pone cada palabra en un <tspan> con el espacio delante; sin esto librsvg/Inkscape lo comen
  if (!tag.includes("xml:space=")) tag = tag.replace("<svg", '<svg xml:space="preserve"');
  // con etiquetas <text> mermaid no decodifica el '#58;' de normalizeMermaid y queda escapado como texto
  const body = svg.slice(m[0].length).replaceAll("&amp;#58;", ":");
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + tag + body + "\n";
}

const ls = dir => (fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? fs.readdirSync(dir) : null);

/** Escribe diagrama-N.svg en folder, borrando solo los diagrama-N.svg de una exportación anterior. */
export function writeSvgs(folder, svgs) {
  for (const f of ls(folder) ?? []) if (/^diagrama-\d+\.svg$/.test(f)) fs.unlinkSync(path.join(folder, f));
  if (!svgs.length) {
    if (ls(folder)?.length === 0) fs.rmdirSync(folder);
    return [];
  }
  fs.mkdirSync(folder, { recursive: true });
  return svgs.map((svg, i) => {
    const p = path.join(folder, `diagrama-${i + 1}.svg`);
    fs.writeFileSync(p, svgDocument(svg), "utf8");
    return p;
  });
}

const reEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Escribe dest/<stem>-N<ext> en orden, borrando antes las páginas sobrantes de una exportación anterior. */
export function writePages(dest, stem, ext, pages) {
  fs.mkdirSync(dest, { recursive: true });
  const old = new RegExp(`^${reEscape(stem)}-\\d+\\.(?:png|jpe?g)$`);
  for (const f of fs.readdirSync(dest)) if (old.test(f)) fs.unlinkSync(path.join(dest, f));
  return pages.map((data, i) => {
    const p = path.join(dest, `${stem}-${i + 1}${ext}`);
    fs.writeFileSync(p, data);
    return p;
  });
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

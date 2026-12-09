// Port de render() y normalize_mermaid() de ../redmd.py. Mismo motor (markdown-it) y mismas reglas.
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import taskLists from "markdown-it-task-lists";
import { dollarmathPlugin } from "markdown-it-dollarmath";
import hljs from "highlight.js/lib/common";

const COLON_LABEL_DIAGRAMS = new Set(["classDiagram", "classDiagram-v2", "stateDiagram", "stateDiagram-v2"]);
const COLON_SKIP = /^\s*(?:%%|classDef\s|style\s|class\s|cssClass\s|click\s|link\s|callback\s|acc(?:Title|Descr)\b|direction\s)/;
const LONE_COLON = /(?<!:):(?!:)/;

/** En diagramas de clases y estados, ':' separa nodo y etiqueta, y Mermaid (aún en 11.17) falla con
 *  un segundo ':' dentro de la etiqueta ("A --> B : x: y"). Se escapan los ':' extra como '#58;',
 *  la entidad de Mermaid, que se ve igual. Los demás tipos de diagrama no se tocan. */
export function normalizeMermaid(src) {
  const lines = src.split("\n");
  let i = 0;
  if (lines.length && lines[0].trim() === "---") { // frontmatter YAML de configuración
    i = lines.length;
    for (let k = 1; k < lines.length; k++) if (lines[k].trim() === "---") { i = k + 1; break; }
  }
  const first = lines.slice(i).find(ln => ln.trim() && !ln.trimStart().startsWith("%%"));
  const head = first ? first.trim().split(/\s+/)[0] : "";
  if (!COLON_LABEL_DIAGRAMS.has(head)) return src;
  let depth = 0, inNote = false; // depth: cuerpo de "class X {", donde ':' es parte del miembro
  for (let k = i; k < lines.length; k++) {
    const ln = lines[k], s = ln.trim();
    if (inNote) { inNote = s !== "end note"; continue; }
    if (head.startsWith("class")) {
      depth += s.split("{").length - s.split("}").length;
      if (depth > 0 || s.includes("{") || s.includes("}")) continue;
    } else if (/^note\s+(?:left|right)\s+of\s+[^:]+$/.test(s)) { // nota multilínea: texto libre
      inNote = true;
      continue;
    }
    const m = LONE_COLON.exec(ln); // ':::' es la sintaxis de clase CSS, no un separador
    if (!m || COLON_SKIP.test(ln) || (ln.slice(0, m.index).split('"').length - 1) % 2) continue;
    const end = m.index + 1;
    lines[k] = ln.slice(0, end) + ln.slice(end).replace(new RegExp(LONE_COLON.source, "g"), "#58;");
  }
  return lines.join("\n");
}

const md = new MarkdownIt("commonmark", { html: false, linkify: true }) // ponytail: sin HTML crudo
  .enable(["table", "strikethrough", "linkify"])
  .use(taskLists)
  .use(footnote)
  .use(dollarmathPlugin, { double_inline: true, renderer: c => md.utils.escapeHtml(c) });

const esc = s => md.utils.escapeHtml(s);

md.renderer.rules.fence = (tokens, idx) => {
  const t = tokens[idx];
  const lang = t.info.trim().split(/\s+/)[0] || "";
  const line = t.map ? t.map[0] : 0;
  if (lang === "mermaid") return `<div class="mermaid" data-line="${line}">${esc(normalizeMermaid(t.content))}</div>\n`;
  const code = lang && hljs.getLanguage(lang)
    ? hljs.highlight(t.content, { language: lang, ignoreIllegals: true }).value
    : esc(t.content);
  return `<div class="code" data-line="${line}"><div class="code-lang">${esc(lang || "text")}</div>` +
    `<pre class="hl"><code>${code}</code></pre></div>\n`;
};

// data-line en cada bloque para el scroll sincronizado
md.core.ruler.push("source_lines", state => {
  for (const t of state.tokens) if (t.map && t.nesting === 1) t.attrSet("data-line", String(t.map[0]));
});

export const render = text => md.render(text);

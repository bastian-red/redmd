// Se ejecuta dentro del proceso principal de la app real (REDMD_E2E=este archivo). Recorre los mismos pasos que
// ../../tests/test_webkit.py y escribe los resultados en REDMD_E2E_OUT para que e2e.test.mjs los compruebe.
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

const SINGLE = '<div class="mermaid">graph LR\nA-->B</div>';
const BROKEN = '<div class="mermaid">stateDiagram-v2\nnó-a --> B</div>';
const STATUS = call => `(async () => { await ${call};
  return [...document.querySelectorAll('.mermaid')].map(e => e.querySelector('.mermaid-error')
    ? 'ERR ' + e.textContent : e.querySelector('svg') ? 'ok' : 'vacío'); })()`;
const RACE = `(async () => {
  await Promise.all([setContent(${JSON.stringify(BROKEN.repeat(3))}), setContent(${JSON.stringify(SINGLE)})]);
  return {svgs: document.querySelectorAll('.mermaid svg').length,
          errors: document.querySelectorAll('.mermaid-error').length,
          blocks: document.querySelectorAll('.mermaid').length,
          stray: [...document.body.children].filter(e => !e.classList.contains('mermaid')).length};
})()`;

export default async function drive(win) {
  const out = process.env.REDMD_E2E_OUT;
  const dir = path.dirname(out);
  const r = {};
  const ui = code => win.webContents.executeJavaScript(code, true);
  const preview = code => ui(`redmd.current.preview.eval(${JSON.stringify(code)})`);
  const listPages = () => {
    const p = path.join(dir, "doc_paginas");
    return fs.existsSync(p) ? fs.readdirSync(p).sort() : [];
  };
  const exportTo = async (key, name) => {
    try { r[key] = await ui(`redmd.exportCurrent(${JSON.stringify(path.join(dir, name))})`); }
    catch (e) { r[key + "_error"] = String(e.message); }
    r[key + "_files"] = listPages();
  };
  const timer = setTimeout(() => { r.timeout = true; finish(); }, 120000);
  function finish() {
    clearTimeout(timer);
    fs.writeFileSync(out, JSON.stringify(r, null, 1));
    app.exit(0);
  }

  try {
    if (win.webContents.isLoading()) await new Promise(res => win.webContents.once("did-finish-load", res));
    while (!(await ui("!!(window.redmd?.current?.ready)"))) await new Promise(res => setTimeout(res, 100));
    await preview("new Promise(r => setTimeout(r, 300))"); // deja terminar el primer refresh()
    r.title = await ui("document.title");
    r.light = await preview(STATUS("setTheme('light')"));
    r.dark = await preview(STATUS("setTheme('dark')"));
    r.labels = await preview("[...document.querySelectorAll('.mermaid svg')].map(e => e.textContent).join(' ')");
    r.svgs = await preview("exportSvgs()");
    r.theme_after_svgs = await preview("mermaid.mermaidAPI.getConfig().theme");
    await exportTo("pdf", "doc.pdf");
    await exportTo("png", "doc.png");
    await exportTo("jpg", "doc.jpg");
    r.race = await preview(RACE);
    r.dark_after_exports = await preview("document.documentElement.classList.contains('dark')");
    // edición: el título marca cambios sin guardar y la vista previa se actualiza tras el debounce
    await ui(`redmd.current.view.dispatch({changes: {from: 0, insert: "# Editado\\n\\n"}})`);
    r.dirty_title = await ui("document.title");
    await new Promise(res => setTimeout(res, 1500));
    r.h1_after_edit = await preview("document.querySelector('h1')?.textContent");
  } catch (e) {
    r.error = String(e.stack || e);
  }
  finish();
}

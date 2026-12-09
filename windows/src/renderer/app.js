// Interfaz: pestañas, editor y vista previa. Equivale a las clases Doc y Window de ../../redmd.py.
import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import { render } from "../render.mjs";

const api = window.api;
const $ = sel => document.querySelector(sel);
const dark = matchMedia("(prefers-color-scheme: dark)");
const theme = () => (dark.matches ? "dark" : "light");
// Fondo del editor igual al de la vista previa (los colores de sintaxis de oneDark se mantienen)
const surface = EditorView.theme({ "&": { backgroundColor: "var(--bg)" },
  ".cm-gutters": { backgroundColor: "var(--tab)", borderRight: "1px solid var(--border)" } });
const editorTheme = () => (dark.matches ? [oneDark, surface] : surface);
const basename = p => p.split(/[\\/]/).pop();

const docs = [];
let current = null;
let showEditor = true, syncScroll = true;

// ---------------------------------------------------------------- documento (una pestaña)

class Doc {
  constructor(file) {
    this.path = file?.path ?? null;
    this.eol = file?.text.includes("\r\n") ? "\r\n" : "\n"; // CodeMirror usa \n; al guardar se respeta el original
    this.bom = file?.bom ?? false;
    this.ready = false;
    this.pending = 0;
    this.themeConf = new Compartment();

    this.tab = document.createElement("div");
    this.tab.className = "tab";
    this.tab.innerHTML = '<span class="name"></span><button title="Cerrar (Ctrl+W)">×</button>';
    this.tab.onmousedown = e => { if (e.button === 1) e.preventDefault(); };
    this.tab.onmouseup = e => { if (e.button === 1) closeTab(this); }; // clic central cierra
    this.tab.onclick = e => (e.target.tagName === "BUTTON" ? closeTab(this) : select(this));
    $("#tabs").insertBefore(this.tab, $("#add"));

    this.pane = document.createElement("div");
    this.pane.className = "pane" + (showEditor ? "" : " preview-only");
    this.pane.innerHTML = '<div class="editor"></div><div class="split"></div><iframe src="../preview.html"></iframe>';
    $("#panes").append(this.pane);
    this.frame = this.pane.querySelector("iframe");

    this.view = new EditorView({
      parent: this.pane.querySelector(".editor"),
      state: EditorState.create({
        doc: file?.text ?? "",
        extensions: [basicSetup, markdown(), EditorView.lineWrapping, this.themeConf.of(editorTheme()),
          EditorView.updateListener.of(u => { if (u.docChanged) { this.changed(); } })],
      }),
    });
    this.saved = this.view.state.doc;
    this.view.scrollDOM.addEventListener("scroll", () => this.sync());
    this.splitter(this.pane.querySelector(".split"));

    this.frame.addEventListener("load", async () => {
      this.ready = true;
      this.preview.setBase(file?.baseUrl ?? await api.baseUrl(null));
      await this.preview.setTheme(theme());
      this.refresh();
    });
    this.updateTitle();
  }

  get preview() { return this.frame.contentWindow; }
  get dirty() { return !this.view.state.doc.eq(this.saved); }
  get blank() { return !this.path && !this.dirty && this.view.state.doc.length === 0; }
  text() { return this.view.state.doc.toString(); }
  title() { return (this.dirty ? "• " : "") + (this.path ? basename(this.path) : "Sin título"); }

  updateTitle() {
    this.tab.querySelector(".name").textContent = this.title();
    this.tab.title = this.path ?? "";
    if (this === current) document.title = `${this.title()} - Red.MD`;
  }


  changed() {
    this.updateTitle();
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.refresh(), 250);
  }

  async refresh() {
    if (!this.ready) return; // la carga del iframe llama a refresh()
    await this.preview.setContent(render(this.text()));
    this.sync();
  }

  sync() {
    if (!syncScroll || !this.ready) return;
    const v = this.view;
    const y = v.scrollDOM.getBoundingClientRect().top - v.documentTop;
    const block = v.lineBlockAtHeight(Math.max(0, y));
    const line = v.state.doc.lineAt(block.from).number - 1;
    this.preview.scrollToLine(line + Math.min(1, Math.max(0, (y - block.top) / Math.max(block.height, 1))));
  }

  setTheme() {
    this.view.dispatch({ effects: this.themeConf.reconfigure(editorTheme()) });
    if (this.ready) this.preview.setTheme(theme());
  }

  async save(file) {
    let target = file ?? this.path;
    if (!target) {
      target = await api.saveDialog("md", this.path ? basename(this.path) : "documento.md", this.path);
      if (!target) return false;
    }
    const doc = this.view.state.doc;
    const body = (this.bom ? "﻿" : "") + doc.toString().replace(/\n/g, this.eol);
    try {
      const base = await api.writeFile(target, body);
      if (target !== this.path) { this.path = target; this.preview.setBase(base); this.refresh(); }
    } catch (e) {
      toast(`Error al guardar: ${e.message}`);
      return false;
    }
    this.saved = doc;
    this.updateTitle();
    return true;
  }

  splitter(bar) {
    bar.addEventListener("pointerdown", e => {
      bar.setPointerCapture(e.pointerId);
      document.body.classList.add("dragging");
      const box = this.pane.getBoundingClientRect();
      const move = ev => this.pane.style.setProperty("--split",
        `${Math.min(85, Math.max(15, ((ev.clientX - box.left) / box.width) * 100))}%`);
      const up = () => { bar.removeEventListener("pointermove", move); document.body.classList.remove("dragging"); };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up, { once: true });
    });
  }

  destroy() {
    this.view.destroy();
    this.tab.remove();
    this.pane.remove();
  }
}

// ---------------------------------------------------------------- ventana

function select(doc) {
  current = doc;
  for (const d of docs) {
    d.tab.classList.toggle("active", d === doc);
    d.pane.classList.toggle("active", d === doc);
  }
  doc.tab.scrollIntoView({ block: "nearest" });
  doc.updateTitle();
  doc.view.focus();
}

function newTab(file) {
  if (file && current?.blank) { // reutiliza una pestaña vacía
    const d = current;
    d.destroy();
    docs.splice(docs.indexOf(d), 1);
  }
  const d = new Doc(file);
  docs.push(d);
  select(d);
  return d;
}

async function openPath(p) {
  const same = docs.find(d => d.path && d.path.toLowerCase() === p.toLowerCase());
  if (same) return select(same);
  try {
    newTab(await api.readFile(p));
  } catch (e) {
    toast(`No se pudo abrir: ${e.message}`);
  }
}

async function closeTab(doc) {
  if (doc.dirty) {
    const r = await api.confirmDiscard(`¿Guardar cambios en «${doc.title().replace(/^• /, "")}»?`, "Si no los guardas, se perderán.");
    if (r === "cancel") return false;
    if (r === "save") { select(doc); if (!(await doc.save())) return false; }
  }
  const i = docs.indexOf(doc);
  docs.splice(i, 1);
  doc.destroy();
  if (!docs.length) newTab();
  else if (doc === current) select(docs[Math.min(i, docs.length - 1)]);
  return true;
}

async function onCloseRequest() {
  const dirty = docs.filter(d => d.dirty);
  if (dirty.length) {
    const names = dirty.map(d => d.title().replace(/^• /, "")).join(", ");
    const r = await api.confirmDiscard("¿Guardar cambios antes de salir?", `Documentos sin guardar: ${names}`);
    if (r === "cancel") return;
    if (r === "save") for (const d of dirty) { select(d); if (!(await d.save())) return; }
  }
  api.quit();
}

async function exportCurrent(kind) {
  const d = current;
  if (!d.ready) return toast("La vista previa aún está cargando; intenta de nuevo");
  const stem = d.path ? basename(d.path).replace(/\.[^.]*$/, "") : "documento";
  let file = await api.saveDialog(kind, stem + (kind === "pdf" ? ".pdf" : ".png"), d.path);
  if (!file) return;
  if (kind === "img" && !/\.(png|jpe?g)$/i.test(file)) file = file.replace(/(\.[^.\\/]*)?$/, ".png");
  toast("Exportando…", 60000);
  try {
    toast(await api.exportDoc(file, render(d.text()), d.path));
  } catch (e) {
    toast(`Error: ${String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")}`);
  }
}

let toastTimer = 0;
function toast(msg, ms = 3500) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

const actions = {
  new: () => newTab(),
  open: async () => { for (const p of await api.openDialog()) await openPath(p); },
  save: () => current.save(),
  "save-as": async () => {
    const p = await api.saveDialog("md", current.path ? basename(current.path) : "documento.md", current.path);
    if (p) await current.save(p);
  },
  "export-pdf": () => exportCurrent("pdf"),
  "export-img": () => exportCurrent("img"),
  "close-tab": () => closeTab(current),
  "show-editor": on => { showEditor = on; for (const d of docs) d.pane.classList.toggle("preview-only", !on); },
  "sync-scroll": on => { syncScroll = on; if (on) current?.sync(); },
};

api.onMenu((action, checked) => actions[action]?.(checked));
api.onOpenPath(openPath);
api.onCloseRequest(onCloseRequest);
$("#add").onclick = () => newTab();
dark.addEventListener("change", () => docs.forEach(d => d.setTheme()));
window.addEventListener("message", e => { if (e.data?.open) api.openExternal(e.data.open); });

// Para las pruebas de integración (test/e2e.test.mjs): estado sin tocar el DOM interno
window.redmd = { docs, actions, openPath, get current() { return current; }, exportCurrent: (file) =>
  api.exportDoc(file, render(current.text()), current.path) };

(async () => {
  const files = await api.initialFiles();
  if (!files.length) newTab();
  for (const f of files) newTab(f);
})();

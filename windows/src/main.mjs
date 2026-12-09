// Proceso principal: ventana, menú, diálogos nativos, archivos y exportación.
// La interfaz (pestañas, editor, vista previa) vive en renderer/; aquí solo lo que necesita Node o el sistema.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { exportDirs, writeSvgs, writePages, plural } from "./export.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PREVIEW = path.join(here, "preview.html");
const MD_FILTER = { name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd", "txt"] };
const PAGE_DPI = 150; // A4 → 1240×1754, igual que pdftoppm -r 150 en Linux
const MARGIN_IN = 18 / 25.4; // 18 mm, como la versión Linux

let win = null;
let quitting = false; // true cuando el renderer ya resolvió los cambios sin guardar

// Archivos pasados por línea de comandos (doble clic en un .md, "Abrir con", arrastrar al .exe)
const filesFrom = (argv, cwd = process.cwd()) =>
  argv.slice(app.isPackaged ? 1 : 2)
    .filter(a => !a.startsWith("-"))
    .map(a => path.resolve(cwd, a))
    .filter(p => { try { return fs.statSync(p).isFile(); } catch { return false; } });

const baseUrl = docPath => pathToFileURL(docPath ? path.dirname(docPath) : os.homedir()).href + "/";

function menu() {
  const send = action => (item) => win?.webContents.send("menu", action, item.checked);
  return Menu.buildFromTemplate([
    { label: "&Archivo", submenu: [
      { label: "Nuevo", accelerator: "CmdOrCtrl+N", click: send("new") },
      { label: "Nueva pestaña", accelerator: "CmdOrCtrl+T", click: send("new") },
      { label: "Abrir…", accelerator: "CmdOrCtrl+O", click: send("open") },
      { type: "separator" },
      { label: "Guardar", accelerator: "CmdOrCtrl+S", click: send("save") },
      { label: "Guardar como…", accelerator: "CmdOrCtrl+Shift+S", click: send("save-as") },
      { type: "separator" },
      { label: "Exportar a PDF…", accelerator: "CmdOrCtrl+P", click: send("export-pdf") },
      { label: "Exportar a imagen (PNG/JPG)…", accelerator: "CmdOrCtrl+Shift+E", click: send("export-img") },
      { type: "separator" },
      { label: "Cerrar pestaña", accelerator: "CmdOrCtrl+W", click: send("close-tab") },
      { label: "Salir", accelerator: "Alt+F4", click: () => win?.close() },
    ] },
    { label: "&Ver", submenu: [
      { label: "Mostrar editor", type: "checkbox", checked: true, accelerator: "F9", click: send("show-editor") },
      { label: "Scroll sincronizado", type: "checkbox", checked: true, click: send("sync-scroll") },
      { type: "separator" },
      { role: "zoomIn", label: "Acercar" },
      { role: "zoomOut", label: "Alejar" },
      { role: "resetZoom", label: "Tamaño real" },
      { type: "separator" },
      { role: "toggleDevTools", label: "Herramientas de desarrollo" },
    ] },
  ]);
}

function createWindow(files) {
  win = new BrowserWindow({
    width: 1300, height: 850, title: "Red.MD",
    icon: path.join(here, "..", "assets", "icon.png"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#262624" : "#faf9f5",
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  // Nada navega fuera de la app: los enlaces externos pasan por openExternal
  win.webContents.on("will-navigate", e => e.preventDefault());
  win.webContents.on("will-frame-navigate", e => { if (!e.isMainFrame && e.url !== pathToFileURL(PREVIEW).href) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("close", e => {
    if (quitting) return;
    e.preventDefault();
    win.webContents.send("close-request");
  });
  win.on("closed", () => { win = null; });
  ipcMain.removeHandler("initial-files");
  ipcMain.handle("initial-files", () => files.map(read));
  win.loadFile(path.join(here, "renderer", "index.html"));
}

const read = p => {
  let text = fs.readFileSync(p, "utf8");
  const bom = text.startsWith("﻿");
  if (bom) text = text.slice(1);
  return { path: p, text, bom, baseUrl: baseUrl(p) };
};

// --- exportación (siempre en tema claro, en una ventana oculta con la misma vista previa)
// PDF: archivo.pdf. Imagen: el mismo PDF A4 rasterizado, una imagen por página en archivo_paginas/.
// Ambos: cada diagrama Mermaid como SVG en archivo_diagramas/.
async function exportDoc(file, html, docPath) {
  const ext = path.extname(file).toLowerCase();
  const [pagesDir, svgDir] = exportDirs(file);
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true } });
  try {
    await w.loadFile(PREVIEW);
    const js = code => w.webContents.executeJavaScript(code, true);
    await js(`setBase(${JSON.stringify(baseUrl(docPath))}); setTheme('light').then(() => setContent(${JSON.stringify(html)}))`);
    await js(`Promise.all([document.fonts.ready, ...[...document.images].map(i => i.complete || new Promise(r => i.onload = i.onerror = r))])`);
    const pdf = await w.webContents.printToPDF({
      pageSize: "A4", printBackground: true,
      margins: { top: MARGIN_IN, bottom: MARGIN_IN, left: MARGIN_IN, right: MARGIN_IN },
    });
    let msg;
    if (ext === ".pdf") {
      fs.writeFileSync(file, pdf);
      msg = `Exportado: ${path.basename(file)}`;
    } else {
      const mime = ext === ".png" ? "image/png" : "image/jpeg";
      const pages = await js(`rasterize(${JSON.stringify(pdf.toString("base64"))}, ${PAGE_DPI}, '${mime}')`);
      if (!pages.length) throw new Error("no se generaron páginas");
      writePages(pagesDir, path.parse(file).name, ext, pages.map(b => Buffer.from(b, "base64")));
      msg = `Exportadas ${plural(pages.length, "página", "páginas")} en ${path.basename(pagesDir)}/`;
    }
    const n = writeSvgs(svgDir, await js("exportSvgs()")).length;
    if (n) msg += ` y ${plural(n, "diagrama SVG", "diagramas SVG")} en ${path.basename(svgDir)}/`;
    console.error(`export ${path.basename(file)}: ${msg}`);
    return msg;
  } finally {
    w.destroy();
  }
}

// --- IPC
ipcMain.handle("read-file", (_, p) => read(p));
ipcMain.handle("write-file", (_, p, text) => { fs.writeFileSync(p, text, "utf8"); return baseUrl(p); });
ipcMain.handle("open-dialog", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Abrir Markdown", filters: [MD_FILTER], properties: ["openFile", "multiSelections"] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle("save-dialog", async (_, kind, defaultName, docPath) => {
  const filters = { md: [MD_FILTER], pdf: [{ name: "PDF", extensions: ["pdf"] }],
    img: [{ name: "Imagen (PNG, JPG, JPEG)", extensions: ["png", "jpg", "jpeg"] }] }[kind];
  const dir = docPath ? path.dirname(docPath) : app.getPath("documents");
  const r = await dialog.showSaveDialog(win, { title: kind === "md" ? "Guardar como" : "Exportar",
    defaultPath: path.join(dir, defaultName), filters });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle("confirm-discard", async (_, message, detail) => {
  const { response } = await dialog.showMessageBox(win, { type: "warning", message, detail, noLink: true,
    buttons: ["Guardar", "Descartar", "Cancelar"], defaultId: 0, cancelId: 2 });
  return ["save", "discard", "cancel"][response];
});
ipcMain.handle("export", (_, file, html, docPath) => exportDoc(file, html, docPath));
ipcMain.handle("base-url", (_, docPath) => baseUrl(docPath));
ipcMain.handle("open-external", (_, url) => {
  if (/^(https?|mailto):/i.test(url)) return shell.openExternal(url);
});
ipcMain.on("quit", () => { quitting = true; win?.close(); });

// --- arranque
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Un segundo doble clic en un .md abre una pestaña en la ventana existente
  app.on("second-instance", (_, argv, cwd) => {
    if (!win) return;
    for (const p of filesFrom(argv, cwd)) win.webContents.send("open-path", p);
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(menu());
    createWindow(filesFrom(process.argv));
    // Pruebas de integración: test/e2e.test.mjs pasa aquí su script, que maneja la ventana real
    if (process.env.REDMD_E2E) import(pathToFileURL(process.env.REDMD_E2E).href).then(m => m.default(win));
  });
  app.on("window-all-closed", () => app.quit());
}

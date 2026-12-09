// Integración: la app Electron real abre ../../tests/fixtures/diagramas.md, renderiza y exporta.
// Necesita sesión gráfica (o xvfb-run), ~20 s.   npm run test:e2e
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { svgDocument } from "../src/export.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const FIXTURE = path.resolve(root, "..", "tests", "fixtures", "diagramas.md");
const N = fs.readFileSync(FIXTURE, "utf8").split("```mermaid").length - 1;
const headless = !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;

let tmp, r;
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "redmd-e2e-"));
  const out = path.join(tmp, "result.json");
  const electron = path.join(root, "node_modules", ".bin", "electron");
  const argv = [electron, root, FIXTURE];
  const res = spawnSync(headless ? "xvfb-run" : argv[0], headless ? ["-a", ...argv] : argv.slice(1), {
    env: { ...process.env, REDMD_E2E: path.join(here, "e2e-driver.mjs"), REDMD_E2E_OUT: out },
    timeout: 180000, encoding: "utf8",
  });
  assert.ok(fs.existsSync(out), `la app no escribió resultados:\n${res.stderr}`);
  r = JSON.parse(fs.readFileSync(out, "utf8"));
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Texto visible de un SVG (sin <style>), con espacios normalizados: mermaid parte etiquetas en <tspan>
const svgText = svg => svg.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").split(/\s+/).filter(Boolean).join(" ");
function jpegSize(p) {
  const d = fs.readFileSync(p);
  for (let i = 2; i < d.length;) {
    const marker = d[i + 1], len = d.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error("sin SOF");
}

test("sin timeout ni errores", () => {
  assert.equal(r.timeout, undefined);
  assert.equal(r.error, undefined);
  assert.equal(r.title, "diagramas.md - Red.MD");
});

test("todos los diagramas renderizan en claro y oscuro", () => {
  for (const theme of ["light", "dark"]) {
    assert.equal(r[theme].length, N, theme);
    assert.deepEqual(r[theme].map((s, i) => [i + 1, s]).filter(([, s]) => s !== "ok"), [], theme);
  }
});

test("exportSvgs: un XML válido por diagrama", () => {
  assert.equal(r.svgs.length, N);
  for (const svg of r.svgs) {
    const doc = svgDocument(svg);
    assert.ok(/<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(doc));
    assert.ok(+/<svg[^>]*\swidth="([\d.]+)"/.exec(doc)[1] > 0);
  }
});

test("etiquetas con dos puntos se ven bien", () => {
  for (const t of ["primário: segue-o e aplica o log", "votos: mayoría", "réplica: síncrona", "cada 50 ms", "https://mermaid.js.org"])
    assert.ok(r.labels.includes(t), t);
  assert.ok(!r.labels.includes("#58;"));
  const exported = r.svgs.map(s => svgText(svgDocument(s))).join(" ");
  assert.ok(!exported.includes("#58;"));
  for (const t of ["primário: segue-o e aplica o log", "réplica: síncrona", "https://mermaid.js.org"]) assert.ok(exported.includes(t), t);
});

test("exportSvgs restaura la configuración", () => assert.equal(r.theme_after_svgs, "dark"));

test("PDF y diagramas", () => {
  assert.equal(r.pdf_error, undefined);
  assert.match(r.pdf, /^Exportado: doc\.pdf y 24 diagramas SVG en doc_diagramas\/$/);
  assert.equal(fs.readFileSync(path.join(tmp, "doc.pdf")).subarray(0, 5).toString(), "%PDF-");
  const svgs = fs.readdirSync(path.join(tmp, "doc_diagramas")).sort((a, b) => parseInt(a.slice(9)) - parseInt(b.slice(9)));
  assert.deepEqual(svgs, Array.from({ length: N }, (_, i) => `diagrama-${i + 1}.svg`));
  assert.ok(svgs.some(f => svgText(fs.readFileSync(path.join(tmp, "doc_diagramas", f), "utf8")).includes("primário: segue-o e aplica o log")));
});

test("PNG: una imagen A4 por página", () => {
  assert.equal(r.png_error, undefined);
  const names = r.png_files;
  assert.ok(names.length > 1);
  assert.deepEqual(names, Array.from({ length: names.length }, (_, i) => `doc-${i + 1}.png`).sort());
  assert.ok(!fs.existsSync(path.join(tmp, "doc.png")));
});

test("JPG reemplaza las páginas PNG y mide A4 a 150 dpi", () => {
  assert.equal(r.jpg_error, undefined);
  assert.equal(r.jpg_files.length, r.png_files.length);
  assert.ok(r.jpg_files.every(n => n.endsWith(".jpg")));
  for (const n of r.jpg_files) {
    const [w, h] = jpegSize(path.join(tmp, "doc_paginas", n));
    assert.ok(Math.abs(w - 1240) <= 2, `${n}: ${w}×${h}`);
    assert.ok(Math.abs(h / w - 297 / 210) < 0.01, `${n}: ${w}×${h}`);
  }
});

test("render concurrente: gana el último", () => assert.deepEqual(r.race, { svgs: 1, errors: 0, blocks: 1, stray: 0 }));

test("exportar no cambia el tema de la vista previa", () => assert.equal(r.dark_after_exports, true));

test("editar marca la pestaña y actualiza la vista previa", () => {
  assert.equal(r.dirty_title, "• diagramas.md - Red.MD");
  assert.equal(r.h1_after_edit, "Editado");
});


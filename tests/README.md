# Tests de Red.MD

Dos carriles, ambos con `unittest` de la biblioteca estándar. Se corren desde la raíz del proyecto.

| Carril | Comando | Tiempo | Requisitos |
|---|---|---|---|
| Gate (funciones puras) | `python3 -m unittest tests/test_unit.py` | <1 s | ninguno |
| Integración (app real + WebKit) | `python3 -m unittest tests/test_webkit.py` | ~1 min | sesión gráfica, `pdftoppm` |

## Qué cubre cada uno

**`test_unit.py`**
- `normalize_mermaid`: escapa el segundo `:` de las etiquetas en `classDiagram` y `stateDiagram(-v2)` como `#58;` (Mermaid 11.17 todavía falla con `A --> B : x: y` en clases y en `note ... : x: y`). No toca estilos, `classDef`, comentarios, comillas, cuerpos de clase, notas multilínea, frontmatter ni otros tipos de diagrama.
- `svg_document`: SVG autónomo (declaración XML, `width`/`height` desde `viewBox`, `xml:space="preserve"` para que librsvg/Inkscape no se coman los espacios, `#58;` → `:`).
- `collect_pages` y `write_svgs`: orden numérico de las páginas de `pdftoppm` (`page-01`…), renombrado y limpieza solo de archivos propios de una exportación anterior.

**`test_webkit.py`** abre `fixtures/diagramas.md` en una `Window` real y comprueba:
- Los 24 bloques Mermaid (todos los tipos de Mermaid 11.17) renderizan sin error en tema claro y oscuro, y las etiquetas con `:` se ven con `:`.
- `exportSvgs()` devuelve un SVG XML válido por diagrama y restaura la configuración.
- Exportar a PDF crea `doc.pdf` y `doc_diagramas/diagrama-N.svg`.
- Exportar a PNG/JPG crea `doc_paginas/doc-N.png|jpg`, una imagen A4 (1240×1754 a 150 dpi) por página.
- Dos `setContent` simultáneos: gana el último y no quedan restos de render en `<body>`.

Para agregar un caso de diagrama, añade un bloque a `fixtures/diagramas.md`; el test cuenta los bloques solo.

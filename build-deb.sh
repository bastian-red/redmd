#!/bin/sh
# Genera redmd_<versión>_all.deb y deja una copia en /tmp para instalarla con apt.
set -e
cd "$(dirname "$0")"
VERSION=$(cat VERSION)
./scripts/fetch-mermaid.sh
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT

install -Dm755 redmd.py      "$ROOT/usr/share/redmd/redmd.py"
install -Dm644 style.css        "$ROOT/usr/share/redmd/style.css"
install -Dm644 mermaid.min.js   "$ROOT/usr/share/redmd/mermaid.min.js"
install -Dm644 io.github.redmd.desktop "$ROOT/usr/share/applications/io.github.redmd.desktop"
install -Dm644 io.github.redmd.svg     "$ROOT/usr/share/icons/hicolor/scalable/apps/io.github.redmd.svg"
install -d -m755 "$ROOT/usr/bin" "$ROOT/DEBIAN"
chmod 755 "$ROOT"
ln -s ../share/redmd/redmd.py "$ROOT/usr/bin/redmd"

cat > "$ROOT/DEBIAN/control" <<CTRL
Package: redmd
Version: $VERSION
Architecture: all
Maintainer: bastian-red <293472440+bastian-red@users.noreply.github.com>
Depends: python3, python3-gi, gir1.2-gtk-4.0, gir1.2-adw-1, gir1.2-webkit-6.0, gir1.2-gtksource-5, python3-markdown-it, python3-mdit-py-plugins, python3-linkify-it, python3-pygments, libjs-katex, poppler-utils
Section: editors
Priority: optional
Description: Red.MD — editor y visor de Markdown con un estilo de lectura cálido
 Vista previa en vivo, pestañas, KaTeX y Mermaid 11. Exporta a PDF o a imágenes
 PNG/JPG por página A4, y cada diagrama Mermaid como SVG aparte.
CTRL

dpkg-deb --root-owner-group --build "$ROOT" "redmd_${VERSION}_all.deb"
# _apt no puede leer /home/<usuario> (permisos 700); desde /tmp apt descarga sin el aviso "unsandboxed"
cp "redmd_${VERSION}_all.deb" /tmp/ && chmod 644 "/tmp/redmd_${VERSION}_all.deb"
echo "Instalar con: sudo apt install /tmp/redmd_${VERSION}_all.deb"

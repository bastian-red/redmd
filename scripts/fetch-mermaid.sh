#!/bin/sh
# Descarga mermaid.min.js (versión fija) y verifica su sha256.
# Lo usan build-deb.sh y windows/scripts/sync-assets.mjs; el archivo no se versiona.
set -eu
MERMAID_VERSION=11.17.2
MERMAID_SHA256=581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8
URL="https://cdn.jsdelivr.net/npm/mermaid@${MERMAID_VERSION}/dist/mermaid.min.js"

cd "$(dirname "$0")/.."
DEST=mermaid.min.js

check() { echo "${MERMAID_SHA256}  $1" | sha256sum -c --status; }

if [ -f "$DEST" ] && check "$DEST"; then
  exit 0
fi

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
echo "Descargando Mermaid ${MERMAID_VERSION}..."
curl -fsSL -o "$TMP" "$URL"
if ! check "$TMP"; then
  echo "ERROR: el sha256 de mermaid.min.js no coincide con ${MERMAID_SHA256}" >&2
  exit 1
fi
mv "$TMP" "$DEST"
chmod 644 "$DEST"
trap - EXIT
echo "mermaid.min.js ${MERMAID_VERSION} verificado."

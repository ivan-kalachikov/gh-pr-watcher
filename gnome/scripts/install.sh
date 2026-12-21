#!/usr/bin/env bash
# Copies the built extension (npm run gnome:build) into
# ${XDG_DATA_HOME:-~/.local/share}/gnome-shell/extensions/<uuid>, replacing an older copy.
# On Wayland the shell loads a new or changed extension only after you log out and back in;
# then: gnome-extensions enable <uuid>.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UUID="gh-pr-watcher@ivan-kalachikov.github.io"
SRC="$ROOT/.output/gnome/$UUID"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

if [ ! -f "$SRC/metadata.json" ]; then
  echo "No build at $SRC: run npm run gnome:build first." >&2
  exit 1
fi

mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
cp -r "$SRC" "$DEST"
echo "Installed $UUID into $DEST"
echo "Enable it with: gnome-extensions enable $UUID (on Wayland, after logging out and back in)"

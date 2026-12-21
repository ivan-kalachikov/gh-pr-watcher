#!/usr/bin/env bash
# Runs the built extension in a nested GNOME Shell that never touches your real data or session.
#
#   gnome/scripts/devkit.sh [--fixtures] [--token-from-gh] [--check] [--shots <dir>] [--keep]
#   (npm run gnome:devkit -- [flags] builds first)
#
# How it is isolated: everything runs inside `dbus-run-session`, a private session bus, with
# XDG_DATA_HOME, XDG_CONFIG_HOME, XDG_CACHE_HOME, XDG_STATE_HOME and XDG_RUNTIME_DIR pointing into
# a temporary directory. The extension is copied to $XDG_DATA_HOME/gnome-shell/extensions, so it
# comes from the build, not from ~/.local/share. The storage lives in
# $XDG_DATA_HOME/gh-pr-watcher-gnome. dconf (and so gsettings) writes to the temporary
# XDG_CONFIG_HOME, and any keyring daemon started on the private bus keeps its files and socket in
# the temporary dirs. The devkit window reaches your compositor through WAYLAND_DISPLAY, passed
# as an absolute path because XDG_RUNTIME_DIR is replaced.
#
# How the extension gets enabled (GNOME 50): before the shell starts, inside the same private bus,
# `gsettings set org.gnome.shell enabled-extensions "['<uuid>']"`. The shell reads that key on
# startup and enables the extension; `gnome-extensions enable|disable <uuid>` works later only
# from a shell on that private bus (the --check mode does that).
#
# Flags:
#   --fixtures       seed the storage with gnome/test/fixtures/storage/*.json (and mark this
#                    version as installed, so the preferences do not open on the first enable)
#   --token-from-gh  export GH_PR_WATCHER_DEV_TOKEN from `gh auth token`: the extension reads the
#                    token from it and never from a keyring (there is none in the nested session)
#   --check          no window: run the shell headless, wait for the extension, read the panel
#                    indicator through org.gnome.Shell.Eval (the shell runs with --unsafe-mode),
#                    call the D-Bus service, toggle disable/enable three times, take a screenshot,
#                    then stop and print the extension's log lines. Exits non-zero on a problem.
#   --shots <dir>    no window: screenshots of the open menu into <dir> (PNG), in the dark and light
#                    shell styles, from the fixtures (implies --fixtures); see devkit-shots.sh.
#                    Uses no network and no token. Exits non-zero on a problem.
#   --keep           keep the temporary directory (its path is printed)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UUID="gh-pr-watcher@ivan-kalachikov.github.io"
BUILD="$ROOT/.output/gnome/$UUID"

FIXTURES=0 TOKEN=0 CHECK=0 KEEP=0 SHOTS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --fixtures) FIXTURES=1 ;;
    --token-from-gh) TOKEN=1 ;;
    --check) CHECK=1 ;;
    --shots)
      [ $# -ge 2 ] || { echo "--shots needs a directory" >&2; exit 2; }
      SHOTS="$2"
      shift
      ;;
    --keep) KEEP=1 ;;
    *) echo "Unknown flag: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ -n "$SHOTS" ]; then
  FIXTURES=1 TOKEN=0
  mkdir -p "$SHOTS"
  SHOTS="$(cd "$SHOTS" && pwd)"
fi

if [ ! -f "$BUILD/metadata.json" ]; then
  echo "No build at $BUILD: run npm run gnome:build first." >&2
  exit 1
fi

HOST_RUNTIME="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
HOST_WAYLAND="${WAYLAND_DISPLAY:-wayland-0}"
case "$HOST_WAYLAND" in /*) ;; *) HOST_WAYLAND="$HOST_RUNTIME/$HOST_WAYLAND" ;; esac

TMP="$(mktemp -d "${TMPDIR:-/tmp}/gh-pr-watcher-devkit.XXXXXX")"
cleanup() {
  if [ "$KEEP" = 1 ]; then echo "Kept $TMP"; return; fi
  # The nested session's document portal may still hold a FUSE mount in runtime/doc for a moment.
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if mountpoint -q "$TMP/runtime/doc" 2>/dev/null; then
      fusermount3 -uz "$TMP/runtime/doc" 2>/dev/null || fusermount -uz "$TMP/runtime/doc" 2>/dev/null || true
    fi
    rm -rf "$TMP" 2>/dev/null && return
    sleep 0.5
  done
  echo "Could not remove $TMP" >&2
}
trap cleanup EXIT

export XDG_DATA_HOME="$TMP/data" XDG_CONFIG_HOME="$TMP/config" XDG_CACHE_HOME="$TMP/cache" XDG_STATE_HOME="$TMP/state"
export XDG_RUNTIME_DIR="$TMP/runtime"
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

"$ROOT/gnome/scripts/install.sh" >/dev/null

DATA="$XDG_DATA_HOME/gh-pr-watcher-gnome"
seed_fixtures() {
  rm -rf "$DATA"
  mkdir -p "$DATA/storage" "$DATA/ui"
  cp "$ROOT"/gnome/test/fixtures/storage/*.json "$DATA/storage/"
  VERSION_NAME="$(sed -n 's/^ *"version-name": *"\([^"]*\)".*/\1/p' "$BUILD/metadata.json")"
  printf '"%s"' "$VERSION_NAME" > "$DATA/ui/gnomeInstalledVersion.json"
}
if [ "$FIXTURES" = 1 ]; then seed_fixtures; fi

if [ "$TOKEN" = 1 ]; then
  GH_PR_WATCHER_DEV_TOKEN="$(gh auth token)"
  export GH_PR_WATCHER_DEV_TOKEN
fi

export UUID CHECK TMP HOST_WAYLAND
echo "Nested shell data: $XDG_DATA_HOME"

if [ -n "$SHOTS" ]; then
  export ROOT DATA SHOTS
  unset GH_PR_WATCHER_DEV_TOKEN
  echo "== screenshots (session services log to $TMP/session.log)"
  dbus-run-session -- "$ROOT/gnome/scripts/devkit-shots.sh" main 2>>"$TMP/session.log" || { tail -20 "$TMP/session.log"; exit 1; }
  for scenario in setup keyring; do
    seed_fixtures
    dbus-run-session -- "$ROOT/gnome/scripts/devkit-shots.sh" "$scenario" 2>>"$TMP/session.log" || { tail -20 "$TMP/session.log"; exit 1; }
  done
  exit 0
fi

# shellcheck disable=SC2016 # expanded by the inner shell
dbus-run-session -- bash -c '
set -euo pipefail
gsettings set org.gnome.shell enabled-extensions "[\"$UUID\"]"
gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"

if [ "$CHECK" != 1 ]; then
  export WAYLAND_DISPLAY="$HOST_WAYLAND"
  exec gnome-shell --devkit --wayland --no-x11
fi

LOG="$TMP/shell.log"
SHOT="$TMP/screenshot.png"
gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 --unsafe-mode >"$LOG" 2>&1 &
SHELL_PID=$!
trap "kill $SHELL_PID 2>/dev/null || true" EXIT

BUS_NAME=org.gnome.Shell.Extensions.GhPrWatcher
OBJECT_PATH=/org/gnome/Shell/Extensions/GhPrWatcher
has_name() {
  gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
    --method org.freedesktop.DBus.NameHasOwner "$1" 2>/dev/null | grep -q true
}
wait_for() { # wait_for <seconds> <command...>
  local n=$(( $1 * 5 )); shift
  for _ in $(seq "$n"); do "$@" && return 0; sleep 0.2; done
  return 1
}
no_name() { ! has_name "$1"; }
shell_eval() {
  gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1"
}
INDICATOR="(() => { const b = Main.panel.statusArea[\"$UUID\"]; if (!b) return null;
  return { alert: b._box.has_style_class_name(\"gh-pr-watcher-alert\"), mark: b._mark.visible,
    counters: Object.fromEntries(Object.entries(b._counters).map(([k, v]) => [k, v.box.visible ? v.label.text : null])),
    title: b._title, menu: (() => { const p = Main.extensionManager.lookup(\"$UUID\")?.stateObj?._session?.popup; if (!p) return null;
      const m = p._model; return { tab: m.tab, loaded: m.loaded, status: m.status?.error?.message ?? m.status?.text ?? null,
        rows: p._tabs[m.tab].body.items().length }; })() }; })()"
fail() { echo "CHECK FAILED: $*"; FAILED=1; }
FAILED=0

wait_for 60 has_name org.gnome.Shell || { echo "shell did not start"; cat "$LOG"; exit 1; }
wait_for 30 has_name "$BUS_NAME" || fail "the extension did not export $BUS_NAME"
sleep 3 # first poll and refresh
echo "== extension info"; gnome-extensions info "$UUID" | sed -n "1,8p"
echo "== indicator"; shell_eval "$INDICATOR"
echo "== menu opened"; shell_eval "Main.panel.statusArea[\"$UUID\"].menu.open(), true" >/dev/null; sleep 1; shell_eval "$INDICATOR"
shell_eval "Main.panel.statusArea[\"$UUID\"].menu.close(), true" >/dev/null
echo "== D-Bus Send refresh"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "{\"type\":\"refresh\"}"
echo "== D-Bus Send open (refused)"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "{\"type\":\"open\",\"url\":\"https://example.com\"}"
echo "== D-Bus Send bad json"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "nope"

OPEN_MENU="Main.panel.statusArea[\"$UUID\"].menu.open(), true"
for i in 1 2 3; do
  shell_eval "$OPEN_MENU" >/dev/null # disabling with the menu open must not throw either
  gnome-extensions disable "$UUID"
  wait_for 10 no_name "$BUS_NAME" || fail "toggle $i: $BUS_NAME still owned after disable"
  shell_eval "$INDICATOR" | grep -q "^(true, .null.)$" || fail "toggle $i: indicator left in the panel after disable"
  gnome-extensions enable "$UUID"
  wait_for 10 has_name "$BUS_NAME" || fail "toggle $i: $BUS_NAME not back after enable"
  sleep 1
  echo "== after toggle $i"; shell_eval "$INDICATOR"
done
gnome-extensions info "$UUID" | grep -i "state" || true

gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
  --method org.gnome.Shell.Screenshot.Screenshot false false "$SHOT" >/dev/null && echo "== screenshot: $SHOT"

kill $SHELL_PID; wait $SHELL_PID 2>/dev/null || true
echo "== shell log lines about the extension or JS errors"
grep -n -i -E "gh-pr-watcher|GhPrWatcher|JS ERROR|JS WARNING|Extension .* had error|Exception" "$LOG" || echo "(none)"
echo "== full log: $LOG"
exit $FAILED
'

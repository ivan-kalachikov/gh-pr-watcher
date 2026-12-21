#!/usr/bin/env bash
# Runs the built extension in a nested GNOME Shell that never touches your real data or session.
#
#   gnome/scripts/devkit.sh [--release] [--fixtures] [--token-from-gh] [--check] [--shots <dir> [--only <scenario>]] [--keep]
#   (npm run gnome:devkit -- [flags])
#
# It builds first: the devkit build (npm run gnome:build:devkit → .output/gnome-devkit/<uuid>),
# the only one in which the GH_PR_WATCHER_DEV_* hooks below work; with --release, the release
# build that gnome:install and gnome:pack ship (npm run gnome:build → .output/gnome/<uuid>).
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
#   --release        run the release build instead (no GH_PR_WATCHER_DEV_* hooks, so not with
#                    --token-from-gh or --shots)
#   --fixtures       seed the storage with gnome/test/fixtures/storage/*.json (and mark this
#                    version as installed, so the preferences do not open on the first enable)
#   --token-from-gh  export GH_PR_WATCHER_DEV_TOKEN from `gh auth token`: the extension reads the
#                    token from it and never from a keyring (there is none in the nested session)
#   --check          no window: run the shell headless, wait for the extension, read the panel
#                    indicator through org.gnome.Shell.Eval (the shell runs with --unsafe-mode),
#                    open the menu (with --fixtures in the devkit build, also checking the rows'
#                    Claude buttons with and without an app for claude:// links), call the D-Bus
#                    service, open the preferences, toggle disable/enable four times (the fourth
#                    disabled in the moment the menu opens), take a screenshot, then stop and
#                    print the extension's log lines. Exits non-zero on a problem,
#                    including any JS ERROR in the shell's or the preferences' log (except
#                    the messages in KNOWN_SHELL_ERRORS below, none so far).
#   --shots <dir>    no window: screenshots of the open menu and of the preferences window into
#                    <dir> (PNG), in the dark and light styles, from the fixtures (implies
#                    --fixtures); see devkit-shots.sh. Uses no token; only the preferences'
#                    «Check access» tries the network (and fails). Exits non-zero on a problem.
#   --only <names>   with --shots: only these scenarios of devkit-shots.sh (space-separated: main,
#                    setup, keyring, prefs, prefs-keyring, prefs-token, prefs-backup, prefs-repos)
#   --keep           keep the temporary directory (its path is printed)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UUID="gh-pr-watcher@ivan-kalachikov.github.io"

RELEASE=0 FIXTURES=0 TOKEN=0 CHECK=0 KEEP=0 SHOTS="" ONLY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --release) RELEASE=1 ;;
    --fixtures) FIXTURES=1 ;;
    --token-from-gh) TOKEN=1 ;;
    --check) CHECK=1 ;;
    --shots)
      [ $# -ge 2 ] || { echo "--shots needs a directory" >&2; exit 2; }
      SHOTS="$2"
      shift
      ;;
    --only)
      [ $# -ge 2 ] || { echo "--only needs a scenario" >&2; exit 2; }
      ONLY="$2"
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

if [ "$RELEASE" = 1 ]; then
  if [ "$TOKEN" = 1 ] || [ -n "$SHOTS" ]; then
    echo "--token-from-gh and --shots need the devkit build: drop --release." >&2
    exit 2
  fi
  BUILD="$ROOT/.output/gnome/$UUID"
  (cd "$ROOT" && npm run --silent gnome:build)
else
  BUILD="$ROOT/.output/gnome-devkit/$UUID"
  (cd "$ROOT" && npm run --silent gnome:build:devkit)
fi
[ -f "$BUILD/metadata.json" ] || { echo "No build at $BUILD" >&2; exit 1; }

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

mkdir -p "$XDG_DATA_HOME/gnome-shell/extensions"
cp -r "$BUILD" "$XDG_DATA_HOME/gnome-shell/extensions/$UUID"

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

# Shell JS errors that --check tolerates, one message per line, each matched as a fixed substring
# of the "JS ERROR: …" log line. Only for errors proven to come from GNOME Shell itself, with a
# note on the evidence. Empty: every JS ERROR fails the check.
# (The `this.bin is undefined` errors from GNOME Shell's boxpointer.js seen in earlier runs are not
# listed: disable() now avoids them, and toggle 4 below checks that.)
KNOWN_SHELL_ERRORS=""

FIXTURES_ROWS="$FIXTURES" DEVKIT_BUILD=$((1 - RELEASE))
export UUID CHECK TMP HOST_WAYLAND ROOT KNOWN_SHELL_ERRORS FIXTURES_ROWS DEVKIT_BUILD
echo "Nested shell data: $XDG_DATA_HOME"

if [ -n "$SHOTS" ]; then
  export ROOT DATA SHOTS
  unset GH_PR_WATCHER_DEV_TOKEN
  echo "== screenshots (session services log to $TMP/session.log)"
  FIRST=1
  for scenario in ${ONLY:-main setup keyring prefs prefs-keyring prefs-token prefs-backup prefs-repos}; do
    [ "$FIRST" = 1 ] || seed_fixtures
    FIRST=0
    dbus-run-session -- "$ROOT/gnome/scripts/devkit-shots.sh" "$scenario" 2>>"$TMP/session.log" || { tail -20 "$TMP/session.log"; exit 1; }
  done
  exit 0
fi

# In --check, the session's services (the preferences process among them) log here too.
if [ "$CHECK" = 1 ]; then exec 2> >(tee "$TMP/session.log" >&2); fi
STATUS=0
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
# The Claude buttons of the rows follow whether an app opens claude:// links, checked on each opening.
CLAUDE_BUTTONS="(() => { const p = Main.extensionManager.lookup(\"$UUID\").stateObj._session.popup;
  return Object.values(p._tabs).flatMap(({ body }) => body.items().map((a) => body.rowOf?.(a)?._claude?.visible))
    .filter((v) => v !== undefined); })()"
claude_buttons() { # claude_buttons with|without: open the menu with or without a claude:// handler
  local patch=""
  [ "$1" = without ] && patch="const G = imports.gi.Gio.AppInfo; globalThis.ghCheckClaude ??= G.get_default_for_uri_scheme; G.get_default_for_uri_scheme = () => null;"
  [ "$1" = with ] && patch="const G = imports.gi.Gio.AppInfo; G.get_default_for_uri_scheme = () => ({ fake: true });"
  shell_eval "(() => { $patch Main.panel.statusArea[\"$UUID\"].menu.open(); return true; })()" >/dev/null
  sleep 1
  local shown; shown=$(shell_eval "$CLAUDE_BUTTONS" | sed -E "s/^\(true, (.*)\)$/\1/")
  shell_eval "(() => { Main.panel.statusArea[\"$UUID\"].menu.close();
    if (globalThis.ghCheckClaude) imports.gi.Gio.AppInfo.get_default_for_uri_scheme = globalThis.ghCheckClaude; return true; })()" >/dev/null
  echo "$shown"
}
# PR rows need a token (the devkit build reads GH_PR_WATCHER_DEV_TOKEN on every read; the menu
# then shows the fixtures and its due check fails against GitHub with this made-up token).
if [ "$FIXTURES_ROWS" = 1 ] && [ "$DEVKIT_BUILD" = 1 ]; then
  shell_eval "imports.gi.GLib.setenv(\"GH_PR_WATCHER_DEV_TOKEN\", \"devkit-check-not-a-token\", true)" >/dev/null
  WITHOUT="$(claude_buttons without)"; WITH="$(claude_buttons with)"
  echo "== Claude buttons of the PR rows without / with a claude:// handler: $WITHOUT / $WITH"
  case "$WITHOUT" in *false*) ;; *) fail "no PR rows with Claude buttons to check" ;; esac
  case "$WITHOUT" in *true*) fail "Claude buttons shown without a claude:// handler" ;; esac
  case "$WITH" in *false*) fail "Claude buttons hidden with a claude:// handler" ;; esac
  shell_eval "(() => { if (globalThis.ghCheckClaude) imports.gi.Gio.AppInfo.get_default_for_uri_scheme = globalThis.ghCheckClaude;
    delete globalThis.ghCheckClaude; imports.gi.GLib.unsetenv(\"GH_PR_WATCHER_DEV_TOKEN\"); return true; })()" >/dev/null
fi
echo "== D-Bus Send refresh"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "{\"type\":\"refresh\"}"
echo "== D-Bus Send open (refused)"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "{\"type\":\"open\",\"url\":\"https://example.com\"}"
echo "== D-Bus Send bad json"; gdbus call --session --dest $BUS_NAME --object-path $OBJECT_PATH --method $BUS_NAME.Send "nope"

# The preferences (a GTK process of the Extensions app): the window opens with its General page,
# not the "Extension Error" page. Its JS errors land in the session log, checked at the end.
WINDOWS="global.display.list_all_windows().map((w) => w.get_title()).join(\" | \")"
prefs_shown() { shell_eval "$WINDOWS" | grep -q "GitHub PR Watcher"; }
echo "== preferences"
# Without --fixtures the first enable is an install without a token, which opens them already
# (GNOME Shell then refuses a second window); the checks below work on that window.
gnome-extensions prefs "$UUID" || echo "(already open: opened by the first enable)"
wait_for 30 prefs_shown || fail "the preferences window did not open"
python3 "$ROOT/gnome/scripts/prefs-a11y.py" wait button "Check access|Проверить доступ" 20 || fail "the preferences show no General page"
echo "windows: $(shell_eval "$WINDOWS")"
shell_eval "global.display.list_all_windows().find((w) => w.get_title() === \"GitHub PR Watcher\")?.delete(global.get_current_time()), true" >/dev/null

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
# Disabled in the same moment the menu opens, with a forced layout pending (as after a window
# closes): GNOME Shell then allocates the destroyed box pointer, which logs "this.bin is undefined"
# unless disable() runs the layout first (extension.js, Session.stop).
shell_eval "Main.panel.statusArea[\"$UUID\"].menu.open(); Main.layoutManager._queueUpdateRegions(); Main.extensionManager._callExtensionDisable(\"$UUID\"); true" >/dev/null
wait_for 10 no_name "$BUS_NAME" || fail "toggle 4: $BUS_NAME still owned after disable"
shell_eval "Main.extensionManager._callExtensionEnable(\"$UUID\"), true" >/dev/null
wait_for 10 has_name "$BUS_NAME" || fail "toggle 4: $BUS_NAME not back after enable"
sleep 1
echo "== after toggle 4 (disabled as the menu opened, layout pending)"; shell_eval "$INDICATOR"
gnome-extensions info "$UUID" | grep -i "state" || true

gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
  --method org.gnome.Shell.Screenshot.Screenshot false false "$SHOT" >/dev/null && echo "== screenshot: $SHOT"

kill $SHELL_PID; wait $SHELL_PID 2>/dev/null || true
echo "== shell log lines about the extension or JS errors"
grep -n -i -E "gh-pr-watcher|GhPrWatcher|JS ERROR|JS WARNING|Extension .* had error|Exception" "$LOG" || echo "(none)"
# Every JS ERROR of the shell fails the check (its stack follows it in the log), except the
# messages in KNOWN_SHELL_ERRORS.
if grep -q "JS ERROR" "$LOG"; then
  echo "== shell JS errors with their stacks"
  grep -n -A 12 "JS ERROR" "$LOG"
  UNKNOWN="$(grep "JS ERROR" "$LOG" || true)"
  while IFS= read -r known; do
    [ -n "$known" ] && UNKNOWN="$(printf "%s\n" "$UNKNOWN" | grep -v -F -- "$known" || true)"
  done <<< "$KNOWN_SHELL_ERRORS"
  if [ -n "$UNKNOWN" ]; then
    fail "the shell logged JS errors"
  else
    echo "(only known GNOME Shell errors, see KNOWN_SHELL_ERRORS in devkit.sh)"
  fi
fi
echo "== full log: $LOG"
exit $FAILED
' || STATUS=$?

if [ "$CHECK" = 1 ]; then
  echo "== preferences process: JS errors and criticals"
  if grep -n -E "org\.gnome\.Shell\.Extensions.*(JS ERROR|CRITICAL)|JS ERROR" "$TMP/session.log"; then
    echo "CHECK FAILED: the preferences logged errors"
    STATUS=1
  else
    echo "(none)"
  fi
fi
exit $STATUS

#!/usr/bin/env bash
# Screenshots of the drop-down menu in a headless nested shell; run by `devkit.sh --shots <dir>`
# inside its private bus and temporary XDG dirs (never on its own).
#
#   devkit-shots.sh main      «Мои PR» from the fixtures in the dark and light shell styles: open,
#                             typed search, nothing found, hovered row, a tooltip, sort list,
#                             keyboard focus on a row action, a group closed with ←, and the list
#                             scrolled to its end with End (a few PRs are added for that)
#   devkit-shots.sh setup     no repositories: the setup hint and the status line (dark and light)
#   devkit-shots.sh keyring   the status line when the keyring cannot be read (dark and light)
#
# No network: in "main" the shell starts without a token (the first check stops at "add a token"),
# the fixture state is then stored as freshly checked, and only after that a fake token comes in
# through GH_PR_WATCHER_DEV_TOKEN, so the menu shows the lists and does not check again. Nothing
# writes the settings in that session: a settings write would read as a token change and reset.
set -euo pipefail

SCENARIO="$1"
: "${UUID:?}" "${TMP:?}" "${ROOT:?}" "${DATA:?}" "${SHOTS:?}"

LOG="$TMP/shell-$SCENARIO.log"
STORAGE="$DATA/storage"

# Rewrites a fixture's JSON with a Python expression over `v` (atomically, as the extension does).
store() { # store <key> <python expression over v>
  python3 - "$STORAGE/$1.json" "$2" <<'PY'
import json, os, sys, time, datetime
path, expr = sys.argv[1], sys.argv[2]
v = json.load(open(path))
iso = lambda seconds_ago: datetime.datetime.fromtimestamp(time.time() - seconds_ago, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
v = eval(expr, {"v": v, "iso": iso})
tmp = path + ".shots"
json.dump(v, open(tmp, "w"), ensure_ascii=False, indent=2)
os.replace(tmp, path)
PY
}
gsettings set org.gnome.shell enabled-extensions "[\"$UUID\"]"
gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"

if [ "$SCENARIO" = keyring ]; then
  # Someone owns the secret service name but serves nothing: every libsecret call fails.
  python3 - <<'PY' &
import gi
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib
Gio.bus_own_name(Gio.BusType.SESSION, "org.freedesktop.secrets", Gio.BusNameOwnerFlags.NONE, None, None, None)
GLib.MainLoop().run()
PY
  FAKE_SECRETS=$!
  sleep 1
fi

# A long check interval: no timed check (with the fake token, over the network) during the shots.
store settings '{**v, "intervalMin": 30}'
if [ "$SCENARIO" = main ]; then
  # A repository without open PRs (the quiet line), a long title (two lines at most) and enough
  # PRs for the list to scroll.
  store settings '{**v, "repos": v["repos"] + ["VirtoCommerce/vc-platform"]}'
  store state '{**v, "prs": {**v["prs"],
    "VirtoCommerce/vc-frontend#2477": {**v["prs"]["VirtoCommerce/vc-frontend#2477"], "title": "fix(cart): keep the selected pickup point after a reload, also when the cart is shared between devices and the session expires in the middle of a checkout"},
    **{f"ivan-kalachikov/gh-pr-watcher#{n}": {**v["prs"]["ivan-kalachikov/gh-pr-watcher#14"], "key": f"ivan-kalachikov/gh-pr-watcher#{n}", "number": n,
        "url": f"https://github.com/ivan-kalachikov/gh-pr-watcher/pull/{n}", "title": f"chore: tidy up module {n}",
        "unread": {"comments": 0, "approvals": 0, "changes": 0, "ci": None}, "updatedAt": "2026-12-19T10:00:00.000Z"} for n in range(5, 11)}}}'
fi
if [ "$SCENARIO" = setup ]; then
  # No repositories, and a token from the start (the known viewer means no request either): the
  # first check stores "add repositories" for both tabs. A token that only came later would read
  # as a token change on this settings write and reset the state.
  store settings '{**v, "repos": [], "review": {**v["review"], "repos": []}}'
  export GH_PR_WATCHER_DEV_TOKEN=devkit-shots-not-a-token
fi

gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x860 --unsafe-mode >"$LOG" 2>&1 &
SHELL_PID=$!
trap 'kill $SHELL_PID 2>/dev/null || true; [ -n "${FAKE_SECRETS:-}" ] && kill $FAKE_SECRETS 2>/dev/null || true' EXIT

has_name() {
  gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
    --method org.freedesktop.DBus.NameHasOwner "$1" 2>/dev/null | grep -q true
}
wait_for() { # wait_for <seconds> <command...>
  local n=$(($1 * 5))
  shift
  for _ in $(seq "$n"); do "$@" && return 0; sleep 0.2; done
  return 1
}
shell_eval() {
  gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1"
}
# The value of an Eval that returns a string: (true, '"value"') → value.
eval_value() { shell_eval "$1" | sed -E "s/^\(true, '\"?([^\"]*)\"?'\)$/\1/"; }

POPUP="Main.extensionManager.lookup(\"$UUID\").stateObj._session.popup"
MENU="Main.panel.statusArea[\"$UUID\"].menu"

# The fixture state as checked a few seconds ago, without errors: no check on opening the menu.
fresh() {
  store state '{**v, "lastError": None, "lastCheck": iso(20)}'
  store reviewState '{**v, "lastError": None, "lastCheck": iso(20)}'
  sleep 1
}

# Keyboard and pointer of a virtual device in the shell.
DEVICES="globalThis.ghShots ??= (() => { const seat = imports.gi.Clutter.get_default_backend().get_default_seat();
  return { kb: seat.create_virtual_device(imports.gi.Clutter.InputDeviceType.KEYBOARD_DEVICE),
           ptr: seat.create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE) }; })(), true"
key() { # key <keyval name> [count]
  shell_eval "(() => { const C = imports.gi.Clutter, now = imports.gi.GLib.get_monotonic_time();
    for (let i = 0; i < ${2:-1}; i++) { ghShots.kb.notify_keyval(now + i * 2, C.KEY_$1, C.KeyState.PRESSED);
      ghShots.kb.notify_keyval(now + i * 2 + 1, C.KEY_$1, C.KeyState.RELEASED); } return true; })()" >/dev/null
  sleep 0.3
}
type_text() { # type_text <ascii text>
  shell_eval "(() => { const C = imports.gi.Clutter; let t = imports.gi.GLib.get_monotonic_time();
    for (const ch of \"$1\") { const k = C.unicode_to_keysym(ch.codePointAt(0));
      ghShots.kb.notify_keyval(t++, k, C.KeyState.PRESSED); ghShots.kb.notify_keyval(t++, k, C.KeyState.RELEASED); }
    return true; })()" >/dev/null
  sleep 0.5
}
pointer_to() { # pointer_to <js expression giving an actor>
  shell_eval "(() => { const a = $1; const [x, y] = a.get_transformed_position(); const [w, h] = a.get_transformed_size();
    ghShots.ptr.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), x + w * 0.45, y + h / 2); return true; })()" >/dev/null
  sleep 1
}
pointer_away() {
  shell_eval "ghShots.ptr.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), 20, 840), true" >/dev/null
  sleep 0.3
}

open_menu() {
  shell_eval "$MENU.open(), true" >/dev/null
  sleep 1.5
}
close_menu() {
  shell_eval "$MENU.close(), true" >/dev/null
  sleep 0.5
}
style() { # style dark|light
  gsettings set org.gnome.desktop.interface color-scheme "prefer-$1"
  sleep 1.5
}
# The open menu with a margin around it, as PNG.
shot() { # shot <name>
  local box x y w h
  box=$(eval_value "(() => { const a = $MENU.actor; const [x, y] = a.get_transformed_position(); const [w, h] = a.get_transformed_size();
    const left = Math.max(0, x - 16), top = Math.max(0, y - 40);
    const right = Math.min(global.stage.width, x + w + 16), bottom = Math.min(global.stage.height, y + h + 16);
    return [left, top, right - left, bottom - top].map(Math.round).join(\" \"); })()")
  read -r x y w h <<<"$box"
  gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
    --method org.gnome.Shell.Screenshot.ScreenshotArea "$x" "$y" "$w" "$h" false "$SHOTS/$1.png" >/dev/null
  echo "  $SHOTS/$1.png"
}

wait_for 60 has_name org.gnome.Shell || { echo "shell did not start"; cat "$LOG"; exit 1; }
wait_for 30 has_name org.gnome.Shell.Extensions.GhPrWatcher || { echo "the extension did not start"; cat "$LOG"; exit 1; }
sleep 3 # the first check (no token, no network) and its writes
shell_eval "$DEVICES" >/dev/null
pointer_away

if [ "$SCENARIO" = main ]; then
  fresh
  shell_eval "imports.gi.GLib.setenv(\"GH_PR_WATCHER_DEV_TOKEN\", \"devkit-shots-not-a-token\", true)" >/dev/null
  for variant in dark light; do
    style "$variant"
    fresh
    open_menu
    shot "mine-$variant"
    type_text "vc-front"
    shot "search-$variant"
    key BackSpace 8
    type_text "zzz"
    shot "nothing-found-$variant"
    key Escape
    pointer_to "$POPUP._tabs.mine.body.items()[2]"
    shot "row-hover-$variant"
    pointer_to "$POPUP._tabs.mine.body.items()[1]._ghRow._review.actor"
    shot "tooltip-$variant"
    pointer_away
    shell_eval "$POPUP._sort.button.grab_key_focus(), true" >/dev/null
    key Return
    shot "sort-open-$variant"
    key Escape
    key Down
    key Down
    key Right
    shot "keyboard-focus-$variant"
    key Left
    key Left
    key Left
    shot "collapsed-$variant"
    key Right
    key End
    shot "scrolled-end-$variant"
    close_menu
  done
elif [ "$SCENARIO" = setup ]; then
  for variant in dark light; do
    style "$variant"
    open_menu
    shot "setup-$variant"
    close_menu
  done
else
  for variant in dark light; do
    style "$variant"
    open_menu
    shot "keyring-$variant"
    close_menu
  done
fi

kill $SHELL_PID
wait $SHELL_PID 2>/dev/null || true
echo "== $SCENARIO: shell log lines about the extension or JS errors"
grep -n -i -E "gh-pr-watcher|GhPrWatcher|JS ERROR|JS WARNING|Extension .* had error|Exception" "$LOG" || echo "(none)"

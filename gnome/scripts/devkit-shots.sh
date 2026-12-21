#!/usr/bin/env bash
# Screenshots of the drop-down menu in a headless nested shell; run by `devkit.sh --shots <dir>`
# inside its private bus and temporary XDG dirs (never on its own).
#
#   devkit-shots.sh main      «Мои PR» from the fixtures in the dark and light shell styles: open,
#                             typed search, nothing found, hovered row, a tooltip, sort list,
#                             keyboard focus on a row action, a group closed with ←, and the list
#                             scrolled to its end with End (a few PRs are added for that)
#                             Then «На ревью»: the queue with its dividers, the sort list over the
#                             list and folded by a click elsewhere, a hovered row, the
#                             author button, both sections open, the undo toast after a hide by
#                             the pointer, Ctrl+Z, a hide from the keyboard (the focus moves on),
#                             an author hidden (toast hovered, so it waits), a search, a keyboard
#                             hide at the bottom of the scrolled queue (the focused row stays above
#                             the toast), the done note (8 queue PRs are added so the list scrolls)
#   devkit-shots.sh setup     no repositories: the setup hint and the status line on both tabs
#   devkit-shots.sh keyring   the status line when the keyring cannot be read, on both tabs
#   devkit-shots.sh prefs     the preferences window (gnome-extensions prefs, driven through
#                             AT-SPI and a virtual pointer): General without a token, a top bar
#                             switch changed (unsaved), saved with Ctrl+S (with the time until the
#                             panel indicator follows), a typed token with a failed «Check access»
#                             and the how-to open; in light also the language switched to Русский
#   devkit-shots.sh prefs-keyring  the preferences when the keyring cannot be read, then a Save
#                             whose token the keyring refuses
#   devkit-shots.sh prefs-token    a real keyring daemon on the private bus (files in the temporary
#                             XDG dirs, unlocked with a throwaway password): a token typed and
#                             saved lands in it under its label and never in settings.json; the
#                             reopened window reads it back
#
#   devkit-shots.sh prefs-repos   the My PRs, Review and Claude pages: the repository picker
#                             without a token (a typed owner/name added with Enter), then with a
#                             typed token and GitHub's answers from gnome/test/fixtures/graphql.json
#                             (GH_PR_WATCHER_DEV_GRAPHQL): suggestions with their tags, a search
#                             with «GitHub search» results, ↓/Enter from the keyboard; approvals
#                             (owner/* refused, a repo added and set), the hidden PRs, the prompts
#                             (one emptied: its default shows), folders (~/ expanded on Enter, a
#                             relative path marked). Then end to end, dark:
#                             Unhide brings the PR back to the menu's review queue, a PR hidden over
#                             D-Bus shows up live, Unhide with the extension off says so inline, a
#                             review repository saved is in the shell's next poll (its fetch
#                             records the requests), ~ folders are saved absolute (also with
#                             Ctrl+S inside the row),
#                             the reopened window keeps what was saved, a
#                             refused token fails the suggestions, and Русский relabels the pages
#
#   devkit-shots.sh prefs-backup  the backup group on a real (throwaway) keyring holding another
#                             token: a Chrome-shaped backup with a token and popup keys imported
#                             (the confirmation, the result, a file that is no backup), then
#                             exported with and without the token; checks that the token reached
#                             the keyring and never settings.json, that the ui files hold the
#                             file's localStorage and still the install marker, that the shell kept
#                             the imported state and hidden PRs (no reset for the new token), that
#                             the panel and the menu's tab followed the import, that «Open
#                             settings» switches the open window's page, and what the exported
#                             files hold (the file chooser is replaced by GH_PR_WATCHER_DEV_BACKUP_FILE)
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

if [ "$SCENARIO" = keyring ] || [ "$SCENARIO" = prefs-keyring ]; then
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

if [ "$SCENARIO" = prefs-token ] || [ "$SCENARIO" = prefs-backup ] || [ "$SCENARIO" = prefs-repos ]; then
  # Creates (or unlocks) the login keyring in $XDG_DATA_HOME/keyrings, all temporary.
  printf devkit | gnome-keyring-daemon --unlock --components=secrets >/dev/null
fi
if [ "$SCENARIO" = prefs-backup ]; then
  # A token already in use, so the imported one is a different account's: the import must still
  # keep the state, review state and hidden PRs it brings (no reset for a new token).
  python3 - <<'PY'
import gi
gi.require_version("Secret", "1")
from gi.repository import Secret
schema = Secret.Schema.new("org.gnome.shell.extensions.gh-pr-watcher", Secret.SchemaFlags.NONE,
                           {"account": Secret.SchemaAttributeType.STRING})
Secret.password_store_sync(schema, {"account": "github"}, Secret.COLLECTION_DEFAULT,
                           "GitHub PR Watcher token", "ghp_devkit_previous_token", None)
PY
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
if [ "$SCENARIO" = main ]; then
  # A review queue long enough to scroll (for the toast at the bottom of the list).
  store reviewState '{**v, "queue": {**v["queue"],
    **{f"VirtoCommerce/vc-frontend#{n}": {**v["queue"]["VirtoCommerce/vc-frontend#2493"], "key": f"VirtoCommerce/vc-frontend#{n}", "number": n,
        "url": f"https://github.com/VirtoCommerce/vc-frontend/pull/{n}", "title": f"fix: storefront polish, part {n - 2500}",
        "author": ["artem-dudarev", "basilkot", "ksavosteev"][n % 3], "ci": "SUCCESS",
        "requestedAt": iso(3600 * (n - 2495))} for n in range(2501, 2509)}}}'
fi
if [ "$SCENARIO" = setup ]; then
  # No repositories, and a token from the start (the known viewer means no request either): the
  # first check stores "add repositories" for both tabs. A token that only came later would read
  # as a token change on this settings write and reset the state.
  store settings '{**v, "repos": [], "review": {**v["review"], "repos": []}}'
  export GH_PR_WATCHER_DEV_TOKEN=devkit-shots-not-a-token
fi

if [ "$SCENARIO" = prefs-repos ]; then
  # GitHub's answers for the preferences come from a file (GH_PR_WATCHER_DEV_GRAPHQL): the
  # picker's suggestions and search results without a network or a real token.
  export GH_PR_WATCHER_DEV_GRAPHQL="$ROOT/gnome/test/fixtures/graphql.json"
  dbus-update-activation-environment GH_PR_WATCHER_DEV_GRAPHQL
fi

if [ "$SCENARIO" = prefs-backup ]; then
  # What the file chooser would give the preferences (GH_PR_WATCHER_DEV_BACKUP_FILE), and a
  # backup as the Chrome extension writes it: the fixtures' settings (with a token, the top bar's
  # approvals switched off, another repository), its state, and the popup's localStorage.
  export GH_PR_WATCHER_DEV_BACKUP_FILE="$TMP/backup-dev.json"
  # The preferences process is started by D-Bus activation: it takes the bus's environment.
  dbus-update-activation-environment GH_PR_WATCHER_DEV_BACKUP_FILE
  python3 - "$STORAGE" "$TMP/chrome-backup.json" <<'PY'
import json, sys
storage, out = sys.argv[1:]
load = lambda key: json.load(open(f"{storage}/{key}.json"))
settings = {**load("settings"), "token": "ghp_devkit_chrome_backup_token", "intervalMin": 30}
settings["repos"] = settings["repos"] + ["ivan-kalachikov/gh-pr-watcher"]
settings["gnome"] = {"panel": {"comments": True, "approvals": False, "reviews": True}}
backup = {"app": "gh-pr-watcher", "version": 1, "exportedAt": "2026-12-20T09:00:00.000Z",
          "storage": {"settings": settings, "state": load("state"), "reviewState": load("reviewState"), "reviewIgnored": load("reviewIgnored")},
          "localStorage": {"reviewSort": "oldest", "optionsTab": "general", "popupTab": "review", "mineGroups": "{\"closed\":[\"VirtoCommerce/vc-frontend\"]}"}}
json.dump(backup, open(out, "w"), ensure_ascii=False, indent=2)
PY
fi

# The preferences need a tall screen for the whole General page.
case "$SCENARIO" in prefs*) MONITOR=1280x1260 ;; *) MONITOR=1280x860 ;; esac
gnome-shell --headless --wayland --no-x11 --virtual-monitor "$MONITOR" --unsafe-mode >"$LOG" 2>&1 &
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
REVIEW="$POPUP._tabs.review.body"
row() { echo "$REVIEW.row(\"$1\")"; } # row <review-rows.js key>: the row widget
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

click() { # click <js expression giving an actor>
  pointer_to "$1"
  shell_eval "(() => { const C = imports.gi.Clutter, t = imports.gi.GLib.get_monotonic_time();
    ghShots.ptr.notify_button(t, C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
    ghShots.ptr.notify_button(t + 1, C.BUTTON_PRIMARY, C.ButtonState.RELEASED); return true; })()" >/dev/null
  sleep 0.6
}
ctrl_key() { # ctrl_key <keyval name>
  shell_eval "(() => { const C = imports.gi.Clutter; let t = imports.gi.GLib.get_monotonic_time();
    ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.PRESSED); ghShots.kb.notify_keyval(t++, C.KEY_$1, C.KeyState.PRESSED);
    ghShots.kb.notify_keyval(t++, C.KEY_$1, C.KeyState.RELEASED); ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.RELEASED);
    return true; })()" >/dev/null
  sleep 0.6
}
focus() { # focus <js expression giving an actor>
  shell_eval "($1).grab_key_focus(), true" >/dev/null
  sleep 0.3
}
set_tab() { # set_tab mine|review
  shell_eval "$POPUP.setTab(\"$1\"), true" >/dev/null
  sleep 0.5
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

# ── The preferences window (a GTK client of the nested shell) ────────────────────────────────
A11Y="$ROOT/gnome/scripts/prefs-a11y.py"
PREFS_WINDOW='global.display.list_all_windows().find((w) => w.get_title() === "GitHub PR Watcher")'
prefs_gone() { [ "$(eval_value "Boolean($PREFS_WINDOW)")" = false ]; }
prefs_open() {
  # Right after a window closed, the Extensions app may still be quitting: try again.
  local tries=0
  until gnome-extensions prefs "$UUID"; do
    tries=$((tries + 1))
    [ "$tries" -lt 5 ] || return 1
    sleep 1
  done
  python3 "$A11Y" wait button "Check access|Проверить доступ" 30 || { python3 "$A11Y" dump >&2; return 1; }
  shell_eval "($PREFS_WINDOW).move_resize_frame(false, 280, 56, 720, 1180), true" >/dev/null
  sleep 1.5
}
prefs_close() {
  shell_eval "($PREFS_WINDOW).delete(global.get_current_time()), true" >/dev/null
  wait_for 10 prefs_gone
  sleep 0.5
}
# Clicks a widget of the window: AT-SPI says where it is in the window (GTK 4 offers no actions
# or focus over AT-SPI), the shell's virtual pointer clicks there.
prefs_click() { # prefs_click <role> <name>
  local where x y w h
  where=$(python3 "$A11Y" where "$1" "$2")
  read -r x y w h <<<"$where"
  shell_eval "(() => { const r = ($PREFS_WINDOW).get_frame_rect(), C = imports.gi.Clutter;
    let t = imports.gi.GLib.get_monotonic_time();
    ghShots.ptr.notify_absolute_motion(t++, r.x + $x + $w / 2, r.y + $y + $h / 2);
    ghShots.ptr.notify_button(t++, C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
    ghShots.ptr.notify_button(t++, C.BUTTON_PRIMARY, C.ButtonState.RELEASED); return true; })()" >/dev/null
  sleep 0.6
}
# Shows a page of the window: a click on its tab in the view switcher.
prefs_page() { # prefs_page <page title>
  local width where x y w h
  width=$(eval_value "($PREFS_WINDOW).get_frame_rect().width")
  where=$(python3 "$A11Y" tab "$1" "$width")
  read -r x y w h <<<"$where"
  shell_eval "(() => { const r = ($PREFS_WINDOW).get_frame_rect(), C = imports.gi.Clutter;
    let t = imports.gi.GLib.get_monotonic_time();
    ghShots.ptr.notify_absolute_motion(t++, r.x + $x + $w / 2, r.y + $y + $h / 2);
    ghShots.ptr.notify_button(t++, C.BUTTON_PRIMARY, C.ButtonState.PRESSED);
    ghShots.ptr.notify_button(t++, C.BUTTON_PRIMARY, C.ButtonState.RELEASED); return true; })()" >/dev/null
  sleep 0.8
}
# Scrolls the page under the pointer at the window's left edge (not over a list).
prefs_scroll() { # prefs_scroll up|down <ticks>
  local dir=DOWN
  [ "$1" = up ] && dir=UP
  shell_eval "(() => { const r = ($PREFS_WINDOW).get_frame_rect(), C = imports.gi.Clutter;
    let t = imports.gi.GLib.get_monotonic_time();
    ghShots.ptr.notify_absolute_motion(t++, r.x + 24, r.y + r.height / 2);
    for (let i = 0; i < $2; i++) ghShots.ptr.notify_discrete_scroll(t++, C.ScrollDirection.$dir, C.ScrollSource.WHEEL);
    return true; })()" >/dev/null
  sleep 0.8
}
# The window with a margin of the desktop around it, as PNG.
prefs_shot() { # prefs_shot <name>
  local box x y w h
  box=$(eval_value "(() => { const r = ($PREFS_WINDOW).get_frame_rect();
    return [r.x - 16, r.y - 16, r.width + 32, r.height + 32].join(\" \"); })()")
  read -r x y w h <<<"$box"
  gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
    --method org.gnome.Shell.Screenshot.ScreenshotArea "$x" "$y" "$w" "$h" false "$SHOTS/$1.png" >/dev/null
  echo "  $SHOTS/$1.png"
}
# The approvals counter of the panel indicator: its number, or "hidden".
APPROVALS="(() => { const c = Main.panel.statusArea[\"$UUID\"]._counters.approvals;
  return c.box.visible ? c.label.text : \"hidden\"; })()"
# Saves with Ctrl+S and times how long the panel takes to show <expected> approvals.
save_and_time_panel() { # save_and_time_panel <expected: a number or hidden>
  local start elapsed
  shell_eval "(() => { const C = imports.gi.Clutter; let t = imports.gi.GLib.get_monotonic_time();
    ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.PRESSED); ghShots.kb.notify_keyval(t++, C.KEY_s, C.KeyState.PRESSED);
    ghShots.kb.notify_keyval(t++, C.KEY_s, C.KeyState.RELEASED); ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.RELEASED);
    return true; })()" >/dev/null
  start=$(date +%s%N)
  for _ in $(seq 250); do
    [ "$(eval_value "$APPROVALS")" = "$1" ] && break
    sleep 0.02
  done
  elapsed=$((($(date +%s%N) - start) / 1000000))
  if [ "$(eval_value "$APPROVALS")" != "$1" ]; then
    echo "  PANEL DID NOT FOLLOW the saved switch: approvals $(eval_value "$APPROVALS"), expected $1"
    return 1
  fi
  echo "  == the panel indicator followed the saved switch in ${elapsed} ms (approvals: $1)"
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

    # «На ревью»
    open_menu
    set_tab review
    shot "review-$variant"
    focus "$POPUP._sort.button"
    key Return
    shot "review-sort-open-$variant"
    click "$POPUP._status._text"
    shot "review-sort-folded-$variant"
    pointer_to "$(row rv:VirtoCommerce/vc-frontend#2490).actor"
    shot "review-hover-$variant"
    pointer_to "$(row rv:VirtoCommerce/vc-frontend#2490)._author"
    shot "review-author-$variant"
    # The section headers sit below the scrolled queue: the keyboard opens them.
    pointer_away
    focus "$(row section:waiting).actor"
    key Return
    focus "$(row section:hidden).actor"
    key Return
    key End
    shot "review-sections-$variant"
    key Home
    click "$(row rv:VirtoCommerce/vc-platform#2967)._hide"
    pointer_away
    shot "review-toast-$variant"
    ctrl_key z
    shot "review-undone-$variant"
    focus "$(row rv:VirtoCommerce/vc-frontend#2493).actor"
    key Right 4
    key Return
    shot "review-keyboard-hide-$variant"
    ctrl_key z
    click "$(row rv:VirtoCommerce/vc-frontend#2490)._author"
    pointer_to "$POPUP._toast.actor"
    shot "review-author-hidden-$variant"
    click "$POPUP._toast.button"
    pointer_away
    focus "$POPUP._entry"
    type_text "olegoid"
    shot "review-search-$variant"
    key Escape
    # A keyboard hide on a row at the bottom edge of the scrolled list: the next row takes the
    # focus and scrolls up above the toast (the list makes room under its last row).
    focus "$(row rv:VirtoCommerce/vc-frontend#2490).actor"
    key Down 7
    key Right 4
    key Return
    sleep 0.5
    shot "review-toast-bottom-$variant"
    ctrl_key z
    key Home
    shell_eval "(() => { const p = $POPUP; for (const k of Object.keys(p._data.reviewState.queue)) p._reviewUi.overrides.set(k, true);
      p._render(); return true; })()" >/dev/null
    sleep 0.5
    shot "review-done-$variant"
    shell_eval "(() => { const p = $POPUP; p._reviewUi.overrides.clear(); p._render(); return true; })()" >/dev/null
    # Back as it was for the next style: sections closed, «Мои PR» open.
    focus "$(row section:waiting).actor"
    key Left
    focus "$(row section:hidden).actor"
    key Left
    set_tab mine
    close_menu
  done
elif [ "$SCENARIO" = setup ]; then
  for variant in dark light; do
    style "$variant"
    open_menu
    shot "setup-$variant"
    set_tab review
    shot "review-setup-$variant"
    set_tab mine
    close_menu
  done
elif [ "$SCENARIO" = keyring ]; then
  for variant in dark light; do
    style "$variant"
    open_menu
    shot "keyring-$variant"
    set_tab review
    shot "review-keyring-$variant"
    set_tab mine
    close_menu
  done
elif [ "$SCENARIO" = prefs ]; then
  # No token (the cursor waits in its field), the fixture settings. Only «Check access» goes to
  # the network, and it fails either way (no network, or GitHub refusing the fake token).
  for variant in dark light; do
    style "$variant"
    prefs_open
    prefs_shot "prefs-general-$variant"
    prefs_click switch "New approvals"
    prefs_shot "prefs-unsaved-$variant"
    if [ "$variant" = dark ]; then save_and_time_panel hidden; else save_and_time_panel 3; fi
    sleep 0.3
    prefs_shot "prefs-saved-$variant"
    prefs_click "password text" "Personal access token"
    type_text "github_pat_devkit_not_a_real_token"
    prefs_click button "Check access"
    python3 "$A11Y" wait label "GitHub*|Network*|Unavailable*|Everything*" 40 || true
    prefs_click "list item" "How to create a token"
    sleep 0.5
    prefs_shot "prefs-check-$variant"
    if [ "$variant" = light ]; then
      # Русский, saved (the typed token cleared first): the window follows at once.
      prefs_click "password text" "Personal access token"
      shell_eval "(() => { const C = imports.gi.Clutter; let t = imports.gi.GLib.get_monotonic_time();
        ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.PRESSED); ghShots.kb.notify_keyval(t++, C.KEY_a, C.KeyState.PRESSED);
        ghShots.kb.notify_keyval(t++, C.KEY_a, C.KeyState.RELEASED); ghShots.kb.notify_keyval(t++, C.KEY_Control_L, C.KeyState.RELEASED);
        return true; })()" >/dev/null
      key BackSpace
      prefs_click "combo box" "Язык / Language"
      key Down
      key Return
      ctrl_key s
      sleep 1
      prefs_shot "prefs-russian-$variant"
    fi
    prefs_close
  done
elif [ "$SCENARIO" = prefs-token ]; then
  style light
  prefs_open
  prefs_click "password text" "Personal access token"
  type_text "github_pat_devkit_keyring_check"
  ctrl_key s
  sleep 1.5
  prefs_shot "prefs-token-saved-light"
  echo "  == keyring and settings.json after saving the token:"
  python3 - "$STORAGE/settings.json" <<'PY'
import json, sys
import gi
gi.require_version("Secret", "1")
from gi.repository import Secret
schema = Secret.Schema.new("org.gnome.shell.extensions.gh-pr-watcher", Secret.SchemaFlags.NONE,
                           {"account": Secret.SchemaAttributeType.STRING})
service = Secret.Service.get_sync(Secret.ServiceFlags.LOAD_COLLECTIONS, None)
items = service.search_sync(schema, {"account": "github"}, Secret.SearchFlags.ALL | Secret.SearchFlags.LOAD_SECRETS, None)
for item in items:
    print(f"     keyring item {item.get_label()!r}: {item.get_secret().get_text()!r}")
settings = json.load(open(sys.argv[1]))
text = open(sys.argv[1]).read()
print(f"     settings.json token: {settings['token']!r}, tokenRev: {settings.get('tokenRev')!r}, "
      f"token text in the file: {'github_pat_devkit_keyring_check' in text}")
if not items or items[0].get_secret().get_text() != "github_pat_devkit_keyring_check" or "github_pat_" in text:
    sys.exit("  TOKEN NOT WHERE IT BELONGS")
PY
  prefs_close
  prefs_open
  prefs_shot "prefs-token-reopened-light"
  prefs_close
elif [ "$SCENARIO" = prefs-backup ]; then
  BACKUP_FILE="$GH_PR_WATCHER_DEV_BACKUP_FILE"
  # settings.json, the keyring and the ui files after an import: where the token and the popup
  # state ended up.
  prove_import() {
    python3 - "$STORAGE" "$DATA/ui" "$TMP/chrome-backup.json" "$XDG_DATA_HOME/gnome-shell/extensions/$UUID/metadata.json" <<'PY'
import json, os, sys
import gi
gi.require_version("Secret", "1")
from gi.repository import Secret
storage_dir, ui_dir, backup_path, metadata_path = sys.argv[1:]
settings_path = f"{storage_dir}/settings.json"
version = json.load(open(metadata_path))["version-name"]
backup = json.load(open(backup_path))
token = backup["storage"]["settings"]["token"]
schema = Secret.Schema.new("org.gnome.shell.extensions.gh-pr-watcher", Secret.SchemaFlags.NONE,
                           {"account": Secret.SchemaAttributeType.STRING})
service = Secret.Service.get_sync(Secret.ServiceFlags.LOAD_COLLECTIONS, None)
items = service.search_sync(schema, {"account": "github"}, Secret.SearchFlags.ALL | Secret.SearchFlags.LOAD_SECRETS, None)
keyring = items[0].get_secret().get_text() if items else None
text = open(settings_path).read()
settings = json.loads(text)
ui = {name[:-5]: json.load(open(f"{ui_dir}/{name}")) for name in sorted(os.listdir(ui_dir)) if name.endswith(".json")}
print(f"     settings.json: token {settings['token']!r}, repos {len(settings['repos'])}, approvals switch {settings['gnome']['panel']['approvals']}, token text in the file: {token in text}")
print(f"     keyring: {keyring!r}")
print(f"     ui files: {ui}")
ok = (settings["token"] == "" and token not in text and keyring == token and settings["gnome"]["panel"]["approvals"] is False
      and all(ui.get(k) == v for k, v in backup["localStorage"].items()) and ui.get("gnomeInstalledVersion") == version)
if not ok:
    sys.exit("  IMPORT DID NOT LAND WHERE IT BELONGS")
print("     == token in the keyring only; settings.json token empty; ui files = the file's localStorage + the install marker kept")
# The imported token replaced another one: the shell must not have taken it for a new account and
# reset the data that came with it (the settings and the state reach it as one change).
load = lambda key: json.load(open(f"{storage_dir}/{key}.json"))
state, ignored = load("state"), load("reviewIgnored")
print(f"     state PRs {len(state['prs'])} (file {len(backup['storage']['state']['prs'])}), hidden PRs {len(ignored)} (file {len(backup['storage']['reviewIgnored'])})")
if sorted(state["prs"]) != sorted(backup["storage"]["state"]["prs"]) or ignored != backup["storage"]["reviewIgnored"]:
    sys.exit("  THE SHELL RESET THE IMPORTED STATE")
print("     == imported state and hidden PRs kept after the token change")
PY
  }
  # What an export wrote: the token (or not), and the keys the file must carry.
  prove_export() { # prove_export <token expected: yes|no>
    python3 - "$BACKUP_FILE" "$1" <<'PY'
import json, os, stat, sys
path, expected = sys.argv[1:]
backup = json.load(open(path))
token = backup["storage"]["settings"]["token"]
print(f"     {os.path.basename(path)}: app {backup['app']!r} v{backup['version']}, token {token!r}, storage keys {sorted(backup['storage'])}, "
      f"localStorage {backup['localStorage']}, mode {oct(stat.S_IMODE(os.stat(path).st_mode))}")
if (expected == "yes") != bool(token) or "tokenRev" in backup["storage"]["settings"]:
    sys.exit("  EXPORT HOLDS THE WRONG TOKEN")
PY
  }
  for variant in dark light; do
    style "$variant"
    cp "$TMP/chrome-backup.json" "$BACKUP_FILE"
    prefs_open
    prefs_shot "prefs-backup-$variant"
    prefs_click button "Import…"
    sleep 0.6
    prefs_shot "prefs-backup-confirm-$variant"
    if [ "$variant" = dark ]; then
      prefs_click button "Import"
      sleep 3 # the shell's reaction to the new token: a reset would come within this
      prefs_shot "prefs-backup-imported-$variant"
      echo "  == after the import ($variant):"
      prove_import
      # The running menu took the imported ui keys (the file's popupTab) without a restart.
      if [ "$(eval_value "$POPUP._tab")" = review ]; then
        echo "  == the menu followed the imported tab (review)"
      else
        echo "  MENU DID NOT FOLLOW the import: tab $(eval_value "$POPUP._tab")"
        exit 1
      fi
      # «Open settings» for another page while the window is open switches its page.
      shell_eval "Main.extensionManager.lookup(\"$UUID\").stateObj._session.parts.platform.open.settings(\"review\"), true" >/dev/null
      if python3 "$A11Y" wait "page tab" "Review" 5 selected; then
        echo "  == the open window switched to the page the shell asked for (Review)"
        # The shell brings the open window forward instead of asking for a second one, which
        # GNOME Shell refuses with an unhandled "Already showing a prefs dialog".
        if grep -q "Unhandled promise rejection" "$LOG"; then
          echo "  OPEN SETTINGS ASKED FOR A SECOND WINDOW"
          grep -n -A4 "Unhandled promise rejection" "$LOG"
          exit 1
        fi
      else
        echo "  OPEN WINDOW DID NOT SWITCH to Review"
        python3 "$A11Y" dump >&2
        exit 1
      fi
      prefs_page "General"
      if [ "$(eval_value "$APPROVALS")" = hidden ]; then
        echo "  == the panel indicator followed the imported settings (approvals counter hidden)"
      else
        echo "  PANEL DID NOT FOLLOW the import: approvals $(eval_value "$APPROVALS")"
        exit 1
      fi
      prefs_click switch "Include the token"
      prefs_click button "Export…"
      sleep 1
      echo "  == export with the token:"
      prove_export yes
      prefs_shot "prefs-backup-exported-token-$variant"
      prefs_click switch "Include the token"
      prefs_click button "Export…"
      sleep 1
      echo "  == export without the token:"
      prove_export no
    else
      # Cancelling leaves everything as it is; then a file that is not a backup.
      prefs_click button "Cancel"
      sleep 0.5
      prefs_shot "prefs-backup-cancelled-$variant"
      echo '{"hello": "world"}' > "$BACKUP_FILE"
      prefs_click button "Import…"
      sleep 0.8
      prefs_shot "prefs-backup-error-$variant"
      printf 'not json at all' > "$BACKUP_FILE"
      prefs_click button "Import…"
      sleep 0.8
      prefs_shot "prefs-backup-error-json-$variant"
    fi
    prefs_close
  done
elif [ "$SCENARIO" = prefs-repos ]; then
  # The menu shows the fixture lists (fresh state, a fake token in the shell only, as in main).
  fresh
  shell_eval "imports.gi.GLib.setenv(\"GH_PR_WATCHER_DEV_TOKEN\", \"devkit-shots-not-a-token\", true)" >/dev/null
  for variant in dark light; do
    style "$variant"
    prefs_open
    # My PRs without a token: the hint, then a typed exact name added with Enter.
    prefs_page "My PRs"
    prefs_shot "prefs-mine-notoken-$variant"
    prefs_click entry "Repositories"
    type_text "acme/new-tool"
    prefs_shot "prefs-mine-manual-$variant"
    key Return
    prefs_shot "prefs-mine-added-$variant"
    key Escape
    # A token typed and committed (Enter): the suggestions come (from the canned answers).
    prefs_page "General"
    prefs_click "password text" "Personal access token"
    type_text "github_pat_devkit_not_a_real_token"
    key Return
    prefs_page "My PRs"
    sleep 1
    prefs_shot "prefs-mine-suggestions-$variant"
    prefs_click entry "Repositories"
    type_text "vc-"
    sleep 1.5
    prefs_shot "prefs-mine-search-$variant"
    key Down
    key Down
    prefs_shot "prefs-mine-keyboard-$variant"
    key Return
    prefs_shot "prefs-mine-keyboard-added-$variant"
    # Review: its picker, then approvals (an owner/* refused, an exact repo added and set).
    prefs_page "Review"
    sleep 0.5
    prefs_shot "prefs-review-$variant"
    prefs_scroll down 10
    prefs_shot "prefs-review-lower-$variant"
    prefs_click text "Add a repository manually"
    type_text "acme/*"
    key Return
    prefs_shot "prefs-approvals-error-$variant"
    key BackSpace 6
    type_text "acme/api"
    key Return
    key Up
    key Up
    prefs_shot "prefs-approvals-$variant"
    # Claude: the prompts, one emptied (its default shows dimmed), a folder added.
    prefs_page "Claude"
    prefs_shot "prefs-claude-$variant"
    prefs_click text "Prompt for a re-review"
    ctrl_key a
    key BackSpace
    prefs_shot "prefs-claude-default-$variant"
    prefs_click text "Add a repository manually"
    type_text "acme/tools"
    key Return
    # ~/ becomes the home folder on Enter; the fixture's own ~ path stays marked until committed.
    type_text "~/src/tools"
    key Return
    prefs_shot "prefs-folders-$variant"
    prefs_close
  done

  # ── End to end (dark) ───────────────────────────────────────────────────────────────────
  style dark
  HIDDEN_PR="VirtoCommerce/vc-platform#2955"
  in_review_queue() { # the menu's «На ревью» shows the PR as a queue row: true or false
    open_menu
    set_tab review
    eval_value "Boolean($(row "rv:$HIDDEN_PR"))"
    set_tab mine
    close_menu
  }
  ignored_keys() { python3 -c "import json,sys; print(sorted(json.load(open(sys.argv[1]))))" "$STORAGE/reviewIgnored.json"; }
  prefs_open
  prefs_page "Review"
  prefs_scroll down 10
  echo "  == before Unhide: reviewIgnored $(ignored_keys), in the menu's review queue: $(in_review_queue)"
  prefs_click button "Unhide"
  sleep 1.5
  echo "  == after Unhide:  reviewIgnored $(ignored_keys), in the menu's review queue: $(in_review_queue)"
  [ "$(in_review_queue)" = true ] || { echo "  UNHIDE DID NOT BRING THE PR BACK"; exit 1; }
  prefs_shot "prefs-hidden-unhidden-dark"
  # Hidden again from outside (the shell's D-Bus service, as the menu does): the list follows live.
  gdbus call --session --dest org.gnome.Shell.Extensions.GhPrWatcher --object-path /org/gnome/Shell/Extensions/GhPrWatcher \
    --method org.gnome.Shell.Extensions.GhPrWatcher.Send "{\"type\":\"ignore\",\"key\":\"$HIDDEN_PR\"}" >/dev/null
  python3 "$A11Y" wait button "Unhide" 10
  echo "  == hidden again over D-Bus: reviewIgnored $(ignored_keys); the preferences list shows it again"
  prefs_shot "prefs-hidden-live-dark"
  # The shell is off: Unhide says so inline.
  gnome-extensions disable "$UUID"
  wait_for 10 bash -c "! gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.NameHasOwner org.gnome.Shell.Extensions.GhPrWatcher | grep -q true"
  prefs_click button "Unhide"
  python3 "$A11Y" wait label "GitHub PR Watcher is not running*" 10
  prefs_shot "prefs-hidden-offline-dark"
  gnome-extensions enable "$UUID"
  wait_for 30 has_name org.gnome.Shell.Extensions.GhPrWatcher
  sleep 3
  # A review repository added and saved: the shell's next poll asks GitHub about it. The shell's
  # fetch (fetch.js, devkit build: GH_PR_WATCHER_DEV_FETCH) records the request bodies (and
  # answers 401) from here on.
  shell_eval "globalThis.ghShotsBodies = []; globalThis.GH_PR_WATCHER_DEV_FETCH = async (url, init) => { ghShotsBodies.push(String(init?.body ?? \"\"));
    return { status: 401, ok: false, headers: { get: () => null }, json: async () => ({}), text: async () => \"\" }; }; true" >/dev/null
  prefs_scroll up 20
  prefs_click entry "Repositories to review"
  type_text "VirtoCommerce/vc-module-x-api"
  key Return
  key Escape
  prefs_page "Claude"
  prefs_click text "Prompt for your own PR"
  ctrl_key a
  type_text "Own PR {url}"
  # ~/x typed and saved with Ctrl+S without leaving the row, and the fixture's untouched
  # ~/projects/vc-frontend: both are stored as absolute paths.
  prefs_click text "VirtoCommerce/vc-platform"
  type_text "~/x"
  ctrl_key s
  sleep 1
  prefs_shot "prefs-saved-claude-dark"
  for _ in $(seq 50); do
    [ "$(eval_value "ghShotsBodies.some((b) => b.includes(\"repo:VirtoCommerce/vc-module-x-api\"))")" = true ] && break
    sleep 0.3
  done
  python3 - "$STORAGE/settings.json" <<'PY'
import json, sys
s = json.load(open(sys.argv[1]))
import os
folders = s["claude"]["folders"]
print(f"  == settings.json: review.repos {s['review']['repos']}, claude.ownPrompt {s['claude']['ownPrompt']!r}, folders {folders}")
if ("VirtoCommerce/vc-module-x-api" not in s["review"]["repos"] or s["claude"]["ownPrompt"] != "Own PR {url}"
        or folders.get("VirtoCommerce/vc-frontend") != os.path.expanduser("~/projects/vc-frontend")
        or folders.get("VirtoCommerce/vc-platform") != os.path.expanduser("~/x")):
    sys.exit("  THE SAVED SETTINGS ARE NOT IN settings.json")
PY
  POLLED=$(eval_value "ghShotsBodies.filter((b) => b.includes(\"repo:VirtoCommerce/vc-module-x-api\")).length")
  echo "  == the shell's requests after the save: $(eval_value "ghShotsBodies.length"), asking about VirtoCommerce/vc-module-x-api: $POLLED"
  [ "${POLLED:-0}" -ge 1 ] || { echo "  THE SHELL'S POLL DID NOT USE THE NEW REVIEW REPOSITORY"; exit 1; }
  prefs_close
  # Reopened: what was saved is there.
  prefs_open
  prefs_page "Review"
  prefs_shot "prefs-reopened-review-dark"
  prefs_page "Claude"
  prefs_shot "prefs-reopened-claude-dark"
  # GitHub refuses the token: the picker says why.
  prefs_page "General"
  prefs_click "password text" "Personal access token"
  type_text "github_pat_devkit_fail"
  key Return
  prefs_page "My PRs"
  sleep 1
  prefs_shot "prefs-mine-loadfailed-dark"
  # Русский, saved: these pages follow at once (titles, hints, tags, statuses, default prompts).
  prefs_page "General"
  prefs_click "combo box" "Язык / Language"
  key Down
  key Return
  ctrl_key s
  sleep 1.5
  prefs_page "Мои PR"
  prefs_shot "prefs-mine-russian-dark"
  prefs_page "Ревью"
  prefs_shot "prefs-review-russian-dark"
  prefs_page "Claude"
  prefs_shot "prefs-claude-russian-dark"
  prefs_close
else # prefs-keyring
  for variant in dark light; do
    style "$variant"
    prefs_open
    prefs_shot "prefs-keyring-$variant"
    prefs_click "password text" "Personal access token"
    type_text "github_pat_devkit_not_a_real_token"
    ctrl_key s
    sleep 1
    prefs_shot "prefs-keyring-save-$variant"
    prefs_close
  done
fi

kill $SHELL_PID
wait $SHELL_PID 2>/dev/null || true
echo "== $SCENARIO: shell log lines about the extension or JS errors"
grep -n -i -E "gh-pr-watcher|GhPrWatcher|JS ERROR|JS WARNING|Extension .* had error|Exception" "$LOG" || echo "(none)"

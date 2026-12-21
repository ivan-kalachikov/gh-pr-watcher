# GitHub PR Watcher for GNOME Shell

The same tool as the Chrome extension, in the GNOME top bar. Next to the icon are counters for unread comments, new approvals and PRs waiting for your review. A click opens a menu with the same two lists as the Chrome popup. Notifications arrive as GNOME notifications, and the settings live in the standard extension preferences window.

It runs alongside the Chrome extension and does not replace it. The two keep separate settings, token and state; the [migration](#moving-your-settings-from-chrome) is a file you export from one and import into the other.

## Requirements

- GNOME Shell 50 (Wayland). Older versions are not supported.
- Node 22, to build.
- A GNOME keyring (or another Secret Service), for the token. A normal GNOME session has one.

## Install

```bash
npm ci
npm run gnome:install
```

`gnome:install` builds the extension into `.output/gnome/gh-pr-watcher@ivan-kalachikov.github.io/` and copies it to `~/.local/share/gnome-shell/extensions/`.

On Wayland the shell loads a new or changed extension only at login. Log out and back in, then enable it:

```bash
gnome-extensions enable gh-pr-watcher@ivan-kalachikov.github.io
```

You can also turn it on in the Extensions app. On the first enable the preferences open: paste a token, pick repositories, save. Later you open them from the menu (the gear button), from the Extensions app, or with `gnome-extensions prefs gh-pr-watcher@ivan-kalachikov.github.io`.

To update, run `npm run gnome:install` again and log out and back in.

### A zip instead

```bash
npm run gnome:pack
gnome-extensions install --force .output/gh-pr-watcher@ivan-kalachikov.github.io.shell-extension.zip
```

Then log out and back in and enable it as above.

### Uninstall

```bash
gnome-extensions uninstall gh-pr-watcher@ivan-kalachikov.github.io
rm -r ~/.local/share/gh-pr-watcher-gnome   # settings, state, hidden PRs, menu state
```

The token stays in the keyring until you remove it: in Passwords and Keys (Seahorse) it is "GitHub PR Watcher token", or run `secret-tool clear xdg:schema org.gnome.shell.extensions.gh-pr-watcher account github` (from `libsecret-tools`).

## Token

The token is the same kind as for Chrome: see [Token](../README.md#token) in the main README. Paste it on the General page of the preferences and save.

It is kept in the GNOME keyring, never in a file: the item "GitHub PR Watcher token" (schema `org.gnome.shell.extensions.gh-pr-watcher`, attribute `account` = `github`). It is sent only to `api.github.com`.

The login keyring is normally unlocked when you log in. When it is locked or missing, the icon turns red with a "!", and the menu says that the token cannot be read; the lists below show what was last checked. The extension never asks you to unlock the keyring from the background; the preferences do when you open them. Unlock it (for example in Passwords and Keys) and click "Check now" in the menu. The other settings are saved even when the keyring refuses the token.

## Moving your settings from Chrome

1. In the Chrome extension's settings, under "Move settings", turn on "Include the token" if you want to move it too, and click "Export…".
2. In the GNOME preferences, General page, "Move settings", click "Import…" and pick the file.
3. Delete the file: it holds your token.

The import brings the token (into the keyring), repositories, notifications, prompts, hidden PRs, read marks and the menu state (tab, sorts, open groups); the running menu picks them up at once. A file without a token keeps the token you already have. The theme setting comes along but is not used: GNOME Shell styles its own menu. Export works the same way in the other direction.

## Screen lock

GNOME Shell turns extensions off while the screen is locked and back on when you unlock it. The extension's notifications are cleared from the notification list when that happens. The counters, the lists, read marks and hidden PRs are kept, and the next check after unlocking reports anything new.

## Top bar counters

Three counters sit next to the icon: unread comments on your PRs, new approvals on your PRs, and PRs to review. A counter at zero is hidden. Turn each one on or off on the General page, under "Top bar". The icon turns red in the same cases as the Chrome badge (a change request or a failed CI among the unread events, or a problem with the token or settings), with a "!" when something needs fixing. Hover it for the details.

## Where things are

- Settings and state: `~/.local/share/gh-pr-watcher-gnome/storage/<key>.json`.
- Menu state (the Chrome popup's `localStorage`): `~/.local/share/gh-pr-watcher-gnome/ui/<key>.json`.
- Token: the GNOME keyring.

The preferences talk to the running extension over D-Bus (`org.gnome.Shell.Extensions.GhPrWatcher`) for actions like "Unhide". It accepts only actions that change the extension's own state; it never opens links for other programs.

## Development

```bash
npm run gnome:build        # release build → .output/gnome/<uuid>/
npm run gnome:test         # release build, then the gjs smoke tests in gnome/test/*.gjs.js
npm run gnome:devkit -- --fixtures   # nested GNOME Shell window with sample data
```

`npm test` and `npm run typecheck` cover the shared code and the pure GNOME modules (`test/gnome-*.test.js`). `gnome:test` needs `gjs`; `fetch.gjs.js` makes a real request to `api.github.com`.

The code: `gnome/src/extension.js` (shell process: platform adapter, panel indicator, menu in `popup/`, notifications, D-Bus), `gnome/src/prefs.js` (preferences process, pages in `prefs/`). Both use the shared background core in `core/` and the logic and texts in `lib/` and `locales/`. `vue-i18n` is replaced by a small shim. The few web globals GJS lacks (`fetch`, `URL`, `URLSearchParams`, `structuredClone`) come from `prelude.js` and `fetch.js`: the build injects them as imports wherever the code uses them, so nothing is added to the `globalThis` GNOME Shell shares with other extensions.

### The nested shell

`gnome/scripts/devkit.sh` (also `npm run gnome:devkit -- <flags>`) runs the extension in a nested GNOME Shell that never touches your session: a private D-Bus session and temporary XDG directories, so its settings, storage, keyring and extensions folder are throwaway. It builds first.

| Flag | What it does |
|---|---|
| (none) | A nested shell in a window on your desktop (`gnome-shell --devkit`, needs `mutter-dev-bin` / `mutter-devkit`). A fresh install: the preferences open on enable. |
| `--fixtures` | Seed the storage from `gnome/test/fixtures/storage/` (PRs, a review queue, hidden PRs). |
| `--token-from-gh` | Use `gh auth token` as the token, held in an environment variable of the nested session only. Real data from GitHub. |
| `--check` | Headless: wait for the extension, read the panel indicator, open the menu, call the D-Bus service, open the preferences, toggle disable/enable four times (the last one disabled in the moment the menu opens), then check the logs. Exits non-zero on a problem, including any JS error in the shell or the preferences. |
| `--shots <dir>` | Headless screenshots of the menu and the preferences (dark and light) into `<dir>`, with the checks each scenario makes. Implies `--fixtures`. |
| `--only "<names>"` | With `--shots`: only these scenarios (`main setup keyring prefs prefs-keyring prefs-token prefs-backup prefs-repos`, see `devkit-shots.sh`). |
| `--release` | Run the release build instead of the devkit build (not with `--token-from-gh` or `--shots`). |
| `--keep` | Keep the temporary directory with the logs. |

The headless modes need `gnome-shell --headless` (GNOME 50) and, for the preferences, `python3-gi` with AT-SPI. The keyring scenarios start a throwaway `gnome-keyring-daemon`.

Run `gnome/scripts/devkit.sh --fixtures --check` after a change to the shell side. To add screenshots, add a scenario to `devkit-shots.sh` (the helpers are described at the top of it).

### Release and devkit builds

The devkit uses its own build (`npm run gnome:build:devkit` → `.output/gnome-devkit/<uuid>/`), in which a few environment variables stand in for what a headless session cannot do: `GH_PR_WATCHER_DEV_TOKEN` (the token instead of the keyring), `GH_PR_WATCHER_DEV_BACKUP_FILE` (a path instead of the file chooser) and `GH_PR_WATCHER_DEV_GRAPHQL` (canned GitHub answers for the preferences). They sit behind the build-time flag `__GH_PR_WATCHER_DEV__`. `gnome:build`, `gnome:install` and `gnome:pack` make release builds, where the flag is false and that code is removed: `grep -r GH_PR_WATCHER_DEV .output/gnome` finds nothing.

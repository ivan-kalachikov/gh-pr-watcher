# GNOME Shell extension: design

Date: 2026-12-21. Target: GNOME Shell 50 (Wayland), GJS 1.88. Repository: `gh-pr-watcher` (Chrome MV3 extension on Vue 3 + WXT, logic in `lib/`, browser APIs behind `platform/index.ts`).

## Why

The user wants the same tool on the GNOME desktop: see what changed on their PRs and the review queue without opening Chrome. The GNOME extension runs **alongside** the Chrome extension and does not replace it.

## Goals

1. A separate folder in the repository (`gnome/`) with a GNOME Shell extension, built and installed by its own commands. The Chrome build and its behaviour stay unchanged.
2. **Panel status.** An icon in the top panel, and next to it counters for three categories:
   - new comments on my PRs;
   - new approvals on my PRs;
   - review requests (the "На ревью" queue).

   Each counter can be turned on or off in settings. (My call: all three on by default, a zero counter is not shown.)
3. **Click on the icon.** A drop-down menu with the same content as the Chrome popup (full list in "Feature parity" below): the "Мои PR" and "На ревью" tabs, search, sorts, rows with statuses, row actions, sections, undo, empty states and errors.
4. **Settings.** Everything the Chrome settings page has (four sections: General, My PRs, Review, Claude), in the standard GNOME extension preferences window (libadwaita).
5. **Notifications and background polling** behave as in Chrome, using GNOME notifications.

## Non-goals

- Sharing data with the Chrome extension at runtime. Settings, token, state and hidden PRs are separate. Migration goes through the existing export/import file: the GNOME settings import a file exported from Chrome.
- Publishing on extensions.gnome.org (packaging with `gnome-extensions pack` is enough).
- GNOME versions older than 50.
- The theme setting (light/dark): GNOME Shell styles its own UI. The setting is not shown in GNOME; if it comes from an imported file it is ignored.

## Anti-goals

- Changing the Chrome extension's behaviour or breaking its tests for the sake of the port.
- A second copy of the logic. Polling, diff, ranking, search, view models, texts in 10 languages and the Claude link come from the shared `lib/` and `locales/`. Only the UI and the platform adapter are new.
- A menu that freezes the shell. Network calls, file I/O and the keyring are only asynchronous; nothing blocking runs in the GNOME Shell process.

## Architecture

### Shared code

1. **Background core.** Move the logic of `entrypoints/background.ts` (poll, pollMine, pollReview, notifications, badge, message handlers, serialization) into a shared module `core/background.ts`, `createBackground(platform, { language })`. `entrypoints/background.ts` becomes a thin wrapper: `defineBackground(() => createBackground(platform, …))`. Chrome behaviour does not change; its existing tests must pass.
   - The global `navigator.language` in the core is replaced by a parameter or a `platform` method (Chrome passes `navigator.language`, GNOME passes the first value of `GLib.get_language_names()`).
2. **i18n.** `lib/i18n.js` uses only `createI18n` and `i18n.global.t/locale` from `vue-i18n`. For the GNOME build, `vue-i18n` is replaced by an alias to a small shim with the same subset of the API: `{name}` interpolation and `a | b | c` plural forms by `Intl.PluralRules` categories, behaving like vue-i18n for every key used by the core and the GNOME UI. `locales/index.js` (`import.meta.glob`) is handled by the bundler (Vite), see "Build".
   - Strings that Vue renders with component interpolation (`<I18nT>` with slots: tokenCard, claudeSettings) are shown in GNOME as plain text with the slots filled with strings, or as text plus a separate link button. New strings live only in the locale files, translated into all 10 languages.
3. **Popup and settings view models** (`lib/mine-view.js`, `lib/review-view.js`, `lib/popup-ui.js`, `lib/options-view.js`, `lib/search.js`, `lib/mine-sort.js`, `lib/repos.js`, `lib/backup.js`) are used as is. Their `localStorage` parameters are injected (GNOME provides an object with `getItem/setItem/key/length/clear` on top of its storage). `structuredClone` is either present in GJS 1.88 or provided by a polyfill in the GNOME build.

### Platform adapter `gnome/platform.js`

Implements `Platform` from `platform/index.ts` for the GNOME Shell process.

- **storage.local**: one JSON file per key in `$XDG_DATA_HOME/gh-pr-watcher-gnome/storage/<key>.json`, written atomically (`replace_contents` to a temporary file, then rename), with an in-process cache. `onChanged` fires for writes from this process and, through `Gio.FileMonitor`, for writes from the preferences process.
- **Token** (my call): kept in the GNOME keyring via libsecret (`Secret`, schema `org.gnome.shell.extensions.gh-pr-watcher`, attribute `account=github`), not in the file. The adapter strips `settings.token` into the keyring on write and adds it back on read, so `lib/` and the core keep seeing `settings.token`. Export with "include the token" reads it from the keyring.
- **storage.session**: in memory.
- **timer**: `GLib.timeout_add_seconds`. `ensure` keeps a running timer with the same period; first firing after one period.
- **notifications**: `MessageTray.Source` (title "GitHub PR Watcher", the extension icon) and `MessageTray.Notification`; `activated` → `onClicked(id)`; `destroy` → `onClosed(id)`.
- **open.url / open.appLink**: `Gio.AppInfo.launch_default_for_uri_async` (works for `claude://` too, with no Chrome-style user-gesture limit). `active: false` is ignored: the browser decides where to open. **open.settings(section)**: opens the extension preferences on that page (`Extension.openPreferences()`; the page is passed through the storage key `optionsTab`, which the preferences read on start).
- **indicator**: the panel indicator (below) instead of the Chrome badge. `setBadge`/`setTitle` from the core update the error state and the tooltip; the counters are computed from storage.
- **lifecycle**: `onInstalled` fires on the first `enable()` after install or a version change (version stored in the key `gnomeInstalledVersion`); `onStartup` on every `enable()`.
- **messaging**: inside the shell process, a direct call to the core's message handler. The preferences process calls the same messages over D-Bus: the extension exports `org.gnome.Shell.Extensions.GhPrWatcher` with a method `Send(s json) → s json`. Prefs use it for `unignore`, `unignoreAll`, `unhideAuthor`, `refresh` and the like, so every state write still goes through the core's serialization.
- **clipboard**: `St.Clipboard`.

### Panel indicator `gnome/indicator.js`

- `PanelMenu.Button` in the right part of the panel: the extension icon (symbolic) and up to three labels with an icon and a number: comments, approvals, review requests. They are computed from `state.prs[].unread` (sums of `comments` and `approvals`) and `reviewTabCount` (`lib/review-view.js`), which already excludes hidden PRs, hidden authors and approved PRs according to the settings.
- New settings in `settings.gnome.panel = { comments: true, approvals: true, reviews: true }` (only GNOME reads them; `withDefaults` keeps the key without breaking Chrome).
- Errors: the icon turns red, with a "!" mark, in the same cases as the Chrome badge (`badgeFor`); the tooltip is `badgeFor(...).title`. The icon is also red when there is a change request or failed CI among the unread events (parity with the red badge).

### Drop-down menu `gnome/popup/*`

A `PopupMenu` section with St widgets, about 560×600 px, with a scroll area for the list. It is rebuilt from the same view models as Vue and refreshes on `storage.onChanged`, keeping the scroll position (per tab), open sections and focus.

Feature parity (from the current Chrome version):

- **Header:** two tabs with counters ("Мои PR": unread; "На ревью": the queue; match counts while searching; keyboard ←/→/Home/End), buttons "mark all read" (Мои PR, unread > 0), "refresh" (with a spinner while it runs), "settings".
- **Auto-refresh** when the menu opens (`autoRefreshDue`).
- **Search** shared by both tabs, with the semantics of `lib/search.js`; "/" or any printable character focuses it, Esc clears it; while searching, sections and collapsed repositories are open, "nothing found" has a clear button.
- **Status line:** error with an "open settings" link on the right page, or "checked … · login · every N min" with the API remaining in the tooltip; the sort picker on the right of the status line (Мои PR: need/updated/newest/oldest; На ревью: need/oldest/newest/unreviewed/smallest).
- **Мои PR:** repository groups (collapsible, with summary pills, failing CI and PR counts), quiet repositories at the bottom, rows (icon, title, meta, unread pills, review and CI icons; unread highlighted, drafts dimmed), click opens the PR and marks it read and closes the menu (Ctrl+click: does not close), row actions: mark read, copy link, open in Claude (own prompt). Optimistic read marks.
- **На ревью:** ranking and dividers "Enough approvals" and "Changes requested", rows (title, size, review status, unanswered threads, CI, repo and number, author as a "hide author" button, re-review tag, waiting time with colour), row actions: copy link, open in Claude (review/rereview prompt), hide; sections "Waiting for author" and "Hidden" (hidden authors and PRs, "Unhide", "Unhide all"); toast "Hidden · Undo" for 5 s with a pause on hover and Ctrl+Z; keyboard focus moves to the next row.
- **Empty and error states** with the same texts and buttons.
- Popup UI state (tab, sorts, collapsed repositories, open sections) is persisted through the injected `localStorage` substitute, with the same keys.

### Preferences `gnome/prefs.js`

`ExtensionPreferences.fillPreferencesWindow`: four `Adw.PreferencesPage`s, one per Chrome tab (General, My PRs, Review, Claude), with the "!" mark replaced by a page subtitle or a banner when setup is needed. The page from `optionsTab` opens first.

- **General:** token (`Adw.PasswordEntryRow`), "Check access" with the per-repository result list, "how to create a token" with a link to `TOKEN_URL`, language, interval, the new **Panel** group (three switches), export/import (`Gtk.FileDialog`, "include the token" checkbox, confirmation before import). Theme is not shown.
- **My PRs:** repository picker (selected chips, search with 350 ms debounce, suggestions from `fetchRepoSuggestions` and GitHub search, wildcard `owner/*`, manual `owner/name`, tags, keyboard navigation), notification checkboxes, "ignore bots".
- **Review:** picker (`fetchReviewRepoSuggestions`), "include team requests", "show approved", approvals per repository (1–10), review notifications, hidden PRs ("Unhide", "Unhide all" over D-Bus).
- **Claude:** three prompts (multi-line `Gtk.TextView`; empty means the language default), placeholder hint, folders per repository.
- **Save:** an explicit "Save" button with an "unsaved changes / saved" indicator and the same normalization (`settingsForm`/`formSettings`) as in Chrome. The preferences write `settings` straight into storage (the file plus the keyring); the shell sees the change through `FileMonitor` and reacts as Chrome does (token change → reset, interval change → reschedule, poll).
- HTTP in the preferences process: the same Soup-based `fetchImpl` as in the shell.

### HTTP

`gnome/fetch.js`: a `fetch`-compatible function on top of `Soup.Session` (Soup 3): POST with JSON, returns `{ status, ok, headers.get(), json() }`, everything `lib/github.js` uses. One session per process, timeout 30 s, user agent `gh-pr-watcher-gnome`.

### Build and install

- `gnome/vite.config.ts`: Vite library build (ES modules, `target` matching SpiderMonkey in GJS 1.88), entry points `extension.js` and `prefs.js`, aliases `vue-i18n` → shim; `gi://*` and `resource://*` are external. Output: `.output/gnome/<uuid>/` with `metadata.json`, `extension.js`, `prefs.js`, `stylesheet.css`, icons.
- `metadata.json`: `uuid` `gh-pr-watcher@ivan-kalachikov.github.io` (my call), `shell-version: ["50"]`, name and description.
- npm scripts: `gnome:build`, `gnome:install` (copies into `~/.local/share/gnome-shell/extensions/<uuid>`), `gnome:pack` (`gnome-extensions pack`). The GNOME README describes installing and enabling (re-login on Wayland, `gnome-extensions enable`).
- Tests: new pure modules (counters, `localStorage` substitute, i18n shim, fetch adapter's response shape) are tested with Vitest; the shared core is tested with a fake `platform`. Shell UI is checked by hand in a nested GNOME Shell session (`gnome-shell --devkit`, if available) or in the user's own session.

## Answered after the builder check

- **Missing globals in GJS 1.88** (checked: `structuredClone`, `URL`, `URLSearchParams`, `AbortController` are absent; `Intl.PluralRules`, `TextDecoder`, `setTimeout` exist). The GNOME build has a shared prelude, imported first by `extension.js` and `prefs.js`, with small polyfills for everything `lib/` and the core use (at least `structuredClone`, `URLSearchParams`, `URL`). This is a build part of the GNOME folder only; Chrome code does not change.
- **The `localStorage` substitute** is backed by per-key files in a separate subdirectory `$XDG_DATA_HOME/gh-pr-watcher-gnome/ui/`, with the same atomic writes. Both processes share it (`optionsTab` set by the menu is read by the preferences). Backup export/import covers it as `localStorage`, as in Chrome.
- **Import without a token** keeps the current token in the keyring (the Chrome precedent, `importPlan`).
- **Token in the preferences process**: the lookup is asynchronous; when it fails (keyring locked, no secret service) the window shows an inline error and does not block. "Check access" and suggestions then report that the token is unavailable.
- **Keyring unavailable**: the token is never written to a file. The shell shows the error in the status line and in the panel tooltip (an `auth`-kind error, red icon with "!").
- **`core/` extraction**: the GNOME build imports `core/*.ts` and `lib/*` through Vite (with its own config and aliases). The Chrome build and `tsconfig` keep working; if a separate tsconfig for `core/` is needed, it is fine.

## My calls (the user can change them)

1. All three panel counters on by default; a zero counter is not shown.
2. Token in the GNOME keyring (libsecret) rather than in the file.
3. Settings and state are separate from Chrome; migration only through export/import.
4. The theme setting is not shown in GNOME.
5. The red icon and "!" follow the Chrome badge rules.
6. UUID `gh-pr-watcher@ivan-kalachikov.github.io`, support only for GNOME 50.
7. Prefs talk to the shell over D-Bus for actions; settings are written straight into storage.
8. The background core is moved out of `entrypoints/background.ts` into a shared module.

## Left to the builder

- Exact St layout and CSS in `stylesheet.css` (following GNOME menu styles, light and dark).
- How to render the sort picker inside the menu (submenu or a button with its own small menu).
- Splitting `gnome/popup/` into modules.
- Whether the i18n shim is enough for every message format in the locale files, or a different strategy is needed (for example a generic vue-i18n build without Vue).

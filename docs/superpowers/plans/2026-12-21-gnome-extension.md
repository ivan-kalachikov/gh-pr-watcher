# GNOME Shell Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A native GNOME Shell 50 extension in `gnome/` with the same features as the Chrome extension (panel counters, a two-tab menu, preferences, notifications), sharing `lib/`, `locales/` and the background core.

**Architecture:** The background logic moves from `entrypoints/background.ts` into `core/background.ts`, which takes a `Platform`. The GNOME build (Vite library mode) bundles `core/`, `lib/`, `locales/` with a `vue-i18n` shim and GJS polyfills into `extension.js` and `prefs.js`. GNOME-specific code is a `Platform` adapter on Gio/Soup/libsecret/MessageTray, a panel indicator, an St menu, and libadwaita preferences.

**Tech Stack:** GJS 1.88 (SpiderMonkey), GNOME Shell 50 (St, PanelMenu, PopupMenu, MessageTray), GTK 4 + libadwaita (prefs), Soup 3, libsecret (`Secret-1`), Gio; Vite 8 library build; Vitest 5 for pure modules; `gjs -m` scripts for GI-bound smoke tests; `gnome-shell --devkit` for UI checks.

**Spec:** `docs/superpowers/specs/2026-12-21-gnome-extension-design.md`

## Global Constraints

- Chrome extension behaviour, build (`npm run build`) and tests (`npm test`, `npm run typecheck`) stay green after every task.
- GNOME Shell `["50"]` only; UUID `gh-pr-watcher@ivan-kalachikov.github.io`.
- No new npm runtime dependencies. Build-time only: none beyond Vite already present.
- Nothing blocking in the shell process: Gio/Soup/Secret calls are async (`*_async` + Promise wrappers).
- Token is never written to disk by the GNOME build; it lives in libsecret (schema `org.gnome.shell.extensions.gh-pr-watcher`, attribute `account` = `"github"`).
- Storage: `$XDG_DATA_HOME/gh-pr-watcher-gnome/storage/<key>.json` (storage.local) and `$XDG_DATA_HOME/gh-pr-watcher-gnome/ui/<key>.json` (localStorage substitute); atomic writes (temp file + rename via `replace_contents_async`).
- D-Bus name/path/interface: `org.gnome.Shell.Extensions.GhPrWatcher`, `/org/gnome/Shell/Extensions/GhPrWatcher`, method `Send(s json) → (s json)`.
- Panel counters setting: `settings.gnome.panel = { comments: true, approvals: true, reviews: true }` (defaults); a zero counter is hidden.
- Every new UI string is added to all 10 locales (`ru en uk de es fr pt pl zh-CN ja`) in the matching area file; `test/i18n.test.js` key/placeholder parity must stay green.
- The theme setting is not shown in GNOME; imported `theme` values are kept but unused.
- `disable()` must undo everything `enable()` did (timers, file monitors, D-Bus export, MessageTray source, indicator, signal handlers) — GNOME review rule.

## Review Focus

1. Keyring locked or no secret service → the shell shows an `auth` error (red "!" icon, tooltip, status line) and prefs show an inline error; no crash, no token on disk. Test: Task 5 (`secret-store` behaviour with a failing backend) and manual check in Task 12.
2. Preferences save settings while the shell is mid-poll → settings change is picked up (FileMonitor), state writes by the shell never overwrite `settings`. Test: Task 4 (`file-store` change events from an external write).
3. Disable/enable the extension several times → no duplicate timers, notifications or D-Bus exports; no errors in the journal. Test: Task 6 lifecycle test with the fake shell objects + manual check in Task 12.
4. GitHub unreachable or slow when the shell starts → the menu opens instantly with the last state and an error in the status line; nothing freezes. Test: Task 5 (`soup-fetch` timeout → rejection with a network error) + manual in Task 12.
5. Import of a Chrome backup with the token → token lands in the keyring, the file copy of `settings` has `token: ""`, popup/ui keys restored. Test: Task 10 (`importBackup` with a fake secret store).

---

### Task 1: Shared background core

**Files:**
- Create: `core/background.ts`
- Modify: `entrypoints/background.ts` (becomes a wrapper)
- Create: `test/fixtures/fake-platform.ts`
- Test: `test/core-background.test.ts`

**Interfaces:**
- Produces: `startBackground(platform: Platform, options: { browserLanguage: () => string | undefined }): { poll(): Promise<void>; handle(msg: unknown): Promise<unknown> | undefined }`. It registers every listener that `main()` registers today (lifecycle, timer, storage, notifications, messaging) and returns `poll`/`handle` for direct calls. `navigator.language` is replaced by `options.browserLanguage()`.
- Produces: `createFakePlatform(): Platform & { fire: { installed(): Promise<void>; startup(): Promise<void>; timer(name: string): void; notificationClick(id: string): Promise<void> }, opened: { urls: string[]; appLinks: string[]; settings: (string | undefined)[] }, badge: { text: string; color: string; title: string }, notifications: { id: string; title: string; message: string }[] }` with in-memory `storage.local`/`session` that fire `onChanged`.

- [ ] **Step 1: Write failing tests** in `test/core-background.test.ts` using the fake platform and a stubbed `fetch` that must not be called:
  - `test("refresh without a token writes setup errors to both halves")`: `handle({type:"refresh"})` resolves `{ok:true}`; `state.lastError` equals `setupError("token")`, `reviewState.lastError` equals `setupError("token")`.
  - `test("install without a token opens the settings")`: `fire.installed()` → `opened.settings` equals `[undefined]`.
  - `test("unknown message type is not handled")`: `handle({type:"nope"})` is `undefined`.
  - `test("openClaude rejects non-claude links")`: `await handle({type:"openClaude", url:"https://x"})` → `{ok:false}` and `opened.appLinks` empty; with `"claude://code/new?q=a"` → `{ok:true}` and one app link.
  - `test("markRead clears unread for one key and updates the badge")`: seed `state.prs` with one unread PR; after `handle({type:"markRead", key})` its `unread` totals 0 and `badge.text === ""`.
- [ ] **Step 2:** `npx vitest run test/core-background.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Move the body of `entrypoints/background.ts` into `core/background.ts` unchanged except: `platform` comes from the parameter; `navigator.language` → `options.browserLanguage()`; `main()`'s registrations happen inside `startBackground`. `entrypoints/background.ts` becomes `export default defineBackground({ type: "module", main() { startBackground(platform, { browserLanguage: () => navigator.language }); } });`.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build` → all green.
- [ ] **Step 5:** Commit `refactor: move the background logic into a shared core`.

---

### Task 2: vue-i18n shim for the GNOME build

**Files:**
- Create: `gnome/src/shims/vue-i18n.js`
- Test: `test/gnome-i18n-shim.test.js`

**Interfaces:**
- Produces: `createI18n({ locale, fallbackLocale, messages, pluralRules })` returning `{ global: { t(key, params?, n?): string, locale: { value: string } } }` — the subset `lib/i18n.js` uses. Message syntax: `{name}` interpolation, literal `{'x'}`, `|`-separated plural forms chosen by `pluralRules[locale](n, choicesLength)` (same contract as vue-i18n), `{n}`/`{count}` set from `n`; missing key → fallback locale → the key itself.

- [ ] **Step 1: Write the parity test**: for every language in `SUPPORTED` and every leaf key in `messages[lang]`, compare shim output with real `vue-i18n` (`createI18n` from the package) for `t(key, params)` and, for plural keys (containing `|`), `t(key, params, n)` with `n ∈ {0, 1, 2, 5, 21}`. `params` = every placeholder of the message mapped to `"X"`. Assert equal strings.
- [ ] **Step 2:** `npx vitest run test/gnome-i18n-shim.test.js` → FAIL.
- [ ] **Step 3:** Implement the shim. Messages that vue-i18n compiles with linked messages (`@:`) or modifiers, if any exist in the locale files, must also match — the parity test is the authority.
- [ ] **Step 4:** test → PASS; `npm test` green.
- [ ] **Step 5:** Commit `feat(gnome): vue-i18n shim for the GNOME build`.

---

### Task 3: GJS prelude (polyfills)

**Files:**
- Create: `gnome/src/prelude.js`
- Test: `test/gnome-prelude.test.js`, `gnome/test/prelude.gjs.js`

**Interfaces:**
- Produces: `prelude.js` exports `installPolyfills(target = globalThis)` and the classes/functions it installs only when missing: `structuredClone` (JSON round-trip; Dates → ISO strings is acceptable, throws on functions), `URLSearchParams` (constructor from object/string/iterable, `toString`, `get`, `set`, `append`, `has`, iteration — what `lib/options-view.js` and `lib/repos.js` use), `URL` (`href`, `protocol`, `host`, `pathname`, `searchParams`, `toString`). Importing the module calls `installPolyfills()`.

- [ ] **Step 1:** Vitest test comparing polyfill classes (imported directly, not installed) with Node's built-ins on: `new URLSearchParams({name:"PR Watcher", expires_in:"366"}).toString()`, `TOKEN_URL`-shaped construction, `new URL("https://github.com/o/r/pull/1").pathname`, `structuredClone({a:[1,{b:2}]})` deep-equal and not same reference.
- [ ] **Step 2:** `gnome/test/prelude.gjs.js`: imports `prelude.js`, then imports `lib/options-view.js` and prints `TOKEN_URL`; run with `gjs -m gnome/test/prelude.gjs.js` → prints a `https://github.com/settings/personal-access-tokens/new?…` URL, exit 0.
- [ ] **Step 3:** Implement; both checks pass; `npm test` green.
- [ ] **Step 4:** Commit `feat(gnome): polyfills for globals GJS lacks`.

---

### Task 4: Storage — file store and localStorage substitute

**Files:**
- Create: `gnome/src/store-core.js` (pure), `gnome/src/gio-files.js` (Gio backend), `gnome/src/ui-storage.js` (pure)
- Test: `test/gnome-store-core.test.js`, `test/gnome-ui-storage.test.js`, `gnome/test/files.gjs.js`

**Interfaces:**
- Produces: `createStore(backend): KeyValueStore & { dispose(): void }` where `backend = { read(key): Promise<string|null>, write(key, text): Promise<void>, remove(key): Promise<void>, list(): Promise<string[]>, watch(onExternal: (key: string) => void): () => void }`. In-memory cache; `get(null)` reads all keys from `list()`; `set` updates cache, writes, fires `onChanged` with `{oldValue,newValue}`; external change (`watch`) re-reads the key and fires `onChanged` only if the JSON differs; writes from this process do not fire twice.
- Produces: `createGioBackend(dir: string)` in `gio-files.js` (async Gio, atomic `replace_contents_async`, `Gio.FileMonitor` on the directory, file name = `encodeURIComponent(key) + ".json"`).
- Produces: `createUiStorage(sync: { load(): Record<string,string>, save(key, value|null): void })` → object with `getItem`, `setItem`, `removeItem`, `key(i)`, `length`, `clear()` (the `localStorage` surface `lib/backup.js` and the view modules use). GNOME wires `sync` to the `ui/` directory with a cache loaded at startup.

- [ ] **Step 1:** Vitest tests with an in-memory fake backend:
  - `test("set fires onChanged with old and new values")`.
  - `test("external write fires onChanged once; identical rewrite fires nothing")`.
  - `test("own writes are not echoed by the watcher")`.
  - `test("get(null) returns every key")`.
  - `test("ui storage behaves like localStorage for backup")`: `replaceLocalStorage({a:"1"}, ui)` then `readLocalStorage(ui)` → `{a:"1"}`.
- [ ] **Step 2:** FAIL → implement `store-core.js`, `ui-storage.js` → PASS.
- [ ] **Step 3:** `gnome/test/files.gjs.js`: in a temp dir, store A writes `settings`, store B (second instance on the same dir) receives `onChanged` within 2 s; prints `ok`. Run `gjs -m gnome/test/files.gjs.js` → `ok`.
- [ ] **Step 4:** Commit `feat(gnome): file-backed storage with change events`.

---

### Task 5: Network and secrets

**Files:**
- Create: `gnome/src/soup-fetch.js`, `gnome/src/secret-store.js`, `gnome/src/token-settings.js` (pure)
- Test: `test/gnome-token-settings.test.js`, `gnome/test/fetch.gjs.js`

**Interfaces:**
- Produces: `createSoupFetch({ timeoutSec = 30, userAgent = "gh-pr-watcher-gnome" } = {})` → `fetch(url, { method, headers, body }) => Promise<{ status, ok, headers: { get(name) }, json(): Promise<any>, text(): Promise<string> }>`; network failure or timeout rejects with `TypeError` (as browser fetch does, so `lib/github.js` maps it to its network error).
- Produces: `createSecretStore()` → `{ get(): Promise<string>, set(token: string): Promise<void>, clear(): Promise<void> }` on libsecret (schema/attribute from Global Constraints, label "GitHub PR Watcher token"); rejects with `Error` whose `kind = "auth"` when the service is unavailable or locked and unlock is refused.
- Produces: `withTokenStore(store: KeyValueStore, secrets): KeyValueStore` (pure, in `token-settings.js`): on `get` of `settings` (or `null`) injects `settings.token` from `secrets.get()` (empty string if it rejects, and records the error in `lastSecretError`); on `set` with `settings` writes `token` to secrets (`clear()` when empty) and stores `token: ""`; passes everything else through. Exposes `lastSecretError(): Error | null`.

- [ ] **Step 1:** Vitest tests for `withTokenStore` with fake store and fake secrets:
  - `test("token is stripped on write and restored on read")`.
  - `test("empty token clears the secret")`.
  - `test("a failing keyring yields an empty token and records the error, never writes the token to the store")`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** `gnome/test/fetch.gjs.js`: `createSoupFetch()` POSTs `{"query":"query { rateLimit { limit } }"}` to `https://api.github.com/graphql` without a token → `status === 401`; then with `timeoutSec: 1` to `https://10.255.255.1/` → rejects with `TypeError`. Run `gjs -m gnome/test/fetch.gjs.js` → prints `ok`.
- [ ] **Step 4:** Commit `feat(gnome): Soup fetch and keyring token`.

---

### Task 6: Build, platform adapter, panel indicator, D-Bus

**Files:**
- Create: `gnome/vite.config.ts`, `gnome/metadata.json`, `gnome/stylesheet.css`, `gnome/icons/` (symbolic SVG of `components/AppIcon` "pr"), `gnome/src/extension.js`, `gnome/src/platform.js`, `gnome/src/notifications.js`, `gnome/src/dbus.js`, `gnome/src/indicator.js`, `gnome/src/counters.js` (pure), `gnome/scripts/install.sh`
- Modify: `package.json` (scripts `gnome:build`, `gnome:install`, `gnome:pack`, `gnome:test`), `lib/settings.js` (`gnome.panel` defaults in `DEFAULT_SETTINGS`/`withDefaults`), `.gitignore` if needed
- Test: `test/gnome-counters.test.js`, `test/settings-format.test.js` (or the existing settings test file) for `gnome.panel`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: `panelCounters({ settings, state, reviewState, ignored, hiddenAuthors }) → { comments: number, approvals: number, reviews: number, alert: boolean }` (`comments`/`approvals` = sums of `state.prs[].unread`; `reviews` = `reviewTabCount(...)`; `alert` = any unread change request or CI failure). Hidden counters are a view concern (indicator checks `settings.gnome.panel`).
- Produces: `createGnomePlatform({ extension, storeDir, uiDir, onOpenMenu? }) → { platform: Platform, ui: UiStorage, dispose(): Promise<void> }` implementing every `Platform` member per the spec; `open.settings(section)` writes `optionsTab` to `ui` then calls `extension.openPreferences()`.
- Produces: `exportService(handler: (msg) => Promise<unknown>|undefined) → () => void` (D-Bus `Send`; replies `JSON.stringify(result ?? {ok:false,error:"unhandled"})`).
- Produces: `class PrIndicator extends PanelMenu.Button` with `update(counters, settings, badge: {text,color,title})`; menu content is added in Task 7.
- `extension.js`: `enable()` imports prelude, builds the platform, calls `startBackground(platform, { browserLanguage: () => GLib.get_language_names()[0] })`, fires `onInstalled` when `ui` key `gnomeInstalledVersion` differs from `metadata.version`, else `onStartup`; creates the indicator and refreshes counters on `storage.onChanged`. `disable()` disposes everything.
- `npm run gnome:build` → `.output/gnome/gh-pr-watcher@ivan-kalachikov.github.io/{metadata.json,extension.js,prefs.js,stylesheet.css,icons/}`; `gnome:install` copies it to `~/.local/share/gnome-shell/extensions/<uuid>`; `gnome:pack` runs `gnome-extensions pack`; `gnome:test` runs every `gnome/test/*.gjs.js` with `gjs -m` against the built modules.

- [ ] **Step 1:** Vitest: `test("panel counters sum unread comments and approvals and count the review queue")`, `test("alert when a change request or CI failure is unread")`, `test("gnome.panel defaults to all three counters on and merges partially")`.
- [ ] **Step 2:** FAIL → implement `counters.js` and the `lib/settings.js` defaults → PASS; `npm test` green.
- [ ] **Step 3:** Implement the build config, metadata, platform adapter, notifications (MessageTray Source/Notification; `activated` → `onClicked`, `destroy` → `onClosed`), D-Bus export, indicator (icon + three `St.Label`s with symbolic icons `chat-bubble`/check/`eye`-like from the theme or bundled; red style class `gh-pr-watcher-alert` and "!" when `badge.text === "!"`).
- [ ] **Step 4:** `npm run gnome:build && npm run gnome:test` → builds; gjs smoke tests print `ok`.
- [ ] **Step 5: Manual check in the nested shell:** `npm run gnome:install`, then `dbus-run-session gnome-shell --devkit` (with `XDG_DATA_HOME` pointing at a temp dir so the user's real data is untouched — `gnome/scripts/devkit.sh` sets it and copies the extension there), `gnome-extensions enable <uuid>` inside it. Expected: icon in the panel; with no token the icon is red with "!", tooltip says the token is missing; `gnome-extensions disable`/`enable` three times leaves no errors in `journalctl --user -b | grep gh-pr-watcher`.
- [ ] **Step 6:** Commit `feat(gnome): extension skeleton with panel counters`.

---

### Task 7: Menu — header, search, status line, «Мои PR»

**Files:**
- Create: `gnome/src/popup/menu.js`, `gnome/src/popup/header.js`, `gnome/src/popup/status.js`, `gnome/src/popup/mine-tab.js`, `gnome/src/popup/widgets.js` (pills, status icons, row action buttons, sort picker)
- Modify: `gnome/src/indicator.js` (menu content), `gnome/stylesheet.css`, locales (only if a GNOME-only string is needed)

**Interfaces:**
- Consumes: `mineView`, `filterMineView`, `statusLine`, `autoRefreshDue`, `errorSection`, `readTab/saveTab/readMineSort/saveMineSort/readCollapsed/saveCollapsed`, `ownClaudeLink`, `unreadPills`, `reviewStatus`, `ciStatus`, `repoSummary`, `prMeta` with `ui` storage from Task 6; messages via `startBackground(...).handle`.
- Produces: `buildMenu(indicator, ctx)` where `ctx = { platform, ui, handle, close() }`; `menu.refresh(data)` re-renders keeping per-tab scroll, open groups and focus. Exposes `menu.setTab(tab)` for Task 8.

- [ ] **Step 1:** Implement per the spec's "Feature parity" bullets for the header (tabs with counters and ←/→/Home/End, mark-all-read, refresh with spinner, settings), auto-refresh on open, search (shared, "/" and printable keys focus, Esc clears; forced-open groups while searching; "nothing found" + clear), status line (error + "open settings" on `errorSection`, otherwise checked/login/interval, API remaining in tooltip, sort picker on the right), «Мои PR» groups and rows with actions (mark read, copy link via `St.Clipboard`, open in Claude), click = open + mark read + close, Ctrl+click = open without closing, optimistic read marks.
- [ ] **Step 2:** `npm run gnome:build && npm run gnome:install`, nested shell with a test token (user provides it inside the nested shell's preferences, or a fixture storage dir seeded from `test/fixtures`): every bullet above checked by hand; screenshots of the open menu in light and dark shell themes saved to the scratchpad and listed in the task report.
- [ ] **Step 3:** Commit `feat(gnome): menu with search and the My PRs tab`.

---

### Task 8: Menu — «На ревью»

**Files:**
- Create: `gnome/src/popup/review-tab.js`, `gnome/src/popup/undo-toast.js`
- Modify: `gnome/src/popup/menu.js`, `gnome/stylesheet.css`

**Interfaces:**
- Consumes: `reviewView`, `filterReviewView`, `queueRows`, `reviewSide`, `queueMeta`, `waitingMeta`, `repoRef`, `hiddenHint`, `authorPrCount`, `effectiveIgnored`, `effectiveHiddenAuthors`, `reviewStatusSource`, `claudeLinkFor`, `readReviewUi/saveReviewUi`, `reviewSorts`.

- [ ] **Step 1:** Implement per the spec: dividers under "need", rows (title, size with tooltip, review status, unanswered threads, CI dot, repo/number, author button = hide author, re-review tag, wait chip colours), actions (copy link, Claude, hide), sections «Ждут автора» and «Скрытые» (hidden authors + PRs, Unhide, Unhide all when ≥ 2, not while searching), optimistic hide/unhide, undo toast 5 s with hover pause (≥ 1.5 s left on resume) and Ctrl+Z, keyboard focus to the next row, empty states.
- [ ] **Step 2:** Build, install, nested shell: every bullet checked by hand; screenshots as in Task 7.
- [ ] **Step 3:** Commit `feat(gnome): review tab in the menu`.

---

### Task 9: Preferences — window, General page

**Files:**
- Create: `gnome/src/prefs.js`, `gnome/src/prefs/general-page.js`, `gnome/src/prefs/form.js` (save bar + dirty state over `settingsForm/formSettings`), `gnome/src/prefs/dbus-client.js`
- Modify: locales (panel group strings in all 10 languages)

**Interfaces:**
- Consumes: Tasks 4–5 (store with `withTokenStore`), `settingsForm`, `formSettings`, `tabsToSetUp`, `accessCheckRepos`, `accessResults`, `accessSummary`, `TOKEN_URL`, `INTERVALS`, `LANGUAGE_SETTINGS`, `openingTab`, `readOptionsTab/saveOptionsTab`.
- Produces: `sendToShell(msg) → Promise<unknown>` (D-Bus client; rejects with a readable error when the extension is not running).

- [ ] **Step 1:** Implement the window with four pages in `OPTIONS_TABS` order, opening on `openingTab`, setup marks from `tabsToSetUp`; General page: token (`Adw.PasswordEntryRow`), check access (result list + summary), token help with link, language, interval, Panel group (three `Adw.SwitchRow`s bound to `form.gnome.panel`), save bar (Save button, unsaved/saved). Keyring errors show inline.
- [ ] **Step 2:** Build, install, nested shell: open preferences, save a token (appears in Seahorse under the label, not in `storage/settings.json`), check access works, toggling panel switches + Save changes the panel within a second.
- [ ] **Step 3:** Commit `feat(gnome): preferences window and general page`.

---

### Task 10: Preferences — backup export/import

**Files:**
- Create: `gnome/src/prefs/backup.js` (Gtk.FileDialog glue), `gnome/src/backup-io.js` (pure)
- Test: `test/gnome-backup-io.test.js`

**Interfaces:**
- Produces: `exportBackup({ store, ui, withToken, now }) → string` and `importBackup(text, { store, ui }) → Promise<void>` built on `buildBackup`, `parseBackup`, `importPlan`, `replaceLocalStorage` (store is the token-wrapped store from Task 5).

- [ ] **Step 1:** Vitest with fake store/secrets/ui:
  - `test("export without the token blanks it; with the token includes it")`.
  - `test("import of a Chrome backup moves the token into the keyring and restores ui keys")` (fixture: a backup with `storage.settings.token = "ghp_x"` and `localStorage.reviewSort = "oldest"` → secrets hold `"ghp_x"`, raw store `settings.token === ""`, `ui.getItem("reviewSort") === "oldest"`).
  - `test("import without a token keeps the current one")`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Wire the General page backup group (include-token switch, Export…, Import… with a confirmation `Adw.AlertDialog`); manual check in the nested shell with a file exported from the Chrome extension.
- [ ] **Step 4:** Commit `feat(gnome): export and import settings`.

---

### Task 11: Preferences — repository picker, My PRs, Review, Claude pages

**Files:**
- Create: `gnome/src/prefs/repo-picker.js`, `gnome/src/prefs/mine-page.js`, `gnome/src/prefs/review-page.js`, `gnome/src/prefs/claude-page.js`, `gnome/src/prefs/repo-rows.js` (approvals / folders rows)

**Interfaces:**
- Consumes: `buildSuggestions`, `buildRepoSearch`, `pickerItems`, `toggleRepo`, `repoItem`, `prCountTag` (lib/repos.js), `fetchRepoSuggestions`, `fetchReviewRepoSuggestions`, `searchRepositories`, `repoRows`, `setRepoValue`, `removeRepoValue`, `addRepoRow`, `hiddenPrRows`, `NOTIFY_KEYS`, `promptsIn`, `normalizeApprovals`; `sendToShell` for `unignore`/`unignoreAll`.

- [ ] **Step 1:** Repo picker: chips (removable), search entry with 350 ms debounce, suggestion list with tags (wildcard, PR counts, manual, archived, private), Add buttons, ↑/↓ and Enter adds the first row, all status texts. My PRs page: picker + notification switches + ignore bots. Review page: picker, include teams, show approved, approvals per repo (1–10 spin rows, add `owner/name`, exact-only error), review notifications, hidden PRs list (Unhide, Unhide all via D-Bus; hidden when empty). Claude page: three multi-line prompts (empty → language default), placeholder hint, folders per repo.
- [ ] **Step 2:** Build, install, nested shell: each page saved and re-opened keeps values; the menu reflects repo changes after a poll; Unhide in prefs brings a hidden PR back in the menu.
- [ ] **Step 3:** Commit `feat(gnome): repository and Claude preferences`.

---

### Task 12: README and end-to-end check

**Files:**
- Create: `gnome/README.md`
- Modify: `README.md` (short "GNOME Shell" section linking to `gnome/README.md`)

- [ ] **Step 1:** `gnome/README.md`: requirements (GNOME 50, Node 22), `npm ci && npm run gnome:build && npm run gnome:install`, enable (`gnome-extensions enable <uuid>`, re-login on Wayland), token in the keyring, migration from Chrome via export/import, nested-shell development (`gnome/scripts/devkit.sh`), `npm run gnome:test`.
- [ ] **Step 2:** End-to-end in the nested shell with the user's token: notifications for a new comment arrive and open the PR; Claude button opens `claude://` (Claude Desktop shows a prefilled session); keyring locked case (via `secret-tool lock`… or Seahorse) shows the auth error; GitHub unreachable (offline network namespace or wrong DNS for the nested session) shows a network error without freezing; disable/enable ×3 clean journal.
- [ ] **Step 3:** `npm test && npm run typecheck && npm run build && npm run gnome:build && npm run gnome:test` all green.
- [ ] **Step 4:** Commit `docs(gnome): install and development guide`.

# Move the extension to Vue 3 + WXT

## Why

The popup and the options page are built from HTML strings and re-rendered whole through `innerHTML` on every storage change. That has cost real bugs and workarounds: clicks lost when a re-render lands between press and release (now patched by deferring renders while a button is down), hand-written focus and scroll restoration after each render, an empty «cover» link stretched over each row so buttons can sit above it. The UI keeps growing (review tab, options page simplification and an English UI are next), and the owner writes Vue every day. A component framework with DOM diffing removes this whole class of problems and makes the next features cheaper. The English UI (`2026-12-04-i18n-design.md`) waits for this move and will then use `vue-i18n`.

## Goals

- Same extension, rebuilt on Vue 3 with WXT as the build tool: popup, options page and service worker.
- **Parity:** the user notices no change in look or behaviour, except that clicks never get lost. Everything below keeps working exactly as today:
  - Popup, «Мои PR»: repo groups in settings order with collapse state remembered, drafts last, the sort picker in the status line, unread marks, review and CI status icons, «Нет открытых PR» line, «mark all read», own-PR Claude link.
  - Popup, «На ревью»: two-line rows, right-side icons with tooltips, «ре-ревью» tooltip, hide-by-author button, hover actions (Claude, hide), dividers under «Нужнее всего», «Ждут автора» and «Скрытые» sections with «Вернуть» / «Вернуть все», the undo toast with its timer pausing on hover and Ctrl+Z, optimistic hides confirmed by the service worker, focus moving to the next row after a keyboard hide.
  - Popup, shared: tabs with arrow/Home/End keys, tab counters, status line with errors and the settings link, refresh button with spinner, auto-refresh on open when the last check is older than a minute, Ctrl/middle-click opens in the background, a plain click opens and closes the popup, light and dark themes.
  - Options: «Перенос настроек» (export with or without the token, import with confirmation), the «Скрытые PR» card with «Вернуть» / «Вернуть все» updating live from storage, token field with show/hide and the token link, both repo pickers (search, suggestions, chips, wildcards, «входит в», «моих из … PR» counts), notification checkboxes and interval, review checkboxes, «Сколько апрувов нужно» rows, Claude prompts and folder rows, «Сохранить» with the unsaved-changes message, «Проверить доступ».
  - Service worker: polling, notifications, badge, messages (`refresh`, `open`, `openReview`, `openClaude`, `markAllRead`, `hide`/`unhide`, `hideAuthor`/`unhideAuthor`, `unignoreAll`, …) — logic unchanged.
- **Data compatibility:** `chrome.storage.local` keys and shapes, and the popup's `localStorage` keys (`popupTab`, `mineSort`, `reviewSort`, `reviewSections`, the collapsed-groups key), stay as they are, so an existing install keeps its token, settings and UI state.
- **Tests:** every existing test keeps passing. The pure logic tests move to Vitest with minimal edits. Every fact a markup test checks today (what a row shows, in which order, which tooltip, which button exists) stays checked by an equivalent component test with `@vue/test-utils`; assertions about string-only details (attribute order, `esc`, `data-focus`/`data-action` attributes, the cover-link markup) go when the thing they test goes.
- **Visual parity check:** reference screenshots of both popup tabs (light and dark, with the «Скрытые» section open and a hover state) and of the options page are taken from the current build before any old file is removed, then compared by eye with the Vue build on the same live data. The headless browser for this is a local tool outside the project; it adds no project dependency.
- **The one-time switch keeps the data:** loading `.output/chrome-mv3` gives a new extension ID with empty storage, so the user exports a settings file from the current version («Перенос настроек → Экспорт…», commit `69b63de`) and imports it in the new one. The Vue options page keeps that card with the same file format (`lib/backup.js`), and the new service worker keeps `tokenChangeResets`, so an import does not wipe hidden PRs or unread state. The manifest gets a fixed `key`, so later folder moves keep the ID; README walks through export → load the new folder → import → remove the old one.
- **Install and dev flow:** `npm run build` produces `.output/chrome-mv3` to load unpacked; `npm run dev` gives auto-reload while editing; `npm run zip` makes the store zip. README explains the one-time switch from the repo root to `.output/chrome-mv3`.

- **Ready for a desktop app later:** a tray app for Ubuntu, Windows and macOS (most likely Tauri 2 with the same Vue UI) is a possible next step. This move does not build it, but keeps the way open: `lib/` and the Vue components never call `chrome.*` directly. Everything platform-specific goes through one `platform/` layer with a small interface — key-value storage with change events, a repeating timer, notifications, opening a URL, the unread badge, messaging between the background and the UI — and this project ships only its extension implementation.

## Non-goals

- English UI (next project), options page redesign, new features.
- Converting `lib/` to TypeScript.
- The desktop app itself, and a second `platform/` implementation.

## Anti-goals

- No visual change: same CSS, same class names, same spacing; screenshots before and after match.
- No new permissions, no new host permissions, no network calls besides `api.github.com`.
- No dependency beyond what the build and the UI need; no UI kit, no state library.

## Constraints

- Node 22, npm with a committed `package-lock.json`, exact dependency versions.
- Chrome MV3; the service worker stays an ES module.
- The token never leaves `chrome.storage.local` and `api.github.com`.

## Approaches

1. **WXT + Vue 3** (chosen): built for MV3 extensions; generates the manifest, handles the service worker, popup and options entrypoints, dev reload and zips.
2. Vite + `@crxjs/vite-plugin`: similar result, but the plugin has had long maintenance gaps and less MV3 tooling.
3. Plain Vite multi-page build with a hand-kept manifest: more glue code to own for no gain.

## Design

- **Layout (WXT):** `entrypoints/background.ts` (wraps today's `background.js` logic in `defineBackground`), `entrypoints/popup/` and `entrypoints/options/` (each `index.html`, `main.ts`, `App.vue`), `components/` for Vue components, `lib/` unchanged in place (plain JS, imported explicitly), `public/icons/`, `assets/` for `theme.css`, `popup.css`, `options.css`. WXT auto-imports are off; imports stay explicit.
- **Language:** TypeScript in `.vue` files and entrypoints (`<script setup lang="ts">`); `lib/` stays JavaScript (`allowJs`).
- **Platform layer:** `platform/index.ts` defines the interface and `platform/extension.ts` implements it with `chrome.*`. It covers everything the code uses today; the builder may add a slot when a call has no home, keeping the shape platform-neutral:
  - storage: persistent key-value (`local`) and per-session key-value (`session`), both with get/set/remove and a change event;
  - timer: create or keep the repeating poll timer (do not reset it when it already exists), clear it, an event when it fires;
  - notifications: show, clear, click and close events;
  - opening: a URL in a new tab (active or in the background), a custom-scheme URL such as `claude://` in the current tab, the settings page;
  - indicator: badge text and colour, tooltip title;
  - lifecycle: installed/updated and startup events;
  - messaging: send a message to the background and receive it. The service worker, the composables and the components use only this layer. Logic that today lives inside `background.js` and does not need a browser API moves to `lib/`.
- **State:** one small composable reads the needed `chrome.storage.local` keys, keeps them in reactive refs and updates them on `chrome.storage.onChanged`. Lists use `v-for` keyed by PR key, so rows keep their DOM nodes across updates; the deferred-render workaround, manual focus/scroll restore and the cover-link trick go away where Vue makes them unnecessary (a row can be a real link again if buttons are handled without nesting interactive elements inside it, or keep the cover pattern — builder's call, behaviour must match).
- **Pure view logic** in `popup-review.js` (`reviewView`, `reviewTabCount`, `effectiveIgnored`, `effectiveHiddenAuthors`, `readReviewUi`, `ownClaudeLink`, `reviewStatusSource`, …) and in `popup.js` (`groupByRepo`) moves to `lib/` as plain functions with their tests; components only render.
- **Styles:** today's CSS files are imported globally by each entrypoint, unchanged; components use the same class names.
- **Manifest:** from `wxt.config.ts`: name «GitHub PR Watcher», the current description, version `0.2.0`, the same permissions, host permissions, icons, `options_ui.open_in_tab`, `action.default_title`.
- **Tests:** Vitest runs everything (`npm test`); `node:assert` stays in the moved tests. Component tests use `@vue/test-utils` with `happy-dom` and a small `chrome.*` stub.
- **Cleanup:** old root files (`popup.*`, `options.*`, `repo-picker.js`, `background.js`, `theme.css`, root `manifest.json`, old `zip` script) are removed once the Vue version reaches parity.

## Left to the builder

- Component breakdown and names.
- Whether rows stay with the cover link or become real links.
- How the chrome stub for tests is shaped.

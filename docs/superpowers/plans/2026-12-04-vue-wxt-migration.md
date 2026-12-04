# Vue 3 + WXT Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The same extension rebuilt on Vue 3 + WXT, with every browser call behind a `platform/` layer.

**Architecture:** WXT entrypoints (`background`, `popup`, `options`) over the existing `lib/` (plain JS, unchanged in place); a `platform/` interface with one `chrome.*` implementation; Vue SFCs in TypeScript that only render state from composables; today's CSS imported globally.

**Tech Stack:** WXT, Vue 3, TypeScript (SFCs, entrypoints, `platform/`), Vitest + `@vue/test-utils` + `happy-dom`, npm with a committed lockfile, Node 22.

**Spec:** `docs/superpowers/specs/2026-12-04-vue-wxt-migration-design.md`

## Global Constraints

- No visual or behavioural change; same CSS files and class names; storage and `localStorage` keys unchanged.
- No new permissions or hosts. Manifest: name «GitHub PR Watcher», current description, version `0.2.0`, same permissions/host permissions/icons/`options_ui.open_in_tab`/`action.default_title`, plus a fixed `key`.
- Exact dependency versions; only WXT, `@wxt-dev/module-vue`, Vue, TypeScript, `vue-tsc`, Vitest, `@vue/test-utils`, `happy-dom` (and what they require).
- WXT auto-imports off; explicit imports.
- `lib/` and components never call `chrome.*`; only `platform/extension.ts` does.
- Old root files stay until Task 4 removes them, so the current extension keeps working from the repo root during the move.
- No code comments that narrate the move; no ticket numbers; do not commit (the main session commits after each task).

## Review Focus

- The service worker on first install with no settings: opens the options page, no errors.
- Import from a file exported by the old version (`lib/backup.js` format, version 1) restores everything and keeps hidden PRs (the `tokenChangeResets` rule).
- A storage update while the mouse button is down never loses the click (Vue keeps nodes; no deferred-render hack needed).
- `claude://` links open in the current tab; GitHub links open active on click and in the background on Ctrl/middle click.
- Dark theme: every component renders with the theme variables, no hard-coded colours.

---

### Task 1: Scaffold, platform layer, service worker

**Files:**
- Create: `package.json` scripts (`dev`, `build`, `zip`, `test`, `typecheck`), `package-lock.json`, `wxt.config.ts`, `tsconfig.json`, `vitest.config.ts`, `platform/index.ts`, `platform/extension.ts`, `entrypoints/background.ts`, `public/icons/*` (moved), placeholder `entrypoints/popup/` and `entrypoints/options/` that load the old pages' logic only if needed for the build to pass (or minimal stubs), `.gitignore` entries (`.output/`, `.wxt/`, `node_modules/`)
- Modify: tests from `node:test` to Vitest (`import { test } from "vitest"`; keep `node:assert`)

**Interfaces:**
- Produces: `platform` object per the spec's platform section; `entrypoints/background.ts` = today's `background.js` behaviour through `platform`, with pure parts moved to `lib/` where they need no browser API.

- [ ] `npm test` runs the whole existing suite under Vitest, green.
- [ ] `npm run build` produces `.output/chrome-mv3` whose manifest matches the constraints; the service worker loads in Chromium with no errors, polls, sets the badge, shows notifications (checked by the main session).

### Task 2: Popup in Vue

**Files:** `entrypoints/popup/{index.html,main.ts,App.vue}`, `components/popup/*`, `composables/*`, pure view logic moved from `popup.js` / `popup-review.js` into `lib/` with its tests, component tests replacing the markup assertions.

- [ ] Every popup behaviour in the spec's parity list; component tests green; `npm run typecheck` clean.

### Task 3: Options page in Vue

**Files:** `entrypoints/options/{index.html,main.ts,App.vue}`, `components/options/*` (repo picker, repo rows, cards), component tests.

- [ ] Every options behaviour in the parity list, including «Перенос настроек» with the existing file format; tests green; typecheck clean.

### Task 4: Cleanup and docs

- [ ] Remove old root files (`popup.*`, `options.*`, `popup-review.js`, `repo-picker.js`, `background.js`, `theme.css`, `manifest.json`, the old `zip` script); README: install from `.output/chrome-mv3`, dev flow, the export → load → import switch.
- [ ] Visual parity check against reference screenshots taken before Task 2 (main session).

Tasks run one after another: Task 2 and Task 3 share `composables/`, `platform/` and `lib/`.

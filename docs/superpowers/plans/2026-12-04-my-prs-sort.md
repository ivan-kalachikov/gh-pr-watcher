# «Мои PR» sort Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drafts last in every repo group of «Мои PR», plus a remembered sort picker in the status line.

**Architecture:** A pure sort module in `lib/` replaces the fixed comparator in `popup.js`; the popup renders a `.sort` picker (same control as «На ревью») on the right of `#status` and stores the choice in `localStorage`.

**Tech Stack:** Chrome MV3 extension, plain ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-my-prs-sort-design.md`

## Global Constraints

- Sort ids and labels: `need` «Нужнее всего» (default), `updated` «Недавно обновлённые», `newest` «Новые», `oldest` «Старые».
- `localStorage` key: `mineSort`; unknown or missing → `need`.
- No new GitHub fields; no change to «На ревью» or the options page.

## Review Focus

- A PR without `ci` or with `ci.state: null` (no checks yet) sorts as "no failure", not as a crash.
- `localStorage` throwing (storage disabled) falls back to `need` and the picker still renders.
- An error status line shows no picker.
- A group of only drafts keeps the chosen order among them.
- Equal keys (same `updatedAt`) give a stable order by PR key.

---

### Task 1: Sort module

**Files:**
- Create: `lib/mine-sort.js`
- Test: `test/mine-sort.test.js`

**Interfaces:**
- Produces: `MINE_SORTS: Array<[id, label]>`, `isMineSort(v): boolean`, `sortMine(prs: PR[], sort: string): PR[]` (new array). `need` tiers: unread (`unreadTotal(pr.unread) > 0`) → needs action (`reviewDecision === "CHANGES_REQUESTED"` or `ci.state` in `FAILURE`/`ERROR`) → rest; inside a tier `updatedAt` desc. Drafts after non-drafts under every sort. Final tie-break: `key`.

- [ ] **Step 1: Tests** — `drafts go last under every sort`, `need: unread, then changes requested or red CI, then the rest`, `updated/newest/oldest order`, `missing ci and unknown sort fall back safely`, `isMineSort`.
- [ ] **Step 2: Run** `node --test test/mine-sort.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** `lib/mine-sort.js`.
- [ ] **Step 4: Run** `node --test test/*.test.js` → all pass.

### Task 2: Picker in the status line

**Files:**
- Modify: `popup.js` (`groupByRepo`, `renderStatus`, `renderMine`, change listener on `#status`)
- Modify: `popup.css` (`.status` flex row, compact `.status .sort`)

**Interfaces:**
- Consumes: `MINE_SORTS`, `isMineSort`, `sortMine` from Task 1.

- [ ] **Step 1:** `groupByRepo(repos, prs, sort)` sorts each group with `sortMine`.
- [ ] **Step 2:** `renderStatus` appends the picker (`data-mine-sort`) when the tab has PRs and there is no error; `change` saves `mineSort` and re-renders.
- [ ] **Step 3:** CSS keeps the status line height.
- [ ] **Step 4: Verify** in Chromium on live data: drafts last in vc-frontend, each option reorders, choice survives reopening, no console errors; screenshots light and dark.

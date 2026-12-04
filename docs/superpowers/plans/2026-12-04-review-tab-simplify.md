# «На ревью» simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Approvals counted per repo, a strict «Нужнее всего» order with two dividers, and two-line review rows without filter chips.

**Architecture:** Pure logic in `lib/review.js` / `lib/review-state.js` / `lib/settings.js` (tested with `node --test`), markup in `popup-review.js`, wiring in `popup.js`, the per-repo field on the options page next to «Папки репозиториев».

**Tech Stack:** Chrome MV3 extension, plain ES modules, `node --test test/*.test.js`.

**Spec:** `docs/superpowers/specs/2026-12-04-review-tab-simplify-design.md`

## Global Constraints

- UI copy is Russian and exactly as in the spec: «Сколько апрувов нужно», «как в GitHub», «Хватает апрувов», «Запрошены изменения», «ре-ревью», «новые коммиты».
- No code comments that narrate the change or name the ticket; keep the file's existing style.
- Do not commit; the main session commits.
- `lib/review-state.js` already imports from `lib/review.js`; never import the other way.

## Review Focus

- A PR with `reviewDecision: null` and no approvals stays in group «остальные» / «никто не смотрел», not «Хватает апрувов».
- An override of 2 with one approval keeps the PR in the queue even when GitHub says `APPROVED`.
- Repo names differing only in case (`virtocommerce/VC-Frontend`) hit the same override.
- A stored `approvals` value that is not a positive integer (0, "2", 11, -1, 1.5) is dropped by `withDefaults`.
- A PR that is both «enough approvals» and `changesPendingAuthor` lands under «Запрошены изменения».

---

### Task 1: Approval rule, ranking, dividers, options field

**Files:**
- Modify: `lib/settings.js`, `lib/review.js`, `lib/review-state.js`, `popup-review.js` (call site of `rankQueue`, dividers, drop `reasonText` and the `.rv__reason` line), `options.html`, `options.js`, `options.css`, `background.js` only if a call needs `settings`.
- Test: `test/settings-format.test.js`, `test/review.test.js`, `test/review-state.test.js`, `test/popup-review.test.js`

**Interfaces:**
- Produces:
  - `DEFAULT_SETTINGS.review.approvals = {}`; `withDefaults` keeps only `owner/name` keys with integer values 1–10.
  - `lib/review.js`: `requiredApprovals(repo: string, settings): number | null` (case-insensitive), `hasEnoughApprovals(pr, settings): boolean` (spec rules 1–3).
  - `lib/review.js`: `rankQueue(prs, sort, now, settings) → Array<{ pr, group, hours }>`, `group` ∈ `"rerequest" | "unreviewed" | "rest" | "approved" | "changes"` (computed for every sort; `"changes"` wins over `"approved"`, both win over the first three). `need` sorts by that group order, then `hours` desc, then key. `WEIGHTS`, `score`, `reasons` go.
  - `lib/review-state.js`: `hidesApproved(pr, settings)` = `hasEnoughApprovals(pr, settings) && !settings.review.showApproved`.
  - `popup-review.js`: under `need`, a divider `<li class="divider">` before the first `approved` item («Хватает апрувов» + count) and before the first `changes` item («Запрошены изменения» + count, title «Кто-то попросил изменения, автор ещё не ответил»).

- [ ] **Step 1: Tests** for every Review Focus line, the group order, `withDefaults` normalisation, and the two dividers in `reviewListHtml`.
- [ ] **Step 2:** run them, see them fail.
- [ ] **Step 3:** implement; options rows follow `renderFolders` / `addFolderRepo` in `options.js` (repos: exact review repos, repos of PRs in `reviewState.queue` / `.waiting` from `chrome.storage.local`, repos with a stored number). Save writes `review.approvals` with empty inputs dropped.
- [ ] **Step 4:** `node --test test/*.test.js` → all pass.

### Task 2: Two-line rows, no filter chips, sort in the status line

**Files:**
- Modify: `popup-review.js`, `popup.js`, `popup.css`, `popup.html` (drop `#toolbar`)
- Test: `test/popup-review.test.js`

**Interfaces:**
- Consumes: `rankQueue` items `{ pr, group, hours }` from Task 1; `sortPickerHtml(sorts, value, attrs)` (already in `popup-review.js`).
- Produces: `FILTERS`, `ui.filter`, `reviewFilter` storage, `reviewToolbarHtml` and chip key handling are removed. `renderReview` no longer writes a toolbar; `popup.js` renders the review status with `sortPickerHtml(SORTS, ui.sort, 'data-sort data-focus="sort"')` as the tail when the view is ready and has items; the sort `change` listener lives on `#status`.

- [ ] **Step 1: Tests:** a queue row has no `.rv__badges`, no `.rv__reason`, no «никто не смотрел»; line 2 has «ре-ревью» for a re-review; the right cluster shows size, ✕ over ✓, 💬N only when `threads.unanswered > 0`, a CI dot only for FAILURE/ERROR/PENDING/EXPECTED; a «Ждут автора» row ends line 2 with «вы просили изменения …» and «новые коммиты»; `readReviewUi` returns no `filter`.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement; actions (Claude, hide) replace the right cluster on `:hover` / `:focus-within`.
- [ ] **Step 4:** `node --test test/*.test.js` → all pass.

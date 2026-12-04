# «Мои PR»: drafts last and a sort picker

## Why

The «Мои PR» tab mixes drafts with ready PRs, and its order is fixed: unread first, then by last update. The user wants drafts at the bottom and a choice of order. This is the first step of a wider push for a cleaner, simpler popup.

## Goals

- Drafts go to the end of their repo group under every sort. Among themselves they follow the same sort.
- A sort picker for the tab, remembered between popup openings:
  - «Нужнее всего» (default): unread first, then PRs with changes requested or failed CI, then the rest. Within each tier the latest update goes first.
  - «Недавно обновлённые»: by last update, newest first.
  - «Новые»: by PR number, highest first.
  - «Старые»: by PR number, lowest first.
- Repo groups keep the order from the settings; the sort works inside each group.

## Non-goals

- No change to the «На ревью» tab or to the options page.
- No new data from GitHub: everything needed (`isDraft`, `updatedAt`, `number`, `reviewDecision`, `ci.state`, unread) is already stored.

## Anti-goals

- No extra row in the popup. The picker sits on the right of the status line («Проверено …»), which keeps its height.

## Approaches

1. **Picker in the popup, like «На ревью»** (chosen): the same `.sort` control, stored in `localStorage` next to the other popup UI state. One click away, consistent with the review tab.
2. Sort as a setting on the options page: one more field on an already long page, and a trip to the settings to switch order. Rejected.
3. Drafts last only, no picker: does not cover the second half of the request.

## Design

- A pure `sortMine(prs, sort)` (with `MINE_SORTS`) in `lib/`, tested with `node --test`.
- `groupByRepo` uses it in place of the fixed `byAttention`.
- `renderStatus` gets the picker on the right when the tab has PRs; the status line becomes a flex row. An error status shows no picker.
- The choice lives under `localStorage` key `mineSort`; an unknown value falls back to «Нужнее всего».

## Left to the builder

- Exact tie-breaks beyond the rules above (fall back to PR key for a stable order).

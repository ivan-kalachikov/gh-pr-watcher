# Settings page in tabs

## Why

The settings page is one column of eight similar cards, about 2900 px tall. Related things sit apart (two notification cards, approvals and folders tables in different places), the token hint takes a paragraph, every selected repository shows twice in the pickers, and «Save» is only reachable at the very bottom. The owner asked for tabs and more visual structure.

## Goals

- Tabs at the top, styled and keyboard-driven like the popup's tabs (arrows, Home, End), in this order:
  - **General:** token with «Check access» next to it, the token hint collapsed under «How to create a token», language, check interval, settings transfer.
  - **My PRs:** repositories, notifications about own PRs.
  - **Review:** review repositories, «Include requests to my teams», «Show PRs with enough approvals», approvals per repository, review notifications, hidden PRs.
  - **Claude:** the three prompts, repository folders.
- The page opens on the last tab used (remembered in `localStorage`); on first install and while there is no token, on General. `#general`, `#mine`, `#review`, `#claude` in the URL open that tab, and the popup's settings links point at the matching tab (a review setup error opens Review).
- A tab shows «!» when something in it is not set up: General without a token, My PRs or Review without repositories.
- Inside a tab: sections with a heading and one line of explanation instead of a stack of identical cards; the approvals and folders tables look the same.
- A save bar pinned to the bottom of the window, shared by all tabs: «Save» and the unsaved-changes note; «Check access» lives in General.
- Repository pickers: chips show the selection (× removes); the list under the search only adds. Selected repositories, and repositories already covered by a selected `owner/*`, are left out of the list.

## Non-goals

- New settings or changes to what a setting does.

## Anti-goals

- Changing the stored settings shape or the backup file format.
- A save button per tab, or saving on every change.

## Approaches

1. **Tabs at the top** (chosen): one column, matches the popup, simplest layout.
2. Side navigation like Chrome's settings: more room for labels, but a two-column layout.
3. One page with section anchors: keeps the length that is the problem.

## Constraints

- All copy in every UI language (see `2026-12-04-i18n-design.md`).
- Light and dark themes through the existing theme variables.

## Left to the builder

- Component split, section markup and spacing, within the existing CSS conventions.

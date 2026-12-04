# Search in the popup

## Why

With dozens of PRs across both tabs, finding one by number or by a word of its title means scrolling. The data is already in the popup, so a local filter finds it at once.

## Goals

- A search field in a row under the tabs. `/`, or starting to type anywhere in the popup, focuses it; `Esc` clears it; it is empty every time the popup opens.
- One query filters both tabs; it stays when switching tabs, and each tab's counter shows its number of matches while a query is set.
- A PR matches when:
  - the query is its number (`412` or `#412`), or
  - every word of the query, case-insensitive, is found in its title, repository or author.
- While searching, collapsed repository groups and «Waiting for the author» open, dividers stay, and an empty result shows «Nothing found» with a «Clear» button.

## Non-goals

- Searching GitHub beyond the PRs the popup already has; search history.

## Anti-goals

- Any extra network request.
- Changing the stored collapse state of groups or sections because of a search.

## Approaches

1. **One query for both tabs** (chosen): shows at once which tab holds the PR.
2. A query per tab: simpler, but a PR on the other tab is easy to miss.

## Constraints

- Copy in every UI language; light and dark themes.

## Left to the builder

- Matching code location (a pure function in `lib/` with tests), the field's look within the popup's style.

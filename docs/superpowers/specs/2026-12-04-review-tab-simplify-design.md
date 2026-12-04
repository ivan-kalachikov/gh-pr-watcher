# «На ревью»: simpler rows, strict order, approvals per repo

## Why

The review tab is the busiest part of the popup: up to four lines per PR (title with size, meta, a row of pills, a grey reason line) under a row of filter chips. The user wants it as calm as «Мои PR» and wants the order to say plainly what to review first. «Enough approvals» today means GitHub's own rule (`reviewDecision === "APPROVED"`), which never fires in repos without a required-review rule.

## Goals

### When a PR has enough approvals

1. If the user set a number for the PR's repo, the PR has enough approvals when at least that many other people approved it (`approvedBy`: latest review per reviewer, not the viewer, not the author, not bots).
2. Otherwise GitHub's rule: `reviewDecision === "APPROVED"`.
3. If the repo has no rule (`reviewDecision` is `null`), one approval (`approvedBy.length >= 1`) is enough.

This replaces `reviewDecision === "APPROVED"` everywhere it means «enough approvals»: hiding from the queue (`showApproved` off), ranking, and review notifications.

### Setting

- `settings.review.approvals`: `{ "owner/name": n }`, `n` an integer 1–10. Lookup is case-insensitive. Empty or missing means «by default» (rules 2–3 above).
- Options page, «Репозитории для ревью» card, under the checkboxes: «Сколько апрувов нужно». Same pattern as «Папки репозиториев»: one row per repo with a number input (empty = default, placeholder «как в GitHub»), rows for the exact repos selected for review, repos currently in the review queue or «Ждут автора», and repos that already have a number; an «owner/name» field with «Добавить»; a remove button on manually added rows. A hint: «Пусто — по правилам репозитория на GitHub, а если их нет — один апрув.»

### Order under «Нужнее всего»

Groups, top to bottom; inside each group the longest wait first:

1. ре-ревью
2. никто не смотрел
3. остальные
4. divider «Хватает апрувов» (only when `showApproved` is on, otherwise these PRs are hidden)
5. divider «Запрошены изменения»: someone asked for changes and the author has not pushed since (`changesPendingAuthor`). This group wins over 4 when both apply.

The «маленький» bonus and the other weights go. The other sorts («Дольше всех ждут», «Новые», «Никто не ревьюил», «Маленькие сначала») keep their order and show no dividers.

### Rows

Two lines, like «Мои PR»:

```
fix(VCST-5175): adding to cart from wishlist silently…     M  ✕  ●
vc-frontend #2323 · vas11yev1work · ждёт 5+ мес

feat(VCST-6235): one preferences menu for currency…        XL 💬2 ●
vc-frontend #2701 · goldenmaya · ре-ревью · ждёт 1 д
```

- Line 1: title (may wrap, as in «Мои PR»).
- Line 2: repo and number, author (the hide-by-author button stays), then «ре-ревью» as plain text for re-reviews, then «ждёт N» coloured by age as today.
- Right side, all muted and with tooltips: size letter; ✕ when anyone asks for changes, else ✓ when anyone approved (tooltip lists names); 💬N for unresolved threads the author has not answered (tooltip: resolved of total); a CI dot only for red or yellow CI. The Claude and hide buttons keep working on hover and keyboard focus.
- Gone: the «никто не смотрел» pill, the «N с ответом» pill, the resolved/total pill, the grey reason line (↑/↓).
- «Ждут автора» rows use the same shape; line 2 ends with «вы просили изменения 3 д назад» and «новые коммиты» when the author pushed after the viewer's review.

### Toolbar

- The filter chips «Все / Первичные / Ре-ревью» go, with their stored state and keyboard handling.
- The sort picker moves into the status line, as in «Мои PR» (`sortPickerHtml`), when the queue has PRs and there is no error. The separate toolbar row goes.

## Non-goals

- No change to «Мои PR», notifications text, or the hidden/«Скрытые» section behaviour.
- No reading of branch protection: a read-only token cannot see it.

## Anti-goals

- A row must never need a third line in the queue.
- No new colours for the right-side icons beyond today's red/green/yellow status colours.

## Approaches

1. **Per-repo override over GitHub's rule, one approval when there is no rule** (chosen with the user): no setup needed, a number only where GitHub's answer is wrong.
2. One global number, default 1: ignores repos that need two approvals.
3. A number for every repo, required: setup work before the tab is useful.

## Left to the builder

- Exact markup and class names of the right-side cluster; how hover swaps it with the row actions.
- Tie-breaks inside a group (PR key, as today).

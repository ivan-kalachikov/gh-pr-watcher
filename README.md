# GitHub PR Watcher

Chrome extension (MV3) that watches your open pull requests in chosen repositories and sends a system notification when someone comments, approves, requests changes, or CI finishes.

## Install

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked** → pick this folder.
2. The settings page opens on install. Paste a token, list repositories, save.

## Token

Read-only is enough. The "Create fine-grained token" link on the settings page opens GitHub's form.

- Public repositories: under **Repository access** pick **Public repositories**. There are no permissions
  to choose: every fine-grained token can read all public repositories, and no organization approval is needed.
- Private repositories: pick **Only select repositories** and grant `Pull requests` and `Commit statuses`
  (Read-only). The organization has to allow fine-grained tokens.

A classic token works too: no scopes for public repositories, `repo` for private ones.

The review queue needs nothing more: reading pull requests is enough.

The token stays in `chrome.storage.local` of this Chrome profile and is sent only to `api.github.com`.

## Behaviour

- Repositories are picked from a searchable list: repositories where you have open or recent PRs, "all repositories" of each owner among them, and GitHub repository search as you type (your owners first). An exact `owner/name` or GitHub URL can be added even if search does not find it.
- One GraphQL request per poll (`search` for `is:pr is:open author:<you>`, split into chunks under the 256-character search limit).
- The first time a PR is seen its current comments and CI state are recorded silently, so adding a repository never replays history.
- One notification per PR per poll, grouping its new events. Clicking it opens the comment (or the PR) and marks the PR read.
- Your own comments are ignored; bot comments are ignored by default.
- CI is reported on a transition into success or failure for the PR's head commit. Success is off by default.
- Badge: number of unread events in «Мои PR»; red when there is a change request or a failed CI among them, `!` when the token or settings are missing (an empty «Мои PR» repo list is not flagged while review repositories are set). The review queue is not counted.
- Popup: PRs grouped by repository with review state, CI state and unread counters. Click opens the PR and marks it read; middle-click or Ctrl+click opens it in the background and keeps the popup open.

### Review queue

- **На ревью** tab: open, non-draft PRs in the repositories listed under «Репозитории для ревью» in settings, where your review is requested. Team requests count only with «Учитывать запросы на мои команды» on. PRs that already have enough approvals are left out unless «Показывать PR, где уже хватает апрувов» is on.
- Default sort «Нужнее всего»: re-reviews, then PRs nobody has reviewed yet, then the rest; below a divider «Хватает апрувов» the PRs with enough approvals (only when they are shown), and below «Запрошены изменения» the PRs where someone asked for changes and the author has not pushed since. Inside each group the longest wait comes first. Enough approvals means the number set for the repo under «Сколько апрувов нужно», else GitHub's review rule, else one approval when the repo has no rule. Other sorts, without dividers: longest waiting, newest, nobody reviewed, smallest first. The sort picker sits in the status line.
- Row: the title, then repo and number, author, «ре-ревью» for a re-review and the waiting time. On the right, each with a tooltip: size (XS–XL by changed lines), ✕ when someone asked for changes or else ✓ when someone approved, open threads the author has not answered, and a CI dot when CI failed or is still running.
- «Ждут автора» (collapsed): PRs you already reviewed where your review is no longer requested, with your last review and «новые коммиты» when the author pushed since. Approved-by-you PRs are not shown.
- Hide with the eye icon (on hover): the row goes away with an undo toast. A hidden PR returns on its own when a new review request for you arrives. Hidden PRs are listed under settings, with «Вернуть» / «Вернуть все».
- Notifications, both off by default: a new review request, and a re-review request on a PR you already reviewed.

### Open in Claude

- Button on both tabs. Opens a new Claude Code session in Claude Desktop via `claude://code/new?q=…`. The prompt is pasted into the input, not sent.
- Three prompts in settings: one for others' PRs (default `Сделай ревью pull request {url}`), one for PRs you already reviewed (re-review and «Ждут автора»), and one for your own PRs. Placeholders: `{url}`, `{title}`, `{repo}`, `{number}`, `{author}`; unknown ones stay as written.
- Optional folder per repository (absolute path). It adds `folder=` to the link, and Claude Desktop asks to confirm it. Without a folder the parameter is omitted.
- Chrome asks once to allow opening Claude (tick "always allow"). The link opens in the current tab, so no blank tab is left behind.

## Tests

```bash
npm test
```

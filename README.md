# GitHub PR Watcher

AI agents open pull requests faster than anyone can read them. Some are yours: they need an answer to a comment, a fix for a red build, a merge. Some are waiting for your review. Email digests and a row of GitHub tabs no longer keep up.

GitHub PR Watcher is a Chrome extension that keeps both lists in one popup: what changed on your PRs since you last looked, and the review queue in the order to open it.

![A short tour of GitHub PR Watcher](docs/images/tour.gif)

## Your PRs: only what changed

![My PRs: new comments, failed CI and approvals are marked; drafts go last](docs/images/mine.png)

New comments, approvals, change requests and CI results stay marked until you open the PR. Drafts sink to the bottom, and the sort picker sits in the status line.

## A review queue in the order to open it

![Review queue: re-reviews first, then PRs nobody has looked at, approved ones below a divider](docs/images/review.png)

Re-review requests come first, then PRs nobody has reviewed yet, then the rest. PRs that already have enough approvals, and PRs waiting for the author after a change request, go below dividers.

## Hand it to Claude, or hide it for now

![Hover a row to open it in Claude Code or hide it; the undo toast brings it back](docs/images/handoff.png)

One click opens Claude Code with a prompt for the PR. Hide a PR or every PR of a noisy author, and undo with Ctrl+Z.

## It tells you when something needs you

![A badge with the unread count and desktop notifications](docs/images/notify.png)

The toolbar badge counts unread events on your PRs, and desktop notifications cover comments, reviews, CI and review requests. Everything runs in the browser: the token never leaves this Chrome profile except for requests to `api.github.com`.

## Install

Needs Node 22.

```bash
npm ci
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `.output/chrome-mv3`. The settings page opens on install: paste a token, pick repositories, save.

### Switching from the old build

Earlier versions were loaded from the repository root. The new build is a different folder, so Chrome treats it as a new extension with empty settings. To keep your token, repositories, hidden PRs and popup state:

1. In the old extension's settings, under “Move settings”, turn on “Include the token” and click “Export…”.
2. Build and load `.output/chrome-mv3` as above.
3. In the new extension's settings, click “Import…” and pick the file.
4. Remove the old extension in `chrome://extensions`, and delete the exported file: it holds your token.

The new build has a fixed extension ID, so later rebuilds and folder moves keep the settings.

## Token

Read-only is enough. The "Create fine-grained token" link on the settings page opens GitHub's form.

- Public repositories: under **Repository access** pick **Public repositories**. There are no permissions
  to choose: every fine-grained token can read all public repositories, and no organization approval is needed.
- Private repositories: pick **Only select repositories** and grant `Pull requests` and `Commit statuses`
  (Read-only). The organization has to allow fine-grained tokens.

A classic token works too: no scopes for public repositories, `repo` for private ones.

The review queue needs nothing more: reading pull requests is enough.

The token stays in `chrome.storage.local` of this Chrome profile and is sent only to `api.github.com`.

## How it works

- The UI follows the browser language and the system light or dark theme, or the ones picked in the settings.

- Repositories are picked from a searchable list: repositories where you have open or recent PRs, "all repositories" of each owner among them, and GitHub repository search as you type (your owners first). An exact `owner/name` or GitHub URL can be added even if search does not find it.
- One GraphQL request per poll (`search` for `is:pr is:open author:<you>`, split into chunks under the 256-character search limit).
- The first time a PR is seen its current comments and CI state are recorded silently, so adding a repository never replays history.
- One notification per PR per poll, grouping its new events. Clicking it opens the comment (or the PR) and marks the PR read.
- Your own comments are ignored; bot comments are ignored by default.
- CI is reported on a transition into success or failure for the PR's head commit. Success is off by default.
- Badge: number of unread events in “My PRs”; red when there is a change request or a failed CI among them, `!` when the token or settings are missing (an empty “My PRs” repository list is not flagged while review repositories are set). The review queue is not counted.
- Popup: PRs grouped by repository with review state, CI state and unread counters. Click opens the PR and marks it read; middle-click or Ctrl+click opens it in the background and keeps the popup open.

### Review queue

- **To review** tab: open, non-draft PRs in the repositories listed under “Repositories to review” in settings, where your review is requested. Team requests count only with “Include requests to my teams” on. PRs that already have enough approvals are left out unless “Show PRs that already have enough approvals” is on.
- Default sort “Most urgent”: re-reviews, then PRs nobody has reviewed yet, then the rest; below a divider “Enough approvals” the PRs with enough approvals (only when they are shown), and below “Changes requested” the PRs where someone asked for changes and the author has not pushed since. Inside each group the longest wait comes first. Enough approvals means the number set for the repo under “Approvals needed”, else GitHub's review rule, else one approval when the repo has no rule. Other sorts, without dividers: longest waiting, newest, nobody reviewed, smallest first. The sort picker sits in the status line.
- Row: the title, then repo and number, author, “re-review” for a re-review and the waiting time. On the right, each with a tooltip: size (XS–XL by changed lines), ✕ when someone asked for changes or else ✓ when someone approved, open threads the author has not answered, and a CI dot when CI failed or is still running.
- “Waiting for author” (collapsed): PRs you already reviewed where your review is no longer requested, with your last review and “new commits” when the author pushed since. Approved-by-you PRs are not shown.
- Hide with the eye icon (on hover): the row goes away with an undo toast. A hidden PR returns on its own when a new review request for you arrives. Hidden PRs are listed under settings, with “Unhide” / “Unhide all”.
- Notifications, both off by default: a new review request, and a re-review request on a PR you already reviewed.

### Open in Claude

- Button on both tabs. Opens a new Claude Code session in Claude Desktop via `claude://code/new?q=…`. The prompt is pasted into the input, not sent.
- Three prompts in settings: one for others' PRs (default `Review pull request {url}`, in the UI language until you edit it), one for PRs you already reviewed (re-review and “Waiting for author”), and one for your own PRs. Placeholders: `{url}`, `{title}`, `{repo}`, `{number}`, `{author}`; unknown ones stay as written.
- Optional folder per repository (absolute path). It adds `folder=` to the link, and Claude Desktop asks to confirm it. Without a folder the parameter is omitted.
- Chrome asks once to allow opening Claude (tick "always allow"). The link opens in the current tab, so no blank tab is left behind.

## GNOME Shell

The same lists also come as a GNOME Shell 50 extension: counters for comments, approvals and review requests in the top bar, the popup as a drop-down menu, GNOME notifications, and the settings in the extension preferences, with the token in the GNOME keyring. It runs alongside the Chrome extension with its own settings; export them from Chrome and import the file to move them.

```bash
npm ci
npm run gnome:install
```

Then log out and back in, and run `gnome-extensions enable gh-pr-watcher@ivan-kalachikov.github.io`. See [gnome/README.md](gnome/README.md) for the details and for development.

## Development

```bash
npm run dev        # Chrome with the extension, reloads on save
npm test           # Vitest
npm run typecheck  # vue-tsc
npm run zip        # store zip in .output/
```

Vue 3 + TypeScript on [WXT](https://wxt.dev). `lib/` holds the plain-JS logic, `entrypoints/` the service worker, popup and settings page, `components/` and `composables/` the Vue parts. Browser APIs are used only in `platform/extension.ts`, so the same UI can later run in a desktop app.

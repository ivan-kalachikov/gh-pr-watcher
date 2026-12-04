// Search in the popup: the query from the field and the PRs of both tabs it finds. Pure functions.

/**
 * @typedef {{ number: number | null, words: string[] }} SearchQuery
 * @typedef {import("./mine-view.js").MineView} MineView
 * @typedef {import("./review-view.js").ReviewView} ReviewView
 * @typedef {{ number: number, title?: string, repo?: string, author?: string }} Searchable
 */

/**
 * Lower-case words of the query; a lone number, with or without "#", is also a PR number.
 * @returns {SearchQuery | null} null when there is nothing to search for
 */
export function parseQuery(text) {
  const words = String(text ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return null;
  const number = words.length === 1 ? /^#?(\d+)$/.exec(words[0]) : null;
  return { number: number ? Number(number[1]) : null, words };
}

/**
 * The query is the PR's number, or each of its words is in the title, the repository or the author.
 * @param {SearchQuery} query
 * @param {Searchable} pr
 * @param {string | null | undefined} [author]
 */
export function matchesPr(query, pr, author = pr.author) {
  if (query.number !== null && pr.number === query.number) return true;
  // One field per line, so a word never spans two of them.
  const text = [pr.title, pr.repo, author].filter(Boolean).join("\n").toLowerCase();
  return query.words.every((word) => text.includes(word));
}

/**
 * «Мои PR» with only the matching PRs: groups without a match and the quiet repos go.
 * The viewer is the author of these PRs.
 * @param {MineView} view
 * @param {SearchQuery | null} query
 * @param {string | null} viewer
 * @returns {MineView}
 */
export function filterMineView(view, query, viewer) {
  if (!query || view.status !== "ready") return view;
  const active = view.active
    .map((group) => ({ ...group, prs: group.prs.filter((pr) => matchesPr(query, pr, pr.author ?? viewer)) }))
    .filter((group) => group.prs.length);
  return { ...view, active, quiet: [] };
}

/**
 * «На ревью» with only the matching PRs in the queue, «Ждут автора» and «Скрытые»;
 * a hidden author stays when the query finds their login.
 * @param {ReviewView} view
 * @param {SearchQuery | null} query
 * @returns {ReviewView}
 */
export function filterReviewView(view, query) {
  if (!query || view.status !== "ready") return view;
  return {
    ...view,
    items: view.items.filter((item) => matchesPr(query, item.pr)),
    waiting: view.waiting.filter((pr) => matchesPr(query, pr)),
    hidden: view.hidden.filter((entry) => matchesPr(query, entry)),
    hiddenAuthors: view.hiddenAuthors.filter((entry) => query.words.every((word) => entry.login.toLowerCase().includes(word))),
  };
}

/** PRs the «Мои PR» view lists. @param {MineView} view */
export const mineMatches = (view) => (view.status === "ready" ? view.active.reduce((n, group) => n + group.prs.length, 0) : 0);

/** PRs the «На ревью» view lists: the queue, «Ждут автора» and the hidden ones. @param {ReviewView} view */
export const reviewMatches = (view) => (view.status === "ready" ? view.items.length + view.waiting.length + view.hidden.length : 0);

// What the options page shows and saves: the editable form, per-repo rows, hidden PRs and the access check.
import { DEFAULT_SETTINGS, normalizeApprovals, normalizeRepo } from "./settings.js";

/** @type {("comments" | "approvals" | "changesRequested" | "ciFailure" | "ciSuccess")[]} */
export const NOTIFY_KEYS = ["comments", "approvals", "changesRequested", "ciFailure", "ciSuccess"];

/** Minutes between checks offered on the page. */
export const INTERVALS = [1, 2, 5, 10, 15, 30];

export const TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: "PR Watcher",
  description: "Read-only token for the GitHub PR Watcher Chrome extension",
  expires_in: "366",
  pull_requests: "read",
  statuses: "read",
})}`;

export const EXACT_REPO_NEEDED = "Нужно точное имя репозитория: owner/name";

/** @param {string} a @param {string} b */
export const sameRepo = (a, b) => a.toLowerCase() === b.toLowerCase();

/** @param {string[]} ids */
export const exactRepos = (ids) => ids.filter((id) => !id.endsWith("/*"));

/**
 * The first spelling of each repo, ignoring case.
 * @param {string[]} ids
 */
export function uniqueRepos(ids) {
  /** @type {string[]} */
  const repos = [];
  for (const id of ids) if (!repos.some((r) => sameRepo(r, id))) repos.push(id);
  return repos;
}

/** Repos of the PRs in the review queue and «Ждут автора», by name. */
export function reviewStateRepos(reviewState) {
  const prs = [...Object.values(reviewState?.queue ?? {}), ...Object.values(reviewState?.waiting ?? {})];
  return uniqueRepos(prs.map((pr) => pr?.repo).filter((repo) => typeof repo === "string")).sort((a, b) => a.localeCompare(b));
}

const text = (v) => (v == null ? "" : String(v));

/**
 * The settings as the page edits them: strings for text, number and select fields,
 * per-repo values as typed.
 * @param {import("./settings.js").Settings} s
 */
export function settingsForm(s) {
  return {
    token: text(s.token),
    /** @type {string[]} */
    repos: [...s.repos],
    intervalMin: text(s.intervalMin),
    ignoreBots: Boolean(s.ignoreBots),
    notify: Object.fromEntries(NOTIFY_KEYS.map((k) => [k, Boolean(s.notify[k])])),
    review: {
      /** @type {string[]} */
      repos: [...s.review.repos],
      includeTeams: Boolean(s.review.includeTeams),
      showApproved: Boolean(s.review.showApproved),
      /** @type {Record<string, string>} */
      approvals: Object.fromEntries(Object.entries(s.review.approvals).map(([repo, n]) => [repo, text(n)])),
      notify: { requested: Boolean(s.review.notify.requested), rerequested: Boolean(s.review.notify.rerequested) },
    },
    claude: {
      reviewPrompt: text(s.claude.reviewPrompt),
      rereviewPrompt: text(s.claude.rereviewPrompt),
      ownPrompt: text(s.claude.ownPrompt),
      /** @type {Record<string, string>} */
      folders: Object.fromEntries(Object.entries(s.claude.folders).map(([repo, path]) => [repo, text(path)])),
    },
  };
}

/** @typedef {ReturnType<typeof settingsForm>} SettingsForm */

/**
 * The settings to store from the form: trimmed text, empty prompts back to the defaults,
 * folders without a path and approvals without a valid number left out.
 * @param {SettingsForm} form
 */
export function formSettings(form) {
  /** @type {Record<string, string>} */
  const folders = {};
  for (const [repo, path] of Object.entries(form.claude.folders)) if (path.trim()) folders[repo] = path.trim();
  const approvals = Object.entries(form.review.approvals).map(([repo, n]) => [repo, Number(n)]);
  return {
    token: form.token.trim(),
    repos: [...form.repos],
    intervalMin: Number(form.intervalMin),
    ignoreBots: form.ignoreBots,
    notify: Object.fromEntries(NOTIFY_KEYS.map((k) => [k, form.notify[k]])),
    review: {
      repos: [...form.review.repos],
      includeTeams: form.review.includeTeams,
      showApproved: form.review.showApproved,
      approvals: normalizeApprovals(Object.fromEntries(approvals)),
      notify: { requested: form.review.notify.requested, rerequested: form.review.notify.rerequested },
    },
    claude: {
      reviewPrompt: form.claude.reviewPrompt.trim() || DEFAULT_SETTINGS.claude.reviewPrompt,
      rereviewPrompt: form.claude.rereviewPrompt.trim() || DEFAULT_SETTINGS.claude.rereviewPrompt,
      ownPrompt: form.claude.ownPrompt.trim() || DEFAULT_SETTINGS.claude.ownPrompt,
      folders,
    },
  };
}

/**
 * The key `values` keeps a repo under, whatever its case.
 * @param {Record<string, string>} values
 * @param {string} repo
 */
export function repoKey(values, repo) {
  return Object.keys(values).find((k) => sameRepo(k, repo));
}

/**
 * One row per repo: every repo of `sources` (these cannot be removed), then the others that have a value.
 * @param {string[]} sources
 * @param {Record<string, string>} values
 */
export function repoRows(sources, values) {
  return uniqueRepos([...sources, ...Object.keys(values)]).map((repo) => {
    const key = repoKey(values, repo);
    const [owner = "", name = ""] = repo.split("/");
    return { repo, owner, name, value: key === undefined ? "" : values[key], removable: !sources.some((id) => sameRepo(id, repo)) };
  });
}

/**
 * @param {Record<string, string>} values
 * @param {string} repo
 * @param {string} value
 */
export function setRepoValue(values, repo, value) {
  return { ...values, [repoKey(values, repo) ?? repo]: value };
}

/**
 * @param {Record<string, string>} values
 * @param {string} repo
 */
export function removeRepoValue(values, repo) {
  const key = repoKey(values, repo);
  const next = { ...values };
  if (key !== undefined) delete next[key];
  return next;
}

/**
 * A row for a typed «owner/name»: the values with the new repo and the repo to focus, or the error to show.
 * Null when nothing is typed.
 * @param {Record<string, string>} values
 * @param {string[]} sources
 * @param {string} typed
 * @returns {{ repo: string, values: Record<string, string> } | { error: string } | null}
 */
export function addRepoRow(values, sources, typed) {
  if (!typed.trim()) return null;
  const repo = normalizeRepo(typed);
  if (!repo || repo.endsWith("/*")) return { error: EXACT_REPO_NEEDED };
  const known = uniqueRepos([...sources, ...Object.keys(values)]).some((r) => sameRepo(r, repo));
  return { repo, values: known ? values : { ...values, [repo]: "" } };
}

/** Hidden review PRs, the latest hidden first; links only to github.com. */
export function hiddenPrRows(ignored) {
  return Object.entries(ignored ?? {})
    .sort(([, a], [, b]) => (Date.parse(b?.ignoredAt) || 0) - (Date.parse(a?.ignoredAt) || 0))
    .map(([key, pr]) => ({
      key,
      repo: text(pr?.repo),
      number: text(pr?.number),
      title: text(pr?.title),
      url: typeof pr?.url === "string" && pr.url.startsWith("https://github.com/") ? pr.url : null,
    }));
}

/**
 * Every repo «Проверить доступ» checks: yours, then the review ones not already there.
 * @param {{ repos: string[], review: { repos: string[] } }} settings
 */
export function accessCheckRepos(settings) {
  const all = [...settings.repos];
  for (const r of settings.review.repos) if (!all.some((x) => sameRepo(x, r))) all.push(r);
  return all;
}

/**
 * The result list of «Проверить доступ».
 * @param {string} login
 * @param {Record<string, boolean>} repos
 */
export function accessResults(login, repos) {
  return [
    { ok: true, text: `токен принят, пользователь ${login}` },
    ...Object.entries(repos).map(([repo, ok]) => ({ ok: Boolean(ok), text: ok ? repo : `${repo} — не найден или нет доступа` })),
  ];
}

/**
 * The message after «Проверить доступ».
 * @param {Record<string, boolean>} repos
 * @returns {{ text: string, kind: "ok" | "error" }}
 */
export function accessSummary(repos) {
  const bad = Object.values(repos).filter((ok) => !ok).length;
  return bad ? { text: `Недоступно репозиториев: ${bad}`, kind: "error" } : { text: "Всё доступно", kind: "ok" };
}

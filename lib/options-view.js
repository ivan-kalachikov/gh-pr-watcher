// What the options page shows and saves: the editable form, per-repo rows, hidden PRs and the access check.
import { defaultPrompts, isDefaultPrompt, normalizeApprovals, normalizeRepo } from "./settings.js";
import { getLanguage, t } from "./i18n.js";

/** @type {("comments" | "approvals" | "changesRequested" | "ciFailure" | "ciSuccess")[]} */
export const NOTIFY_KEYS = ["comments", "approvals", "changesRequested", "ciFailure", "ciSuccess"];

/**
 * The page's tabs, in order; each one's name is also its URL hash.
 * @type {("general" | "mine" | "review" | "claude")[]}
 */
export const OPTIONS_TABS = ["general", "mine", "review", "claude"];

/** @typedef {(typeof OPTIONS_TABS)[number]} OptionsTab */

/** The localStorage key of the last tab used, apart from the popup's own keys. */
const TAB_KEY = "optionsTab";

/** Minutes between checks offered on the page. */
export const INTERVALS = [1, 2, 5, 10, 15, 30];

export const TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: "PR Watcher",
  description: "Read-only token for the GitHub PR Watcher Chrome extension",
  expires_in: "366",
  pull_requests: "read",
  statuses: "read",
})}`;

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

/** @type {["review" | "rereview" | "own", "reviewPrompt" | "rereviewPrompt" | "ownPrompt"][]} */
const PROMPT_FIELDS = [
  ["review", "reviewPrompt"],
  ["rereview", "rereviewPrompt"],
  ["own", "ownPrompt"],
];

/**
 * The Claude prompts with each default one, in whatever language it was stored, in `lang`;
 * prompts the user edited stay as they are.
 * @template {{ reviewPrompt: string, rereviewPrompt: string, ownPrompt: string }} T
 * @param {T} claude
 * @param {string} lang
 * @returns {T}
 */
export function promptsIn(claude, lang) {
  const defaults = defaultPrompts(lang);
  const out = { ...claude };
  for (const [kind, field] of PROMPT_FIELDS) if (isDefaultPrompt(kind, out[field])) out[field] = defaults[kind];
  return out;
}

/**
 * The settings as the page edits them: strings for text, number and select fields,
 * per-repo values as typed, default prompts in the page's language.
 * @param {import("./settings.js").Settings} s
 * @param {string} [lang]
 */
export function settingsForm(s, lang = getLanguage()) {
  return {
    token: text(s.token),
    language: text(s.language),
    theme: text(s.theme),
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
    claude: promptsIn(
      {
        reviewPrompt: text(s.claude.reviewPrompt),
        rereviewPrompt: text(s.claude.rereviewPrompt),
        ownPrompt: text(s.claude.ownPrompt),
        /** @type {Record<string, string>} */
        folders: Object.fromEntries(Object.entries(s.claude.folders).map(([repo, path]) => [repo, text(path)])),
      },
      lang,
    ),
    // Not on the Chrome page; kept (with any other gnome key) so a save never drops what the
    // GNOME preferences set.
    gnome: { ...s.gnome, panel: { ...s.gnome.panel } },
  };
}

/** @typedef {ReturnType<typeof settingsForm>} SettingsForm */

/**
 * The settings to store from the form: trimmed text, empty prompts back to the defaults of
 * the page's language, folders without a path and approvals without a valid number left out.
 * @param {SettingsForm} form
 * @param {string} [lang]
 */
export function formSettings(form, lang = getLanguage()) {
  const defaults = defaultPrompts(lang);
  /** @type {Record<string, string>} */
  const folders = {};
  for (const [repo, path] of Object.entries(form.claude.folders)) if (path.trim()) folders[repo] = path.trim();
  const approvals = Object.entries(form.review.approvals).map(([repo, n]) => [repo, Number(n)]);
  return {
    token: form.token.trim(),
    language: form.language,
    theme: form.theme,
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
      reviewPrompt: form.claude.reviewPrompt.trim() || defaults.review,
      rereviewPrompt: form.claude.rereviewPrompt.trim() || defaults.rereview,
      ownPrompt: form.claude.ownPrompt.trim() || defaults.own,
      folders,
    },
    gnome: {
      ...form.gnome,
      panel: {
        comments: Boolean(form.gnome.panel.comments),
        approvals: Boolean(form.gnome.panel.approvals),
        reviews: Boolean(form.gnome.panel.reviews),
      },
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
  if (!repo || repo.endsWith("/*")) return { error: t("repoRow.exactNeeded") };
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
    { ok: true, text: t("accessCheck.tokenAccepted", { login }) },
    ...Object.entries(repos).map(([repo, ok]) => ({ ok: Boolean(ok), text: ok ? repo : t("accessCheck.repoUnavailable", { repo }) })),
  ];
}

/**
 * The message after «Проверить доступ».
 * @param {Record<string, boolean>} repos
 * @returns {{ text: string, kind: "ok" | "error" }}
 */
export function accessSummary(repos) {
  const bad = Object.values(repos).filter((ok) => !ok).length;
  return bad ? { text: t("accessCheck.unavailable", { n: bad }), kind: "error" } : { text: t("accessCheck.allAvailable"), kind: "ok" };
}

/**
 * The tab a URL hash such as "#review" names, or null.
 * @param {string | null | undefined} hash
 * @returns {OptionsTab | null}
 */
export function tabFromHash(hash) {
  const name = String(hash ?? "").replace(/^#/, "");
  return OPTIONS_TABS.find((tab) => tab === name) ?? null;
}

/**
 * The tab the page opens on: the one the URL names, General while there is no token,
 * otherwise the last one used.
 * @param {{ hash: string, stored: string | null, token: string }} where
 * @returns {OptionsTab}
 */
export function openingTab({ hash, stored, token }) {
  return tabFromHash(hash) ?? (token ? tabFromHash(stored) : null) ?? "general";
}

/** @returns {string | null} */
export function readOptionsTab(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(TAB_KEY) ?? null;
  } catch {
    return null;
  }
}

/** @param {OptionsTab} tab */
export function saveOptionsTab(tab, storage = globalThis.localStorage) {
  try {
    storage?.setItem(TAB_KEY, tab);
  } catch {
    // Without storage the page opens on General next time.
  }
}

/**
 * Which tabs have something not set up: General without a token, My PRs and Review without repositories.
 * @param {{ token: string, repos: string[], review: { repos: string[] } }} form
 * @returns {Record<OptionsTab, boolean>}
 */
export function tabsToSetUp(form) {
  return { general: !form.token.trim(), mine: !form.repos.length, review: !form.review.repos.length, claude: false };
}

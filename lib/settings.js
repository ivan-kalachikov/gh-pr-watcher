export const DEFAULT_SETTINGS = Object.freeze({
  token: "",
  repos: [],
  intervalMin: 2,
  ignoreBots: true,
  notify: Object.freeze({
    comments: true,
    approvals: true,
    changesRequested: true,
    ciFailure: true,
    ciSuccess: false,
  }),
  review: Object.freeze({
    repos: Object.freeze([]),
    includeTeams: false,
    showApproved: false,
    approvals: Object.freeze({}),
    notify: Object.freeze({ requested: false, rerequested: false }),
  }),
  claude: Object.freeze({
    reviewPrompt: "Сделай ревью pull request {url}",
    rereviewPrompt:
      "Сделай повторное ревью pull request {url}: проверь, как учтены мои прошлые замечания, и посмотри изменения после моего последнего ревью",
    ownPrompt: "Разбери комментарии ревьюеров в моём pull request {url} и предложи, что исправить",
    folders: Object.freeze({}),
  }),
});

const isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** @typedef {ReturnType<typeof withDefaults>} Settings */

export function withDefaults(stored) {
  const s = stored ?? {};
  const review = isPlainObject(s.review) ? s.review : {};
  const claude = isPlainObject(s.claude) ? s.claude : {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    repos: Array.isArray(s.repos) ? s.repos : [],
    notify: { ...DEFAULT_SETTINGS.notify, ...(s.notify ?? {}) },
    review: {
      ...DEFAULT_SETTINGS.review,
      ...review,
      repos: Array.isArray(review.repos) ? review.repos : [],
      approvals: normalizeApprovals(review.approvals),
      notify: { ...DEFAULT_SETTINGS.review.notify, ...(isPlainObject(review.notify) ? review.notify : {}) },
    },
    claude: {
      ...DEFAULT_SETTINGS.claude,
      ...claude,
      folders: isPlainObject(claude.folders) ? { ...claude.folders } : {},
    },
  };
}

const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const NAME = "[A-Za-z0-9._-]+";
const REPO_RE = new RegExp(`^(${OWNER})/(${NAME}|\\*)$`);
const EXACT_REPO_RE = new RegExp(`^${OWNER}/${NAME}$`);

/** Approvals needed per repo: keeps exact "owner/name" keys with an integer from 1 to 10. */
export function normalizeApprovals(approvals) {
  const out = {};
  if (!isPlainObject(approvals)) return out;
  for (const [repo, n] of Object.entries(approvals)) {
    if (EXACT_REPO_RE.test(repo) && Number.isInteger(n) && n >= 1 && n <= 10) out[repo] = n;
  }
  return out;
}

/**
 * Accepts "owner/name", "owner/*" or a github.com URL; returns "owner/name",
 * "owner/*", or null when the text is not a repository.
 */
export function normalizeRepo(text) {
  const s = text
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "");
  const [owner, name] = s.split("/").filter(Boolean);
  if (!owner || !name) return null;
  const candidate = `${owner}/${name}`;
  return REPO_RE.test(candidate) ? candidate : null;
}

export function prMatchesRepo(prRepo, configured) {
  const a = prRepo.toLowerCase();
  const b = configured.toLowerCase();
  if (b.endsWith("/*")) return a.startsWith(b.slice(0, -1));
  return a === b;
}

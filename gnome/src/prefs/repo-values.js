// Per-repository rows of the Review and Claude pages without widgets: which repos get a row and
// how an approvals count shows in a spin row. Pure: no gi://.
import { exactRepos } from "../../../lib/options-view.js";

/** The approvals spin rows go from 0 («as on GitHub», no value) to 10. */
export const APPROVALS_MAX = 10;

/**
 * Repos that always get an approvals row: the exact review repos, then those of the PRs in the
 * review queue and «Ждут автора» (App.vue approvalSources).
 * @param {{ review: { repos: string[] } }} form
 * @param {string[]} queueRepos
 */
export const approvalSources = (form, queueRepos) => [...exactRepos(form.review.repos), ...queueRepos];

/**
 * Repos that always get a folder row: the exact review repos, then your own (App.vue folderSources).
 * @param {{ repos: string[], review: { repos: string[] } }} form
 */
export const folderSources = (form) => [...exactRepos(form.review.repos), ...exactRepos(form.repos)];

/**
 * The spin row value of an approvals text as the form keeps it: 1–10, or 0 for none (empty, or
 * anything saving would drop).
 * @param {string} text
 */
export function approvalsValue(text) {
  const n = Number(String(text ?? "").trim());
  return String(text ?? "").trim() && Number.isInteger(n) && n >= 1 && n <= APPROVALS_MAX ? n : 0;
}

/**
 * The form text of a spin row value: "" for 0 (none), the number otherwise.
 * @param {number} value
 */
export const approvalsText = (value) => (Math.round(value) >= 1 ? String(Math.min(APPROVALS_MAX, Math.round(value))) : "");

/**
 * What a typed approvals entry means: a whole number 1–10, or 0 (none) for anything else.
 * @param {string} typed
 */
export function parseApprovals(typed) {
  const n = Number(String(typed ?? "").trim());
  if (!String(typed ?? "").trim() || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(APPROVALS_MAX, Math.round(n)));
}

/**
 * Keys of per-repo rows: a widget is kept while its key stays (focus and cursor too), and made
 * again when its repo comes or goes, or stops or starts being removable.
 * @param {{ repo: string, removable: boolean }[]} rows
 */
export const rowKeys = (rows) => rows.map((row) => `${row.repo.toLowerCase()}${row.removable ? "" : " fixed"}`);

/**
 * A folder row's text on commit: a leading ~ or ~/ becomes the home folder (Claude Desktop needs
 * an absolute path, the claude:// link carries it as typed); `ok` is false for any other
 * non-empty path that is not absolute.
 * @param {string} text
 * @param {string} home
 * @returns {{ path: string, ok: boolean }}
 */
export function folderPath(text, home) {
  const trimmed = String(text ?? "").trim();
  const path = /^~(?=\/|$)/.test(trimmed) ? trimmed.replace(/^~/, home.replace(/\/+$/, "")) || "/" : String(text ?? "");
  return { path, ok: isFolderPath(path) };
}

/**
 * Whether a folder row's text can be stored as it is: empty (no folder) or absolute.
 * @param {string} text
 */
export const isFolderPath = (text) => !String(text ?? "").trim() || String(text).trim().startsWith("/");

/**
 * The folders with every ~ or ~/ path expanded (what Save stores, whatever has the focus); other
 * values stay as they are. The same object when nothing changes.
 * @param {Record<string, string>} folders
 * @param {string} home
 * @returns {Record<string, string>}
 */
export function expandFolders(folders, home) {
  let out = folders;
  for (const [repo, value] of Object.entries(folders)) {
    const { path } = folderPath(value, home);
    if (path === value || !/^\s*~/.test(value)) continue;
    if (out === folders) out = { ...folders };
    out[repo] = path;
  }
  return out;
}

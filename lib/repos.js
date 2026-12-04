import { normalizeRepo } from "./settings.js";
import { plural, t } from "./i18n.js";

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function repoItem(repo, extra = {}) {
  const [owner, name] = repo.nameWithOwner.split("/");
  return {
    id: repo.nameWithOwner,
    owner,
    name,
    wildcard: false,
    openPrs: 0,
    totalPrs: repo.openPullRequests?.totalCount ?? null,
    archived: Boolean(repo.isArchived),
    isPrivate: Boolean(repo.isPrivate),
    description: repo.description ?? null,
    ...extra,
  };
}

function wildcardItem(owner) {
  return { id: `${owner}/*`, owner, name: "*", wildcard: true, openPrs: 0 };
}

function itemFor(id) {
  const [owner, name] = id.split("/");
  return name === "*" ? wildcardItem(owner) : { id, owner, name, wildcard: false, openPrs: 0 };
}

/**
 * Repositories worth offering without a query: those with your open PRs first,
 * then those with recent PRs, plus "owner/*" for every owner among them and you.
 */
export function buildSuggestions({ viewer, openRepos, recentRepos }) {
  const byId = new Map();
  for (const repo of openRepos) {
    const key = repo.nameWithOwner.toLowerCase();
    const item = byId.get(key) ?? repoItem(repo);
    item.openPrs++;
    byId.set(key, item);
  }
  for (const repo of recentRepos) {
    const key = repo.nameWithOwner.toLowerCase();
    if (!byId.has(key)) byId.set(key, repoItem(repo));
  }

  const repos = [...byId.values()].sort((a, b) => b.openPrs - a.openPrs);
  const owners = [];
  for (const o of [...repos.map((r) => r.owner), viewer].filter(Boolean)) {
    if (!owners.some((x) => same(x, o))) owners.push(o);
  }
  return { owners, items: [...owners.map(wildcardItem), ...repos] };
}

/** GitHub repository-search strings for what the user typed, or null when there is nothing to search. */
export function buildRepoSearch(text, owners) {
  const t = text.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "");
  if (t.includes("/")) {
    const [owner, part = ""] = t.split("/");
    if (!OWNER_RE.test(owner)) return null;
    return { scoped: part ? `user:${owner} ${part} in:name` : `user:${owner} sort:updated`, global: null };
  }
  if (t.length < 2) return null;
  const mine = owners.filter((o) => OWNER_RE.test(o)).map((o) => `user:${o}`);
  return { scoped: mine.length ? `${t} in:name ${mine.join(" ")}` : null, global: `${t} in:name` };
}

function matches(item, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^https?:\/\/(www\.)?github\.com\//, "");
  const id = item.id.toLowerCase();
  return item.wildcard ? id.startsWith(q.replace(/\*$/, "")) || item.owner.toLowerCase().includes(q) : id.includes(q);
}

export function coveringWildcard(id, selected) {
  const owner = id.split("/")[0];
  return selected.find((s) => s.endsWith("/*") && same(s.slice(0, -2), owner)) ?? null;
}

/**
 * Rows for the picker, which only adds: what you typed as an exact repo, then the suggested
 * repos that match, then GitHub search results. Selected repos, and repos a selected owner/*
 * covers, are left out.
 */
export function pickerItems({ query, suggestions, remote, selected }) {
  const q = query.trim();
  const seen = new Set(selected.map((s) => s.toLowerCase()));
  const rows = [];
  const push = (item, extra = {}) => {
    const key = item.id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (!item.wildcard && coveringWildcard(item.id, selected)) return;
    rows.push({ ...item, ...extra });
  };

  const exact = q ? normalizeRepo(q) : null;
  const hit = exact ? [...suggestions, ...remote].find((i) => same(i.id, exact)) : null;
  if (hit) push(hit);
  for (const item of suggestions) if (matches(item, q)) push(item);
  for (const item of remote) push(item, { remote: true });
  // A typed name nobody suggested goes last, so a prefix being typed never outranks real matches.
  if (exact && !hit) push(itemFor(exact), { manual: true });
  return rows;
}

/**
 * The selection entry a typed exact name already is, or the owner/* that already covers it; null otherwise.
 * @param {string} query
 * @param {string[]} selected
 * @returns {{ repo: string, by: string | null } | null}
 */
export function alreadySelected(query, selected) {
  const exact = query.trim() ? normalizeRepo(query) : null;
  if (!exact) return null;
  const chosen = selected.find((s) => same(s, exact));
  if (chosen) return { repo: chosen, by: null };
  const by = exact.endsWith("/*") ? null : coveringWildcard(exact, selected);
  return by ? { repo: exact, by } : null;
}

/**
 * The PR-count tag of a picker row: yours out of all open PRs, or all open PRs when none is yours.
 * counts says what "yours" means in the picker: "mine" (your PRs) or "review" (PRs to review).
 * @param {{ openPrs?: number, totalPrs?: number | null }} item
 * @param {"mine" | "review"} counts
 */
export function prCountTag({ openPrs = 0, totalPrs = null }, counts) {
  if (openPrs) {
    const key = totalPrs != null ? `repoTag.${counts}OfTotal` : `repoTag.${counts}`;
    return { accent: true, text: plural(key, openPrs, { total: totalPrs }) };
  }
  if (totalPrs) return { accent: false, text: plural("repoTag.openPrs", totalPrs) };
  return null;
}

/**
 * The tags at the end of a picker row: what kind of row it is, its PR count, whether it was
 * typed in, archived or private.
 * @returns {{ text: string, accent?: boolean, icon?: "lock", title?: string }[]}
 */
export function pickerTags(item, counts) {
  const tags = [];
  if (item.wildcard) tags.push({ text: t("repoTag.allRepos") });
  const count = prCountTag(item, counts);
  if (count) tags.push(count);
  if (item.manual) tags.push({ text: t("repoTag.manual") });
  if (item.archived) tags.push({ text: t("repoTag.archived") });
  if (item.isPrivate) tags.push({ text: "", icon: "lock", title: t("repoTag.private") });
  return tags;
}

export function toggleRepo(selected, id) {
  return selected.some((s) => same(s, id)) ? selected.filter((s) => !same(s, id)) : [...selected, id];
}

export { repoItem };

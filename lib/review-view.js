// View model of the popup's «На ревью» tab: pure functions, no DOM and no browser APIs.
import { rankQueue, sizeOf, reviewKind, waitAge, formatWait } from "./review.js";
import { fillTemplate, claudeLink, folderFor } from "./claude.js";
import { EMPTY_REVIEW_STATE, hidesApproved, authorHidden } from "./review-state.js";
import { timeAgo } from "./format.js";
import { getLanguage, plural, t } from "./i18n.js";
import { defaultPrompts, isDefaultPrompt } from "./settings.js";

/**
 * @typedef {{ key: string, url: string, repo: string, number: number, title: string } & Record<string, any>} ReviewPr
 * @typedef {{ pr: ReviewPr, group: string, hours: number }} QueueItem
 * @typedef {{ key: string, ignoredAt: string | null, title: string, url: string, repo: string, number: number }} HiddenPr
 * @typedef {{ key: string, login: string, hiddenAt: string | null, count: number }} HiddenAuthor
 * @typedef {{ sort: string, openSections: Set<string> }} ReviewViewBase
 * @typedef {ReviewViewBase & { status: "no-token" | "no-repos" | "loading" | "error" }} ReviewViewPending
 * @typedef {ReviewViewBase & {
 *   status: "ready",
 *   items: QueueItem[],
 *   waiting: ReviewPr[],
 *   hidden: HiddenPr[],
 *   hiddenAuthors: HiddenAuthor[],
 *   showOwner: boolean,
 *   now: number,
 * }} ReviewViewReady
 * @typedef {ReviewViewPending | ReviewViewReady} ReviewView
 * @typedef {{ divider: true, key: string, label: string, title: string, count: number }} QueueDivider
 * @typedef {{ divider: false, key: string, item: QueueItem }} QueueRow
 * @typedef {{ kind: "rerequest" | "wait" | "review" | "pushed", text: string, title?: string, age?: string }} MetaPart
 * @typedef {{ color: string, icon: "x" | "check" | "dot", title: string }} SideStatus
 * @typedef {{
 *   size: { text: string, title: string },
 *   review: SideStatus | null,
 *   threads: { count: number, title: string } | null,
 *   ci: SideStatus | null,
 * }} ReviewSide
 */

const SORT_IDS = ["need", "oldest", "newest", "unreviewed", "smallest"];

/** [id, label] of each review sort in the current language. @returns {[string, string][]} */
export const reviewSorts = () => SORT_IDS.map((id) => [id, t(`reviewSort.${id}`)]);

export const SECTIONS = ["waiting", "hidden"];

const UI_KEYS = { sort: "reviewSort", sections: "reviewSections" };

/** @param {unknown} v */
export const isSort = (v) => SORT_IDS.includes(v);

/**
 * Sort and open sections remembered between popup openings; bad or missing values fall back to defaults.
 * @returns {{ sort: string, openSections: Set<string> }}
 */
export function readReviewUi(storage = globalThis.localStorage) {
  const get = (key) => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  let sections = [];
  try {
    const parsed = JSON.parse(get(UI_KEYS.sections) ?? "[]");
    if (Array.isArray(parsed)) sections = parsed.filter((s) => SECTIONS.includes(s));
  } catch {
    // A corrupted value just means every section starts collapsed.
  }
  const sort = get(UI_KEYS.sort);
  return {
    sort: isSort(sort) ? sort : "need",
    openSections: new Set(sections),
  };
}

export function saveReviewUi(ui, storage = globalThis.localStorage) {
  try {
    storage.setItem(UI_KEYS.sort, ui.sort);
    storage.setItem(UI_KEYS.sections, JSON.stringify([...ui.openSections]));
  } catch {
    // Remembering the choice is a convenience; without storage the popup opens with defaults.
  }
}

/** Stored ignore list with not-yet-confirmed hides (true) and un-hides (false) applied on top. */
export function effectiveIgnored(ignored, overrides, reviewState) {
  const out = { ...(ignored ?? {}) };
  for (const [key, hidden] of overrides ?? []) {
    if (!hidden) {
      delete out[key];
      continue;
    }
    if (out[key]) continue;
    const pr = reviewState?.queue?.[key] ?? reviewState?.waiting?.[key];
    if (pr) out[key] = { ignoredAt: null, title: pr.title, url: pr.url, repo: pr.repo, number: pr.number };
  }
  return out;
}

/**
 * Stored hidden authors with not-yet-confirmed changes applied on top.
 * overrides: Map of lower-case login → { hidden, login }.
 * @returns {Record<string, { login: string, hiddenAt: string | null }>}
 */
export function effectiveHiddenAuthors(stored, overrides) {
  const out = { ...(stored ?? {}) };
  for (const [key, { hidden, login }] of overrides ?? []) {
    if (!hidden) delete out[key];
    else if (!out[key]) out[key] = { login, hiddenAt: null };
  }
  return out;
}

/** Number on the «На ревью» tab: PRs in the queue that are neither hidden nor left out as approved. */
export function reviewTabCount(reviewState, ignored, settings, hiddenAuthors) {
  return Object.values(reviewState?.queue ?? {}).filter(
    (pr) => !ignored?.[pr.key] && !hidesApproved(pr, settings) && !authorHidden(pr, hiddenAuthors),
  ).length;
}

const PROMPT_FIELDS = { review: "reviewPrompt", rereview: "rereviewPrompt", own: "ownPrompt" };

/**
 * Link that opens a new Claude Code session for the PR; kind "review" for others' PRs, "own" for mine.
 * A PR I already reviewed gets the re-review prompt. A default prompt comes in the current language.
 */
export function claudeLinkFor(settings, pr, kind = "review") {
  const prompt = kind === "own" ? "own" : reviewKind(pr) === "rerequest" ? "rereview" : "review";
  const stored = settings.claude[PROMPT_FIELDS[prompt]];
  const template = isDefaultPrompt(prompt, stored) ? defaultPrompts(getLanguage())[prompt] : stored;
  return claudeLink({ prompt: fillTemplate(template, pr), folder: folderFor(settings.claude.folders, pr.repo) });
}

/** «Мои PR» entries carry no author; the viewer is the author of their own PRs. */
export function ownClaudeLink(settings, pr, viewer) {
  return claudeLinkFor(settings, { ...pr, author: pr.author ?? viewer ?? "" }, "own");
}

/**
 * What the status bar of the tab should show. A missing token or repo list is already explained
 * by the empty state with its settings button, so the bar stays neutral instead of repeating it in red.
 */
export function reviewStatusSource(settings, reviewState) {
  const rs = { ...EMPTY_REVIEW_STATE, ...reviewState };
  if (!settings.token || !settings.review.repos.length) return { ...rs, lastError: null };
  return rs;
}

const ownerOf = (repo) => String(repo ?? "").split("/")[0].toLowerCase();
const tsOr = (iso, fallback) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : fallback;
};

/**
 * View model of the tab. status: "no-token" | "no-repos" | "loading" | "error" | "ready".
 * ui = { sort, openSections, overrides?, authorOverrides? }.
 * @returns {ReviewView}
 */
export function reviewView({ settings, reviewState, ignored, hiddenAuthors, ui, now = Date.now() }) {
  const rs = { ...EMPTY_REVIEW_STATE, ...reviewState };
  const base = { sort: ui.sort, openSections: ui.openSections };
  if (!settings.token) return { ...base, status: "no-token" };
  if (!settings.review.repos.length) return { ...base, status: "no-repos" };

  const hidden = effectiveIgnored(ignored, ui.overrides, rs);
  const authors = effectiveHiddenAuthors(hiddenAuthors, ui.authorOverrides);
  const shown = (pr) => !hidden[pr.key] && !authorHidden(pr, authors);
  const active = Object.values(rs.queue).filter((pr) => shown(pr) && !hidesApproved(pr, settings));
  const waitingPrs = Object.values(rs.waiting).filter((pr) => shown(pr) && !rs.queue[pr.key]);
  const hiddenList = Object.entries(hidden)
    .map(([key, entry]) => ({ key, ...entry }))
    .sort((a, b) => tsOr(b.ignoredAt, Infinity) - tsOr(a.ignoredAt, Infinity) || (a.key < b.key ? -1 : 1));

  const openPrs = [...Object.values(rs.queue), ...Object.values(rs.waiting).filter((pr) => !rs.queue[pr.key])];
  const hiddenAuthorList = Object.entries(authors)
    .map(([key, entry]) => ({ key, ...entry, count: openPrs.filter((pr) => pr.author?.toLowerCase() === key).length }))
    .sort((a, b) => tsOr(b.hiddenAt, Infinity) - tsOr(a.hiddenAt, Infinity) || (a.key < b.key ? -1 : 1));

  if (!rs.lastCheck && !active.length && !waitingPrs.length) return { ...base, status: rs.lastError ? "error" : "loading" };

  const items = rankQueue(active, ui.sort, now, settings);

  // PRs with commits after my review are the ones worth a look first.
  const waiting = waitingPrs.sort(
    (a, b) =>
      Number(Boolean(b.firstCommitAfterMyReview)) - Number(Boolean(a.firstCommitAfterMyReview)) ||
      tsOr(b.updatedAt, 0) - tsOr(a.updatedAt, 0),
  );

  const owners = new Set([...active, ...waiting, ...hiddenList].map((p) => ownerOf(p.repo)));
  return {
    ...base,
    status: "ready",
    items,
    waiting,
    hidden: hiddenList,
    hiddenAuthors: hiddenAuthorList,
    showOwner: owners.size > 1,
    now,
  };
}

/** "name #12", or "owner/name #12" when the list mixes owners. */
export function repoRef(repo, number, showOwner) {
  const name = showOwner ? repo : String(repo).split("/").pop();
  return `${name} #${number}`;
}

export const CI_DOT = {
  FAILURE: ["red", "ci.failure"],
  ERROR: ["red", "ci.error"],
  PENDING: ["yellow", "ci.pending"],
  EXPECTED: ["yellow", "ci.expected"],
};

/**
 * Right side of a row: size, then ✕ or ✓, unanswered threads and a red or yellow CI dot.
 * @returns {ReviewSide}
 */
export function reviewSide(pr) {
  const files = pr.changedFiles ?? 0;
  const changes = pr.changesRequestedBy ?? [];
  const approved = pr.approvedBy ?? [];
  let review = null;
  if (changes.length) review = { color: "red", icon: "x", title: t("prStatus.changesRequestedBy", { authors: changes.join(", ") }) };
  else if (approved.length) review = { color: "green", icon: "check", title: t("prStatus.approvedBy", { authors: approved.join(", ") }) };
  const th = pr.threads ?? {};
  let threads = null;
  if (th.unanswered > 0) {
    const resolved = th.resolved ?? 0;
    const title = t("reviewPr.threads", { resolved, total: resolved + (th.unresolved ?? 0), unanswered: th.unanswered });
    threads = { count: th.unanswered, title };
  }
  const dot = CI_DOT[pr.ci];
  return {
    size: { text: sizeOf(pr), title: `+${pr.additions} −${pr.deletions}, ${plural("reviewPr.files", files)}` },
    review,
    threads,
    ci: dot ? { color: dot[0], icon: "dot", title: t(dot[1]) } : null,
  };
}

/** When the review was asked again (or the author pushed after your review), and your last review. */
export function rerequestTitle(pr, now) {
  const asked = pr.requestedAt && Date.parse(pr.requestedAt) > Date.parse(pr.myLastReviewAt);
  const parts = [];
  if (asked) parts.push(t("reviewPr.rerequested", { time: timeAgo(pr.requestedAt, now) }));
  else if (pr.firstCommitAfterMyReview) parts.push(t("reviewPr.pushedAfterReview", { time: timeAgo(pr.firstCommitAfterMyReview, now) }));
  parts.push(t("reviewPr.lastReview", { time: timeAgo(pr.myLastReviewAt, now) }));
  return parts.join(" · ");
}

/**
 * Line 2 of a queue row after repo and author: «ре-ревью» for a re-review, then the wait.
 * @returns {MetaPart[]}
 */
export function queueMeta(item, now) {
  const parts = [];
  if (reviewKind(item.pr) === "rerequest") {
    parts.push({ kind: "rerequest", text: t("reviewPr.rerequest"), title: rerequestTitle(item.pr, now) });
  }
  parts.push({
    kind: "wait",
    text: t("reviewPr.waiting", { time: formatWait(item.hours) }),
    title: t("reviewPr.waitingForYou"),
    age: waitAge(item.hours),
  });
  return parts;
}

export const MY_REVIEW = {
  CHANGES_REQUESTED: "reviewPr.youRequestedChanges",
  COMMENTED: "reviewPr.youCommented",
};

/**
 * Line 2 of a «Ждут автора» row after repo and author: your last review, then «новые коммиты».
 * @returns {MetaPart[]}
 */
export function waitingMeta(pr, now) {
  const what = MY_REVIEW[pr.myLastReviewState] ?? "reviewPr.yourReview";
  const parts = [{ kind: "review", text: t(what, { time: timeAgo(pr.myLastReviewAt, now) }) }];
  if (pr.firstCommitAfterMyReview) parts.push({ kind: "pushed", text: t("reviewPr.newCommits") });
  return parts;
}

/** Groups of «Нужнее всего» that open with a divider: [label key, tooltip key or ""]. */
export const DIVIDERS = {
  approved: ["reviewPr.enoughApprovals", ""],
  changes: ["reviewPr.changesRequested", "reviewPr.changesRequestedHint"],
};

/**
 * The queue as list rows: under «Нужнее всего» a divider with its count opens the approved and
 * the changes-requested groups.
 * @param {QueueItem[]} items
 * @returns {(QueueDivider | QueueRow)[]}
 */
export function queueRows(items, sort) {
  const opened = new Set();
  const rows = [];
  for (const item of items) {
    const divider = sort === "need" ? DIVIDERS[item.group] : null;
    if (divider && !opened.has(item.group)) {
      opened.add(item.group);
      const [label, title] = divider;
      const count = items.filter((i) => i.group === item.group).length;
      rows.push({ divider: true, key: `divider:${item.group}`, label: t(label), title: title && t(title), count });
    }
    rows.push({ divider: false, key: item.pr.key, item });
  }
  return rows;
}

/** The hint under «Скрытые»: how hidden PRs and hidden authors come back. */
export function hiddenHint(view) {
  return [
    view.hidden.length && t("reviewPr.hiddenPrsHint"),
    view.hiddenAuthors.length && t("reviewPr.hiddenAuthorsHint"),
  ]
    .filter(Boolean)
    .join(" ");
}

/** "3 PR", or "нет открытых PR" for a hidden author with nothing open. */
export const authorPrCount = (count) => (count ? plural("reviewPr.authorPrs", count) : t("reviewPr.authorNoPrs"));

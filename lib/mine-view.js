// View model of the popup's «Мои PR» tab: pure functions, no DOM and no browser APIs.
import { prMatchesRepo } from "./settings.js";
import { unreadTotal } from "./diff.js";
import { timeAgo } from "./format.js";
import { t } from "./i18n.js";
import { sortMine } from "./mine-sort.js";

/**
 * @typedef {{ key: string, url: string, repo: string, number: number, title: string } & Record<string, any>} MinePr
 * @typedef {{ repo: string, prs: MinePr[] }} RepoGroup
 * @typedef {{ status: "setup" | "loading" | "error" } | { status: "ready", active: RepoGroup[], quiet: RepoGroup[] }} MineView
 * @typedef {{ kind: "comment" | "approve" | "changes", icon: "comment" | "check" | "x", count: number, title: string }} UnreadPill
 * @typedef {{ color: string, icon: "x" | "check" | "eye" | "dot", title: string, fresh?: boolean }} PrStatus
 */

/**
 * Groups in the order of the settings; a wildcard expands into the matching repos that have PRs.
 * @returns {{ active: RepoGroup[], quiet: RepoGroup[] }}
 */
export function groupByRepo(repos, prs, sort) {
  const list = Object.values(prs);
  const groups = new Map();
  const add = (repo) => {
    const k = repo.toLowerCase();
    if (!groups.has(k)) groups.set(k, { repo, prs: [] });
  };

  for (const configured of repos) {
    if (!configured.endsWith("/*")) {
      add(list.find((p) => p.repo.toLowerCase() === configured.toLowerCase())?.repo ?? configured);
      continue;
    }
    const owned = [...new Set(list.filter((p) => prMatchesRepo(p.repo, configured)).map((p) => p.repo))].sort();
    if (owned.length) owned.forEach(add);
    else add(configured);
  }
  for (const pr of list) groups.get(pr.repo.toLowerCase())?.prs.push(pr);

  for (const g of groups.values()) g.prs = sortMine(g.prs, sort);

  const all = [...groups.values()];
  return { active: all.filter((g) => g.prs.length), quiet: all.filter((g) => !g.prs.length) };
}

/**
 * What the tab shows: setup hint, loading, nothing under an error, or the repo groups.
 * @returns {MineView}
 */
export function mineView({ settings, state, sort }) {
  if (!settings.token || !settings.repos.length) return { status: "setup" };
  const { active, quiet } = groupByRepo(settings.repos, state.prs ?? {}, sort);
  if (!active.length && !state.lastCheck) return { status: state.lastError ? "error" : "loading" };
  return { status: "ready", active, quiet };
}

/** @returns {PrStatus | null} */
export function reviewStatus(pr) {
  if (pr.reviewDecision === "CHANGES_REQUESTED" || (!pr.reviewDecision && pr.changesRequestedBy?.length)) {
    return { color: "red", icon: "x", title: t("prStatus.changesRequestedBy", { authors: pr.changesRequestedBy?.join(", ") || "—" }) };
  }
  if (pr.reviewDecision === "APPROVED" || (!pr.reviewDecision && pr.approvedBy?.length)) {
    return { color: "green", icon: "check", title: t("prStatus.approvedBy", { authors: pr.approvedBy?.join(", ") || "—" }) };
  }
  if (pr.reviewDecision === "REVIEW_REQUIRED") {
    const title = pr.approvedBy?.length
      ? t("prStatus.awaitingReviewApprovedBy", { authors: pr.approvedBy.join(", ") })
      : t("prStatus.awaitingReview");
    return { color: "grey", icon: "eye", title };
  }
  return null;
}

const CI = {
  SUCCESS: ["green", "ci.success"],
  FAILURE: ["red", "ci.failure"],
  ERROR: ["red", "ci.error"],
  PENDING: ["yellow", "ci.pending"],
  EXPECTED: ["yellow", "ci.expected"],
};

/** A CI dot; fresh when the CI result is unread. @returns {PrStatus | null} */
export function ciStatus(pr) {
  const entry = CI[pr.ci?.state];
  if (!entry) return null;
  return { color: entry[0], icon: "dot", title: t(entry[1]), fresh: Boolean(pr.unread?.ci) };
}

/** @returns {UnreadPill[]} */
export function unreadPills(unread) {
  if (!unread) return [];
  /** @type {UnreadPill[]} */
  const pills = [
    { kind: "comment", icon: "comment", count: unread.comments, title: t("minePr.newComments") },
    { kind: "approve", icon: "check", count: unread.approvals, title: t("minePr.newApprovals") },
    { kind: "changes", icon: "x", count: unread.changes, title: t("minePr.newChanges") },
  ];
  return pills.filter((p) => p.count);
}

/** Unread counts of a repo group and the number of its PRs with red CI. */
export function repoSummary(prs) {
  const sum = { comments: 0, approvals: 0, changes: 0 };
  for (const pr of prs) {
    sum.comments += pr.unread?.comments ?? 0;
    sum.approvals += pr.unread?.approvals ?? 0;
    sum.changes += pr.unread?.changes ?? 0;
  }
  const failing = prs.filter((pr) => pr.ci?.state === "FAILURE" || pr.ci?.state === "ERROR").length;
  return { pills: unreadPills(sum), failing };
}

export const isUnread = (pr) => unreadTotal(pr.unread) > 0;

/** "#12 · черновик · обновлён 3 ч назад" */
export function prMeta(pr, now = Date.now()) {
  return [`#${pr.number}`, pr.isDraft && t("minePr.draft"), t("minePr.updated", { time: timeAgo(pr.updatedAt, now) })]
    .filter(Boolean)
    .join(" · ");
}

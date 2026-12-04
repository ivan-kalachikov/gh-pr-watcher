import { unreadTotal } from "./diff.js";
import { t } from "./i18n.js";

const MINE_SORT_IDS = ["need", "updated", "newest", "oldest"];

/** [id, label] of each «Мои PR» sort in the current language. @returns {[string, string][]} */
export const mineSorts = () => MINE_SORT_IDS.map((id) => [id, t(`mineSort.${id}`)]);

export const isMineSort = (v) => MINE_SORT_IDS.includes(v);

const RED_CI = new Set(["FAILURE", "ERROR"]);

/** «Нужнее всего» tiers: 0 unread, 1 changes requested or red CI, 2 the rest. */
function needTier(pr) {
  if (unreadTotal(pr.unread) > 0) return 0;
  if (pr.reviewDecision === "CHANGES_REQUESTED" || RED_CI.has(pr.ci?.state)) return 1;
  return 2;
}

const byUpdated = (a, b) => b.updatedAt.localeCompare(a.updatedAt);

const COMPARE = {
  need: (a, b) => needTier(a) - needTier(b) || byUpdated(a, b),
  updated: byUpdated,
  newest: (a, b) => b.number - a.number,
  oldest: (a, b) => a.number - b.number,
};

/** A sorted copy of one repo group's PRs; drafts always go after ready PRs. */
export function sortMine(prs, sort) {
  const compare = COMPARE[sort] ?? COMPARE.need;
  return [...prs].sort(
    (a, b) => Number(Boolean(a.isDraft)) - Number(Boolean(b.isDraft)) || compare(a, b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

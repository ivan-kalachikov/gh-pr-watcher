// The «Мои PR» list as flat row models (MineTab.vue, RepoGroup.vue and MinePr.vue). Each row has a
// stable key, so the St list updates rows in place and keeps focus and scroll. Pure: no gi://.
import { ciStatus, isUnread, prMeta, repoSummary, reviewStatus, unreadPills } from "../../../lib/mine-view.js";
import { plural, t } from "../../../lib/i18n.js";

/**
 * @typedef {import("../../../lib/mine-view.js").MinePr} MinePr
 * @typedef {import("../../../lib/mine-view.js").MineView} MineView
 * @typedef {import("../../../lib/mine-view.js").UnreadPill} UnreadPill
 * @typedef {import("../../../lib/mine-view.js").PrStatus} PrStatus
 * @typedef {{ label: string, action: "settings" | "clear-search", section?: string }} EmptyButton
 * @typedef {{ kind: "empty", key: string, text: string, button: EmptyButton | null }} EmptyRow
 * @typedef {{
 *   kind: "group", key: string, repo: string, owner: string, name: string, open: boolean,
 *   pills: UnreadPill[], failing: { count: number, title: string } | null, count: { text: string, title: string },
 * }} GroupRow
 * @typedef {{
 *   kind: "pr", key: string, group: string, pr: MinePr, title: string, meta: string, unread: boolean,
 *   draft: boolean, pills: UnreadPill[], review: PrStatus | null, ci: PrStatus | null,
 * }} PrRow
 * @typedef {{ kind: "quiet", key: string, label: string, repos: string[] }} QuietRow
 * @typedef {EmptyRow | GroupRow | PrRow | QuietRow} MineRow
 */

export const groupKey = (repo) => `group:${String(repo).toLowerCase()}`;

/**
 * @param {MineView} view the filtered view (filterMineView)
 * @param {{
 *   settings: { token: string },
 *   collapsed: Set<string>,
 *   searching: boolean,
 *   searchCollapsed?: Set<string>,
 *   nothingFound?: boolean,
 *   now?: number,
 * }} options collapsed = stored collapsed repos; searchCollapsed = groups closed during this search
 * @returns {MineRow[]}
 */
export function mineRows(view, { settings, collapsed, searching, searchCollapsed = new Set(), nothingFound = false, now = Date.now() }) {
  if (nothingFound) {
    return [
      {
        kind: "empty",
        key: "empty:nothing-found",
        text: t("search.nothingFound"),
        button: { label: t("search.clear"), action: "clear-search" },
      },
    ];
  }
  if (view.status === "setup") {
    const section = settings.token ? "mine" : "general";
    return [
      {
        kind: "empty",
        key: "empty:setup",
        text: t("emptyState.mineSetup"),
        button: { label: t("links.openSettings"), action: "settings", section },
      },
    ];
  }
  if (view.status === "loading") return [{ kind: "empty", key: "empty:loading", text: t("emptyState.loading"), button: null }];
  if (view.status !== "ready") return []; // the status line explains the error

  /** @type {MineRow[]} */
  const rows = [];
  for (const group of view.active) {
    const key = groupKey(group.repo);
    // While searching every group with a match opens; the stored collapsed repos stay as they are.
    const open = searching ? !searchCollapsed.has(group.repo) : !collapsed.has(group.repo);
    const [owner, ...rest] = group.repo.split("/");
    const summary = repoSummary(group.prs);
    rows.push({
      kind: "group",
      key,
      repo: group.repo,
      owner,
      name: rest.join("/"),
      open,
      pills: summary.pills,
      failing: summary.failing ? { count: summary.failing, title: plural("mineTab.ciFailed", summary.failing) } : null,
      count: { text: String(group.prs.length), title: t("mineTab.openPrs") },
    });
    if (!open) continue;
    for (const pr of group.prs) {
      rows.push({
        kind: "pr",
        key: `pr:${pr.key}`,
        group: key,
        pr,
        title: pr.title,
        meta: prMeta(pr, now),
        unread: isUnread(pr),
        draft: Boolean(pr.isDraft),
        pills: unreadPills(pr.unread),
        review: reviewStatus(pr),
        ci: ciStatus(pr),
      });
    }
  }
  if (!view.active.length) rows.push({ kind: "empty", key: "empty:none", text: t("emptyState.mineNone"), button: null });
  if (view.quiet.length) rows.push({ kind: "quiet", key: "quiet", label: t("mineTab.quiet"), repos: view.quiet.map((g) => g.repo) });
  return rows;
}

/**
 * The row to focus after the list changed under the focused one: the same key when it is still
 * there, else the next row that survived (in the old order), else the closest one before it.
 * @param {string[]} before keys before the update
 * @param {string[]} after keys after the update
 * @param {string | null} focused key of the focused row, or null
 * @returns {string | null}
 */
export function focusAfterUpdate(before, after, focused) {
  if (focused === null) return null;
  const kept = new Set(after);
  if (kept.has(focused)) return focused;
  const at = before.indexOf(focused);
  if (at === -1) return after[0] ?? null;
  for (let i = at + 1; i < before.length; i++) if (kept.has(before[i])) return before[i];
  for (let i = at - 1; i >= 0; i--) if (kept.has(before[i])) return before[i];
  return after[0] ?? null;
}

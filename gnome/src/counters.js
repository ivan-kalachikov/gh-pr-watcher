// Numbers next to the panel icon. Pure: no gi:// imports.
import { reviewTabCount } from "../../lib/review-view.js";
import { withDefaults } from "../../lib/settings.js";

/** The counter kinds, in panel order. */
export const PANEL_KINDS = ["comments", "approvals", "reviews"];

const count = (n) => (Number.isFinite(n) && n > 0 ? n : 0);

/**
 * Unread comments and approvals on «Мои PR», the «На ревью» tab count, and whether an unread
 * change request or CI failure should turn the icon red.
 * @returns {{ comments: number, approvals: number, reviews: number, alert: boolean }}
 */
export function panelCounters({ settings, state, reviewState, ignored, hiddenAuthors } = {}) {
  let comments = 0;
  let approvals = 0;
  let alert = false;
  for (const pr of Object.values(state?.prs ?? {})) {
    const unread = pr?.unread;
    if (!unread) continue;
    comments += count(unread.comments);
    approvals += count(unread.approvals);
    if (count(unread.changes) || unread.ci === "failure") alert = true;
  }
  const reviews = reviewTabCount(reviewState, ignored ?? {}, withDefaults(settings), hiddenAuthors ?? {});
  return { comments, approvals, reviews, alert };
}

/**
 * The counters the panel shows: those switched on in `settings.gnome.panel` and above zero.
 * @returns {{ kind: "comments" | "approvals" | "reviews", text: string }[]}
 */
export function panelItems(counters, settings) {
  const panel = withDefaults(settings).gnome.panel;
  return PANEL_KINDS.filter((kind) => panel[kind] && count(counters?.[kind]) > 0).map((kind) => ({
    kind,
    text: counters[kind] > 99 ? "99+" : String(counters[kind]),
  }));
}

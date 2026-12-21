// The «На ревью» list as flat row models (ReviewTab.vue, ReviewRow.vue, ReviewSide.vue and
// ReviewSection.vue). Each row has a stable key, so the St list updates rows in place and keeps
// focus and scroll. Also where the keyboard focus goes after a hide or an undo. Pure: no gi://.
import { authorPrCount, hiddenHint, queueMeta, queueRows, repoRef, reviewSide, waitingMeta } from "../../../lib/review-view.js";
import { t } from "../../../lib/i18n.js";

/**
 * @typedef {import("../../../lib/review-view.js").ReviewView} ReviewView
 * @typedef {import("../../../lib/review-view.js").ReviewPr} ReviewPr
 * @typedef {import("../../../lib/review-view.js").MetaPart} MetaPart
 * @typedef {import("../../../lib/review-view.js").ReviewSide} ReviewSide
 * @typedef {import("./rows.js").EmptyRow} EmptyRow
 * @typedef {"queue" | "waiting" | "hidden"} ReviewList
 * @typedef {{ kind: "divider", key: string, list: "queue", label: string, title: string, count: number, first: boolean }} DividerRow
 * @typedef {{
 *   kind: "review", key: string, list: "queue" | "waiting", pr: ReviewPr, title: string, ref: string, repo: string,
 *   author: string, side: ReviewSide, meta: MetaPart[],
 * }} ReviewRow
 * @typedef {{ kind: "section", key: string, list: ReviewList, section: string, title: string, count: number, open: boolean }} SectionRow
 * @typedef {{ kind: "hint", key: string, list: ReviewList, section: string, text: string, unhideAll: string | null }} HintRow
 * @typedef {{ kind: "hidden-author", key: string, list: "hidden", login: string, label: string, count: string }} HiddenAuthorRow
 * @typedef {{ kind: "hidden-pr", key: string, list: "hidden", prKey: string, ref: string, repo: string, title: string, url: string }} HiddenPrRow
 * @typedef {{ kind: "done", key: string, text: string }} DoneRow
 * @typedef {EmptyRow | DividerRow | ReviewRow | SectionRow | HintRow | HiddenAuthorRow | HiddenPrRow | DoneRow} ReviewListRow
 */

export const reviewKey = (prKey) => `rv:${prKey}`;
export const hiddenPrKey = (prKey) => `hid:${prKey}`;
export const hiddenAuthorKey = (login) => `author:${String(login).toLowerCase()}`;

/** A queue or «Ждут автора» row. @returns {ReviewRow} */
function reviewRow(pr, list, meta, showOwner) {
  return {
    kind: "review",
    key: reviewKey(pr.key),
    list,
    pr,
    title: pr.title,
    ref: repoRef(pr.repo, pr.number, showOwner),
    repo: pr.repo,
    author: pr.author ? String(pr.author) : "",
    side: reviewSide(pr),
    meta,
  };
}

/**
 * @param {ReviewView} view the filtered view (filterReviewView)
 * @param {{
 *   searching: boolean,
 *   searchClosed?: Set<string>,
 *   nothingFound?: boolean,
 * }} options searchClosed = sections closed during this search (the stored ones stay as they are)
 * @returns {ReviewListRow[]}
 */
export function reviewRows(view, { searching, searchClosed = new Set(), nothingFound = false }) {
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
  if (view.status === "no-token") {
    return [
      {
        kind: "empty",
        key: "empty:no-token",
        text: t("emptyState.reviewNoToken"),
        button: { label: t("links.openSettings"), action: "settings", section: "general" },
      },
    ];
  }
  if (view.status === "no-repos") {
    return [
      {
        kind: "empty",
        key: "empty:no-repos",
        text: t("setup.review"),
        button: { label: t("links.openSettings"), action: "settings", section: "review" },
      },
    ];
  }
  if (view.status === "loading") return [{ kind: "empty", key: "empty:loading", text: t("emptyState.loading"), button: null }];
  if (view.status !== "ready") return []; // the status line explains the error

  /** @type {ReviewListRow[]} */
  const rows = [];
  if (!view.items.length) {
    if (!searching) rows.push({ kind: "done", key: "empty:done", text: t("emptyState.reviewDone") });
  } else {
    for (const row of queueRows(view.items, view.sort)) {
      if (row.divider) {
        const { key, label, title, count } = row;
        rows.push({ kind: "divider", key, list: "queue", label, title, count, first: rows.length === 0 });
      } else {
        rows.push(reviewRow(row.item.pr, "queue", queueMeta(row.item, view.now), view.showOwner));
      }
    }
  }

  // While searching both sections show open; one closed during the search stays closed until the query changes.
  const isOpen = (section) => (searching ? !searchClosed.has(section) : view.openSections.has(section));

  if (view.waiting.length) {
    const open = isOpen("waiting");
    rows.push({
      kind: "section",
      key: "section:waiting",
      list: "waiting",
      section: "waiting",
      title: t("reviewTab.waiting"),
      count: view.waiting.length,
      open,
    });
    if (open) {
      rows.push({
        kind: "hint",
        key: "hint:waiting",
        list: "waiting",
        section: "waiting",
        text: t("reviewTab.waitingHint"),
        unhideAll: null,
      });
      for (const pr of view.waiting) rows.push(reviewRow(pr, "waiting", waitingMeta(pr, view.now), view.showOwner));
    }
  }

  const hiddenCount = view.hidden.length + view.hiddenAuthors.length;
  if (hiddenCount) {
    const open = isOpen("hidden");
    rows.push({
      kind: "section",
      key: "section:hidden",
      list: "hidden",
      section: "hidden",
      title: t("reviewTab.hiddenSection"),
      count: hiddenCount,
      open,
    });
    if (open) {
      // «Вернуть все» would also return what the search left out, so it goes while searching.
      const unhideAll = hiddenCount > 1 && !searching ? t("reviewTab.unhideAll") : null;
      rows.push({ kind: "hint", key: "hint:hidden", list: "hidden", section: "hidden", text: hiddenHint(view), unhideAll });
      for (const author of view.hiddenAuthors) {
        rows.push({
          kind: "hidden-author",
          key: hiddenAuthorKey(author.key),
          list: "hidden",
          login: author.login,
          label: t("reviewTab.allPrsBy"),
          count: authorPrCount(author.count),
        });
      }
      for (const entry of view.hidden) {
        rows.push({
          kind: "hidden-pr",
          key: hiddenPrKey(entry.key),
          list: "hidden",
          prKey: entry.key,
          ref: repoRef(entry.repo, entry.number, view.showOwner),
          repo: entry.repo,
          title: entry.title,
          url: entry.url,
        });
      }
    }
  }
  return rows;
}

/** Rows that take the keyboard focus after a hide (their link, or «Вернуть» of a hidden author). */
const FOCUS_KINDS = new Set(["review", "hidden-pr", "hidden-author"]);

/**
 * Where the focus goes when a keyboard action removes the row `key`: the next row of the same list
 * (the queue, «Ждут автора» or «Скрытые») that `accept` allows, else the previous one, else null.
 * ReviewTab.vue's nextFocus.
 * @param {ReviewListRow[]} rows the rows before the action
 * @param {string} key
 * @param {(row: ReviewListRow) => boolean} [accept]
 * @returns {string | null}
 */
export function nextFocusKey(rows, key, accept = () => true) {
  const at = rows.findIndex((row) => row.key === key);
  if (at === -1) return null;
  const list = /** @type {any} */ (rows[at]).list;
  const fits = (row) => row.list === list && FOCUS_KINDS.has(row.kind) && accept(row);
  for (let i = at + 1; i < rows.length && /** @type {any} */ (rows[i]).list === list; i++) if (fits(rows[i])) return rows[i].key;
  for (let i = at - 1; i >= 0 && /** @type {any} */ (rows[i]).list === list; i--) if (fits(rows[i])) return rows[i].key;
  return null;
}

/**
 * After hiding `login`, their other rows go too: the focus moves to a row by someone else.
 * @param {string} login
 * @returns {(row: ReviewListRow) => boolean}
 */
export const byOthers = (login) => {
  const lower = String(login).toLowerCase();
  return (row) => row.kind !== "review" || row.author.toLowerCase() !== lower;
};

// What the drop-down menu shows, computed from the stored data the way the Chrome popup's App.vue
// does it. Pure: no gi:// imports, so Vitest covers it.
import { markAllRead, markRead, totalUnread } from "../../../lib/diff.js";
import { mineSorts } from "../../../lib/mine-sort.js";
import { mineView } from "../../../lib/mine-view.js";
import { statusLine } from "../../../lib/popup-ui.js";
import { EMPTY_REVIEW_STATE } from "../../../lib/review-state.js";
import {
  effectiveHiddenAuthors,
  effectiveIgnored,
  reviewSorts,
  reviewStatusSource,
  reviewTabCount,
  reviewView,
} from "../../../lib/review-view.js";
import { filterMineView, filterReviewView, mineMatches, parseQuery, reviewMatches } from "../../../lib/search.js";
import { withDefaults } from "../../../lib/settings.js";
import { t } from "../../../lib/i18n.js";

/** Storage keys the menu reads (usePopupData's). */
export const MENU_KEYS = ["settings", "state", "reviewState", "reviewIgnored", "reviewHiddenAuthors"];

/**
 * The stored values with defaults filled in, as usePopupData gives them to the Vue popup.
 * @param {Record<string, any>} raw storage.local.get(MENU_KEYS)
 */
export function popupData(raw = {}) {
  return {
    settings: withDefaults(raw.settings),
    state: { prs: {}, ...raw.state },
    reviewState: { ...EMPTY_REVIEW_STATE, ...raw.reviewState },
    ignored: raw.reviewIgnored ?? {},
    hiddenAuthors: raw.reviewHiddenAuthors ?? {},
  };
}

/**
 * The stored state with the read marks the background has not stored yet (useMineRead):
 * pending = keys marked one by one, all = "mark all read" sent.
 * @param {{ prs: Record<string, any> }} state
 * @param {{ pending?: Iterable<string>, all?: boolean }} [read]
 */
export function withReadMarks(state, read = {}) {
  if (read.all) return { ...state, prs: markAllRead(state.prs) };
  const pending = [...(read.pending ?? [])];
  if (!pending.length) return state;
  return { ...state, prs: pending.reduce(markRead, state.prs) };
}

/** Stands in for the token in the list views while the keyring cannot be read; never sent anywhere. */
const KEYRING_UNREADABLE = "(keyring unreadable)";

/** A tab counter: "99+" past 99. */
export const badge = (n) => (n > 99 ? "99+" : String(n));

/**
 * The status line, or the keyring error: without the token the stored error can only say that
 * the token is missing, so a failing keyring wins (it is an auth problem, fixed on General).
 * @returns {{ error: { message: string, settingsLink: boolean, section: string | null } | null, text: string, title: string }}
 */
export function statusFor(settings, source, secretError, now = Date.now()) {
  if (secretError) return { error: { message: secretError, settingsLink: true, section: "general" }, text: "", title: "" };
  return statusLine(settings, source, now);
}

/**
 * The two tab counters: unread and the review queue, or while searching what each tab finds.
 * @returns {Record<"mine" | "review", { text: string, title: string, accent: boolean } | null>}
 */
export function tabCounters({ unread, queued, matches }) {
  if (matches) {
    return {
      mine: { text: badge(matches.mine), title: t("search.matches"), accent: false },
      review: { text: badge(matches.review), title: t("search.matches"), accent: false },
    };
  }
  return {
    mine: unread ? { text: badge(unread), title: t("tabs.unread"), accent: true } : null,
    review: queued ? { text: badge(queued), title: t("tabs.queued"), accent: false } : null,
  };
}

/**
 * Everything the header, the search field, the status line and the lists need.
 * @param {{
 *   data: ReturnType<typeof popupData> | null,
 *   secretError?: string | null,
 *   tab: "mine" | "review",
 *   query: string,
 *   mineSort: string,
 *   reviewUi: { sort: string, openSections: Set<string>, overrides?: Map<string, boolean>, authorOverrides?: Map<string, any> },
 *   read?: { pending?: Iterable<string>, all?: boolean },
 *   now?: number,
 * }} input
 */
export function menuModel({ data, secretError = null, tab, query, mineSort, reviewUi, read, now = Date.now() }) {
  if (!data) return { loaded: false, tab };
  const { settings, reviewState, ignored, hiddenAuthors } = data;
  const state = withReadMarks(data.state, read);

  // An unreadable keyring hides the token, not the lists: they show what is stored under the
  // keyring banner (as offline), not the "add a token" setup hint.
  const listSettings = secretError && !settings.token ? { ...settings, token: KEYRING_UNREADABLE } : settings;
  const mine = mineView({ settings: listSettings, state, sort: mineSort });
  const review = reviewView({ settings: listSettings, reviewState, ignored, hiddenAuthors, ui: reviewUi, now });

  // One query for both tabs, only while a tab has a list to search.
  const searchShown = mine.status === "ready" || review.status === "ready";
  const searchQuery = searchShown ? parseQuery(query) : null;
  const searching = searchQuery !== null;
  const viewer = state.viewer ?? null;
  const mineFound = filterMineView(mine, searchQuery, viewer);
  const reviewFound = filterReviewView(review, searchQuery);
  const matches = searching ? { mine: mineMatches(mineFound), review: reviewMatches(reviewFound) } : null;

  let nothingFound = false;
  if (searching) {
    nothingFound =
      tab === "mine"
        ? mineFound.status === "ready" && !mineFound.active.length
        : reviewFound.status === "ready" &&
          !reviewFound.items.length &&
          !reviewFound.waiting.length &&
          !reviewFound.hidden.length &&
          !reviewFound.hiddenAuthors.length;
  }

  const unread = totalUnread(state.prs);
  const queued = settings.review.repos.length
    ? reviewTabCount(
        reviewState,
        effectiveIgnored(ignored, reviewUi.overrides, reviewState),
        settings,
        effectiveHiddenAuthors(hiddenAuthors, reviewUi.authorOverrides),
      )
    : 0;

  const source = tab === "review" ? reviewStatusSource(settings, reviewState) : state;
  const sort =
    tab === "mine"
      ? { shown: mine.status === "ready" && mine.active.length > 0, sorts: mineSorts(), current: mineSort }
      : { shown: review.status === "ready" && review.items.length > 0, sorts: reviewSorts(), current: reviewUi.sort };

  return {
    loaded: true,
    tab,
    query,
    settings,
    state,
    viewer,
    mine,
    mineFound,
    review,
    reviewFound,
    ignored,
    hiddenAuthors,
    reviewState,
    searchShown,
    searching,
    matches,
    nothingFound,
    unread,
    queued,
    counters: tabCounters({ unread, queued, matches }),
    markAllShown: tab === "mine" && unread > 0,
    status: statusFor(settings, source, secretError, now),
    sort,
  };
}

/**
 * The label of the chosen sort (the first one when the stored id is unknown).
 * @param {[string, string][]} sorts
 * @param {string} current
 */
export const sortLabel = (sorts, current) => (sorts.find(([id]) => id === current) ?? sorts[0])?.[1] ?? "";

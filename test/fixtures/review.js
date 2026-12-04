import { withDefaults } from "../../lib/settings.js";
import { reviewView } from "../../lib/review-view.js";

export const NOW = Date.parse("2026-11-12T12:00:00Z");
export const hoursAgo = (h, now = NOW) => new Date(now - h * 3600 * 1000).toISOString();

let seq = 0;

/** A review PR as the background stores it; `now` moves the default times. */
export function pr(o = {}, now = NOW) {
  seq++;
  const repo = o.repo ?? "o/r";
  const number = o.number ?? seq;
  return {
    key: `${repo}#${number}`,
    id: `PR_${seq}`,
    repo,
    number,
    title: `PR ${seq}`,
    url: `https://github.com/${repo}/pull/${number}`,
    author: "alice",
    createdAt: hoursAgo(100, now),
    updatedAt: hoursAgo(1, now),
    isDraft: false,
    reviewDecision: null,
    additions: 50,
    deletions: 50,
    changedFiles: 3,
    ci: null,
    requestedAt: hoursAgo(10, now),
    myLastReviewAt: null,
    myLastReviewState: null,
    firstCommitAfterMyReview: null,
    approvedBy: [],
    changesRequestedBy: [],
    changesPendingAuthor: false,
    reviewedByOthers: true,
    threads: { resolved: 0, unresolved: 0, unanswered: 0, answered: 0 },
    ...o,
  };
}

export const byKey = (...prs) => Object.fromEntries(prs.map((p) => [p.key, p]));
export const settings = (o = {}) => withDefaults({ token: "t", review: { repos: ["o/r"] }, ...o });
export const showApproved = settings({ review: { repos: ["o/r"], showApproved: true } });
export const ui = (o = {}) => ({ sort: "need", openSections: new Set(), overrides: new Map(), ...o });
export const ignoredEntry = (p, at) => ({ ignoredAt: at, title: p.title, url: p.url, repo: p.repo, number: p.number });

/**
 * The tab's view model at NOW for these PRs.
 * @param {{ queue?: object[], waiting?: object[], ignored?: object, hiddenAuthors?: object, s?: object, u?: object, state?: object }} [o]
 */
export const view = ({ queue = [], waiting = [], ignored = {}, hiddenAuthors = {}, s = settings(), u = ui(), state = {} } = {}) =>
  reviewView({
    settings: s,
    reviewState: { queue: byKey(...queue), waiting: byKey(...waiting), lastCheck: hoursAgo(0), ...state },
    ignored,
    hiddenAuthors,
    ui: u,
    now: NOW,
  });

export function memoryStorage(init = {}) {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

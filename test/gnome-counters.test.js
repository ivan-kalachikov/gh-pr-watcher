import { test } from "vitest";
import assert from "node:assert/strict";
import { panelCounters, panelItems } from "../gnome/src/counters.js";
import { byKey, pr, settings, showApproved } from "./fixtures/review.js";

const unread = (o = {}) => ({ comments: 0, approvals: 0, changes: 0, ci: null, ...o });
const mine = (number, u = {}) => ({ key: `o/r#${number}`, repo: "o/r", number, unread: unread(u) });

const counters = (o = {}) =>
  panelCounters({
    settings: settings(),
    state: { prs: {} },
    reviewState: { queue: {} },
    ignored: {},
    hiddenAuthors: {},
    ...o,
  });

test("panel counters sum unread comments and approvals and count the review queue", () => {
  const queue = [
    pr({ number: 1 }),
    pr({ number: 2, author: "bob" }),
    pr({ number: 3 }),
    pr({ number: 4, approvedBy: ["carol"] }), // enough approvals: left out unless shown
  ];
  const result = counters({
    state: { prs: byKey(mine(10, { comments: 2, approvals: 1 }), mine(11, { comments: 3 }), mine(12)) },
    reviewState: { queue: byKey(...queue) },
    ignored: { [queue[2].key]: { ignoredAt: null } },
    hiddenAuthors: { bob: { login: "Bob", hiddenAt: null } },
  });
  assert.deepEqual(result, { comments: 5, approvals: 1, reviews: 1, alert: false });

  assert.equal(counters({ settings: showApproved, reviewState: { queue: byKey(...queue) } }).reviews, 4);
});

test("panel counters survive missing and partial data", () => {
  assert.deepEqual(panelCounters({}), { comments: 0, approvals: 0, reviews: 0, alert: false });
  assert.deepEqual(counters({ state: { prs: { a: { key: "a" }, b: { key: "b", unread: { comments: 1 } } } } }), {
    comments: 1,
    approvals: 0,
    reviews: 0,
    alert: false,
  });
});

test("alert when a change request or CI failure is unread", () => {
  assert.equal(counters({ state: { prs: byKey(mine(1, { changes: 1 })) } }).alert, true);
  assert.equal(counters({ state: { prs: byKey(mine(1, { ci: "failure" })) } }).alert, true);
  assert.equal(counters({ state: { prs: byKey(mine(1, { ci: "success", comments: 4 })) } }).alert, false);
});

test("panel items follow the panel settings, hide zeros and cap at 99+", () => {
  const all = { comments: 3, approvals: 0, reviews: 120, alert: false };
  assert.deepEqual(panelItems(all, settings()), [
    { kind: "comments", text: "3" },
    { kind: "reviews", text: "99+" },
  ]);
  assert.deepEqual(panelItems(all, settings({ gnome: { panel: { comments: false } } })), [{ kind: "reviews", text: "99+" }]);
  assert.deepEqual(panelItems({ comments: 0, approvals: 0, reviews: 0 }, undefined), []);
});

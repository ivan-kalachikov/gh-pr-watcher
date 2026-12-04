import { test } from "node:test";
import assert from "node:assert/strict";
import { MINE_SORTS, isMineSort, sortMine } from "../lib/mine-sort.js";

const pr = (number, extra = {}) => ({
  key: `o/r#${number}`,
  number,
  isDraft: false,
  updatedAt: "2026-12-01T00:00:00Z",
  reviewDecision: null,
  ci: { state: "SUCCESS" },
  ...extra,
  unread: extra.unread === undefined && "unread" in extra ? undefined : { comments: 0, approvals: 0, changes: 0, ci: null, ...extra.unread },
});
const order = (prs, sort) => sortMine(prs, sort).map((p) => p.number);

test("drafts go last under every sort", () => {
  const prs = [
    pr(1, { isDraft: true, updatedAt: "2026-12-03T00:00:00Z", unread: { comments: 2 } }),
    pr(2, { updatedAt: "2026-12-01T00:00:00Z" }),
    pr(3, { isDraft: true, updatedAt: "2026-12-02T00:00:00Z" }),
    pr(4, { updatedAt: "2026-11-30T00:00:00Z" }),
  ];
  assert.deepEqual(order(prs, "need"), [2, 4, 1, 3]);
  assert.deepEqual(order(prs, "updated"), [2, 4, 1, 3]);
  assert.deepEqual(order(prs, "newest"), [4, 2, 3, 1]);
  assert.deepEqual(order(prs, "oldest"), [2, 4, 1, 3]);
});

test("need: unread, then changes requested or red CI, then the rest", () => {
  const prs = [
    pr(1, { updatedAt: "2026-12-05T00:00:00Z" }),
    pr(2, { reviewDecision: "CHANGES_REQUESTED", updatedAt: "2026-12-01T00:00:00Z" }),
    pr(3, { ci: { state: "FAILURE" }, updatedAt: "2026-12-02T00:00:00Z" }),
    pr(4, { unread: { approvals: 1 }, updatedAt: "2026-11-01T00:00:00Z" }),
    pr(5, { ci: { state: "ERROR" }, updatedAt: "2026-11-02T00:00:00Z" }),
  ];
  assert.deepEqual(order(prs, "need"), [4, 3, 2, 5, 1]);
});

test("updated, newest and oldest ignore unread and status", () => {
  const prs = [
    pr(10, { updatedAt: "2026-12-01T00:00:00Z", unread: { comments: 1 } }),
    pr(30, { updatedAt: "2026-12-03T00:00:00Z" }),
    pr(20, { updatedAt: "2026-12-02T00:00:00Z", ci: { state: "FAILURE" } }),
  ];
  assert.deepEqual(order(prs, "updated"), [30, 20, 10]);
  assert.deepEqual(order(prs, "newest"), [30, 20, 10]);
  assert.deepEqual(order(prs, "oldest"), [10, 20, 30]);
});

test("missing ci, equal times and an unknown sort fall back safely", () => {
  const prs = [pr(2, { ci: undefined }), pr(1, { ci: { state: null } }), pr(3, { unread: undefined })];
  assert.deepEqual(order(prs, "need"), [1, 2, 3], "equal keys keep a stable order by PR key");
  assert.deepEqual(order(prs, "bogus"), order(prs, "need"));
  const input = [pr(2), pr(1)];
  sortMine(input, "oldest");
  assert.deepEqual(input.map((p) => p.number), [2, 1], "the input array is not mutated");
});

test("isMineSort knows exactly the picker's ids", () => {
  assert.deepEqual(MINE_SORTS.map(([id]) => id), ["need", "updated", "newest", "oldest"]);
  assert.equal(MINE_SORTS[0][1], "Нужнее всего");
  assert.ok(isMineSort("oldest"));
  assert.ok(!isMineSort("smallest"));
  assert.ok(!isMineSort(null));
});

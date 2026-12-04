import { test } from "vitest";
import assert from "node:assert/strict";
import { withDefaults } from "../lib/settings.js";
import { groupByRepo, mineView, reviewStatus, ciStatus, unreadPills, repoSummary, prMeta } from "../lib/mine-view.js";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const unread = (o = {}) => ({ comments: 0, approvals: 0, changes: 0, ci: null, ...o });
const mine = (repo, number, o = {}) => ({
  key: `${repo}#${number}`,
  repo,
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  isDraft: false,
  updatedAt: "2026-12-04T10:00:00Z",
  reviewDecision: null,
  ci: { state: "SUCCESS" },
  unread: unread(),
  ...o,
});
const byKey = (...prs) => Object.fromEntries(prs.map((p) => [p.key, p]));

test("groupByRepo keeps the settings order, expands wildcards and lists repos without PRs as quiet", () => {
  const prs = byKey(mine("acme/zeta", 1), mine("Acme/Alpha", 2), mine("o/r", 3), mine("acme/zeta", 4, { isDraft: true }));
  const { active, quiet } = groupByRepo(["o/r", "x/empty", "acme/*", "none/*"], prs, "need");
  assert.deepEqual(
    active.map((g) => [g.repo, g.prs.map((p) => p.number)]),
    [
      ["o/r", [3]],
      ["Acme/Alpha", [2]],
      ["acme/zeta", [1, 4]],
    ],
  );
  assert.deepEqual(
    quiet.map((g) => g.repo),
    ["x/empty", "none/*"],
  );
});

test("groupByRepo uses the repo name as GitHub spells it", () => {
  const { active } = groupByRepo(["o/R"], byKey(mine("O/r", 1)), "need");
  assert.equal(active[0].repo, "O/r");
});

test("mineView: setup without a token or repos, loading before the first check, nothing under an error", () => {
  const state = { prs: {}, lastCheck: null, lastError: null };
  assert.equal(mineView({ settings: withDefaults({ repos: ["o/r"] }), state, sort: "need" }).status, "setup");
  assert.equal(mineView({ settings: withDefaults({ token: "t" }), state, sort: "need" }).status, "setup");
  const s = withDefaults({ token: "t", repos: ["o/r"] });
  assert.equal(mineView({ settings: s, state, sort: "need" }).status, "loading");
  assert.equal(mineView({ settings: s, state: { ...state, lastError: { kind: "api", message: "x" } }, sort: "need" }).status, "error");
  const ready = mineView({ settings: s, state: { ...state, lastCheck: "2026-12-04T11:00:00Z" }, sort: "need" });
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.active, []);
  assert.deepEqual(
    ready.quiet.map((g) => g.repo),
    ["o/r"],
  );
});

test("review status: changes requested over approval, «Ждёт ревью» with the approvals so far", () => {
  assert.deepEqual(reviewStatus(mine("o/r", 1, { reviewDecision: "CHANGES_REQUESTED", changesRequestedBy: ["bob"] })), {
    color: "red",
    icon: "x",
    title: "Просят изменения: bob",
  });
  assert.equal(reviewStatus(mine("o/r", 1, { approvedBy: ["bob", "carol"] })).title, "Апрув: bob, carol");
  assert.equal(reviewStatus(mine("o/r", 1, { reviewDecision: "APPROVED" })).title, "Апрув: —");
  assert.equal(
    reviewStatus(mine("o/r", 1, { reviewDecision: "REVIEW_REQUIRED", approvedBy: ["bob"] })).title,
    "Ждёт ревью (апрув: bob)",
  );
  assert.equal(reviewStatus(mine("o/r", 1)), null);
});

test("CI status: a coloured dot, outlined while the result is unread", () => {
  assert.deepEqual(ciStatus(mine("o/r", 1, { ci: { state: "FAILURE" } })), { color: "red", icon: "dot", title: "CI упал", fresh: false });
  assert.equal(ciStatus(mine("o/r", 1, { ci: { state: "SUCCESS" }, unread: unread({ ci: "success" }) })).fresh, true);
  assert.equal(ciStatus(mine("o/r", 1, { ci: null })), null);
});

test("unread pills show only non-zero counts, comments first", () => {
  assert.deepEqual(
    unreadPills(unread({ comments: 2, changes: 1 })).map((p) => [p.kind, p.count, p.title]),
    [
      ["comment", 2, "Новые комментарии"],
      ["changes", 1, "Новые запросы изменений"],
    ],
  );
  assert.deepEqual(unreadPills(undefined), []);
});

test("repoSummary adds up unread counts and counts PRs with red CI", () => {
  const sum = repoSummary([
    mine("o/r", 1, { unread: unread({ comments: 1 }), ci: { state: "FAILURE" } }),
    mine("o/r", 2, { unread: unread({ comments: 2, approvals: 1 }), ci: { state: "ERROR" } }),
    mine("o/r", 3, { unread: undefined }),
  ]);
  assert.deepEqual(
    sum.pills.map((p) => [p.kind, p.count]),
    [
      ["comment", 3],
      ["approve", 1],
    ],
  );
  assert.equal(sum.failing, 2);
});

test("prMeta: number, draft and last update", () => {
  assert.equal(prMeta(mine("o/r", 7), NOW), "#7 · обновлён 2 ч назад");
  assert.equal(prMeta(mine("o/r", 7, { isDraft: true }), NOW), "#7 · черновик · обновлён 2 ч назад");
});

import { test } from "vitest";
import assert from "node:assert/strict";
import { normalizeRepo, prMatchesRepo, withDefaults } from "../lib/settings.js";
import { describeChange, describeReviewRequest, timeAgo } from "../lib/format.js";

test("repos normalize from names, URLs and wildcards", () => {
  assert.equal(normalizeRepo(" VirtoCommerce/vc-frontend "), "VirtoCommerce/vc-frontend");
  assert.equal(normalizeRepo("https://github.com/VirtoCommerce/vc-module-x.git"), "VirtoCommerce/vc-module-x");
  assert.equal(normalizeRepo("https://github.com/o/r/pull/12"), "o/r");
  assert.equal(normalizeRepo("VirtoCommerce/*"), "VirtoCommerce/*");
  assert.equal(normalizeRepo("not a repo"), null);
  assert.equal(normalizeRepo("vc-frontend"), null);
});

test("wildcard repo matches every repo of the owner", () => {
  assert.ok(prMatchesRepo("VirtoCommerce/vc-frontend", "virtocommerce/*"));
  assert.ok(!prMatchesRepo("Other/vc-frontend", "VirtoCommerce/*"));
  assert.ok(prMatchesRepo("o/R", "O/r"));
});

test("defaults merge nested notify flags", () => {
  const s = withDefaults({ notify: { ciSuccess: true } });
  assert.equal(s.notify.ciSuccess, true);
  assert.equal(s.notify.comments, true);
  assert.equal(s.intervalMin, 2);
});

test("notification groups a PR's events and links the single comment", () => {
  const pr = { repo: "o/vc-frontend", number: 5, title: "Fix cart", url: "pr-url" };
  const ev = (id, kind, author) => ({ id, kind, author, url: `u/${id}` });

  const many = describeChange({
    pr,
    events: [ev("1", "comment", "bob"), ev("2", "comment", "bob"), ev("3", "approved", "alice")],
    ci: "failure",
  });
  assert.equal(many.title, "vc-frontend#5 · Fix cart");
  assert.equal(many.message, "✅ Апрув: alice\n💬 2 новых комментария: bob\n❌ CI упал");
  assert.equal(many.url, "pr-url");

  const one = describeChange({ pr, events: [ev("9", "comment", "bob")], ci: null });
  assert.equal(one.message, "💬 1 новый комментарий: bob");
  assert.equal(one.url, "u/9");
});

test("review and claude settings get defaults and merge partially", () => {
  const d = withDefaults({});
  assert.deepEqual(d.review, {
    repos: [],
    includeTeams: false,
    showApproved: false,
    approvals: {},
    notify: { requested: false, rerequested: false },
  });
  assert.equal(d.claude.reviewPrompt, "Сделай ревью pull request {url}");
  assert.equal(
    d.claude.rereviewPrompt,
    "Сделай повторное ревью pull request {url}: проверь, как учтены мои прошлые замечания, и посмотри изменения после моего последнего ревью",
  );
  assert.equal(d.claude.ownPrompt, "Разбери комментарии ревьюеров в моём pull request {url} и предложи, что исправить");
  assert.deepEqual(d.claude.folders, {});

  assert.deepEqual(withDefaults({ review: { notify: { rerequested: true } } }).review.notify, {
    requested: false,
    rerequested: true,
  });
  assert.deepEqual(withDefaults({ review: { repos: "x" } }).review.repos, []);
  assert.deepEqual(withDefaults({ claude: { folders: ["x"] } }).claude.folders, {});
});

test("gnome.panel defaults to all three counters on and merges partially", () => {
  assert.deepEqual(withDefaults({}).gnome, { panel: { comments: true, approvals: true, reviews: true } });
  assert.deepEqual(withDefaults({ gnome: { panel: { approvals: false } } }).gnome.panel, {
    comments: true,
    approvals: false,
    reviews: true,
  });
  assert.deepEqual(withDefaults({ gnome: "x" }).gnome.panel, { comments: true, approvals: true, reviews: true });
  assert.deepEqual(withDefaults({ gnome: { panel: { reviews: "no", extra: true } } }).gnome.panel, {
    comments: true,
    approvals: true,
    reviews: true,
  });
});

test("approvals keep only owner/name keys with an integer from 1 to 10", () => {
  const approvals = {
    "o/r": 2,
    "O/one": 1,
    "o/ten": 10,
    "o/zero": 0,
    "o/str": "2",
    "o/big": 11,
    "o/neg": -1,
    "o/frac": 1.5,
    "o/nan": NaN,
    "o/null": null,
    "o/*": 3,
    "not a repo": 2,
    "https://github.com/o/x": 2,
  };
  assert.deepEqual(withDefaults({ review: { approvals } }).review.approvals, { "o/r": 2, "O/one": 1, "o/ten": 10 });
  assert.deepEqual(withDefaults({ review: { approvals: [3] } }).review.approvals, {});
  assert.deepEqual(withDefaults({ review: { approvals: "o/r" } }).review.approvals, {});
  assert.notEqual(withDefaults({ review: { approvals } }).review.approvals, approvals);
});

test("review request notification titles like describeChange and names the kind", () => {
  const pr = { repo: "o/vc-frontend", number: 5, title: "Fix cart", url: "pr-url", author: "bob" };
  const first = describeReviewRequest({ pr, kind: "requested" });
  assert.equal(first.title, "vc-frontend#5 · Fix cart");
  assert.equal(first.message, "Ваше ревью запрошено · bob");
  assert.equal(first.url, "pr-url");

  const again = describeReviewRequest({ pr, kind: "rerequested" });
  assert.equal(again.message, "Запрошено повторное ревью · bob");

  const long = describeReviewRequest({ pr: { ...pr, title: "x".repeat(200) }, kind: "requested" });
  assert.equal(long.title.length, 80);
  assert.ok(long.title.endsWith("…"));
});

test("review request notification names a deleted author ghost", () => {
  const pr = { repo: "o/r", number: 1, title: "t", url: "u", author: null };
  assert.equal(describeReviewRequest({ pr, kind: "requested" }).message, "Ваше ревью запрошено · ghost");
});

test("timeAgo switches to months and years for old dates", () => {
  const now = Date.parse("2026-11-12T12:00:00Z");
  const daysAgo = (d) => new Date(now - d * 86_400_000).toISOString();
  assert.equal(timeAgo(daysAgo(2), now), "2 дня назад");
  assert.equal(timeAgo(daysAgo(30), now), "30 дней назад");
  assert.equal(timeAgo(daysAgo(31), now), "1+ месяц назад");
  assert.equal(timeAgo(daysAgo(300), now), "9+ месяцев назад");
  assert.equal(timeAgo(daysAgo(365), now), "1+ год назад");
  assert.equal(timeAgo(daysAgo(800), now), "2+ года назад");
});

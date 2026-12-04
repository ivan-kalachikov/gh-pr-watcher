import { test } from "vitest";
import assert from "node:assert/strict";
import { withDefaults } from "../lib/settings.js";
import { mineView } from "../lib/mine-view.js";
import { parseQuery, matchesPr, filterMineView, filterReviewView, mineMatches, reviewMatches } from "../lib/search.js";
import { pr, view, ignoredEntry, hoursAgo, settings, showApproved } from "./fixtures/review.js";

const mine = (repo, number, o = {}) => ({
  key: `${repo}#${number}`,
  repo,
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  isDraft: false,
  updatedAt: "2026-12-04T10:00:00Z",
  ci: { state: "SUCCESS" },
  ...o,
});
const byKey = (...prs) => Object.fromEntries(prs.map((p) => [p.key, p]));
const find = (text, p) => matchesPr(parseQuery(text), p);

test("an empty or blank query is no query", () => {
  assert.equal(parseQuery(""), null);
  assert.equal(parseQuery("   \t "), null);
  assert.equal(parseQuery(undefined), null);
});

test("a query is split into lower-case words; a lone number, with or without #, is also a PR number", () => {
  assert.deepEqual(parseQuery("  Fix   Cart "), { number: null, words: ["fix", "cart"] });
  assert.deepEqual(parseQuery("412"), { number: 412, words: ["412"] });
  assert.deepEqual(parseQuery(" #412 "), { number: 412, words: ["#412"] });
  assert.deepEqual(parseQuery("412 cart"), { number: null, words: ["412", "cart"] });
  assert.deepEqual(parseQuery("#"), { number: null, words: ["#"] });
});

test("a number finds the PR with that number", () => {
  const p = pr({ number: 412, title: "Fix cart", repo: "acme/shop" });
  assert.ok(find("412", p));
  assert.ok(find("#412", p));
  assert.equal(find("41", p), false);
  assert.equal(find("4120", p), false);
});

test("a number also finds a PR that has it in its title", () => {
  assert.ok(find("412", pr({ number: 7, title: "Revert #412" })));
  assert.ok(find("#412", pr({ number: 7, title: "Revert #412" })));
});

test("every word must be in the title, the repository or the author, whatever the case", () => {
  const p = pr({ number: 9, title: "Fix the Cart totals", repo: "Acme/Shop-Front", author: "Bob" });
  assert.ok(find("cart", p));
  assert.ok(find("CART fix", p));
  assert.ok(find("shop-front", p));
  assert.ok(find("acme/shop", p));
  assert.ok(find("bob totals", p));
  assert.equal(find("cart refund", p), false);
  assert.equal(find("alice", p), false);
});

test("a word does not match across two fields", () => {
  const p = pr({ title: "Fix cart", repo: "acme/shop", author: "bob" });
  assert.equal(find("cartacme", p), false);
  assert.equal(find("cart\nacme", p), true, "two words, each in its own field");
});

test("a PR with no author is found by its title and repository; the author can be given", () => {
  const p = mine("acme/shop", 3, { title: "Add search" });
  assert.ok(find("search shop", p));
  assert.equal(find("ivan", p), false);
  assert.ok(matchesPr(parseQuery("ivan search"), p, "Ivan"));
});

test("«Мои PR»: groups keep only matching PRs, groups without a match and the quiet repos go", () => {
  const s = withDefaults({ token: "t", repos: ["acme/shop", "acme/api", "acme/empty"] });
  const state = {
    prs: byKey(mine("acme/shop", 1, { title: "Fix cart" }), mine("acme/shop", 2, { title: "Add search" }), mine("acme/api", 3, { title: "Cart API" })),
    lastCheck: "2026-12-04T11:00:00Z",
  };
  const full = mineView({ settings: s, state, sort: "need" });

  const cart = filterMineView(full, parseQuery("cart"), "ivan");
  assert.equal(cart.status, "ready");
  assert.deepEqual(
    cart.status === "ready" && cart.active.map((g) => [g.repo, g.prs.map((p) => p.number)]),
    [
      ["acme/shop", [1]],
      ["acme/api", [3]],
    ],
  );
  assert.deepEqual(cart.status === "ready" && cart.quiet, []);
  assert.equal(mineMatches(cart), 2);

  assert.equal(mineMatches(filterMineView(full, parseQuery("#2"), "ivan")), 1);
  assert.equal(mineMatches(filterMineView(full, parseQuery("ivan"), "ivan")), 3, "the viewer is the author of their own PRs");
  assert.equal(mineMatches(filterMineView(full, parseQuery("nothing"), "ivan")), 0);
  assert.equal(filterMineView(full, parseQuery("nothing"), "ivan").status, "ready");
});

test("«Мои PR»: no query or a view that is not ready stays as it is", () => {
  const s = withDefaults({ token: "t", repos: ["acme/shop"] });
  const full = mineView({ settings: s, state: { prs: byKey(mine("acme/shop", 1)), lastCheck: "2026-12-04T11:00:00Z" }, sort: "need" });
  assert.equal(filterMineView(full, null, "ivan"), full);
  const setup = { status: "setup" };
  assert.equal(filterMineView(setup, parseQuery("x"), "ivan"), setup);
  assert.equal(mineMatches(setup), 0);
  assert.equal(mineMatches(full), 1);
});

test("«На ревью»: the queue, «Ждут автора» and the hidden PRs keep their matches", () => {
  const a = pr({ number: 101, title: "Fix cart totals", requestedAt: hoursAgo(30) });
  const b = pr({ number: 102, title: "Refactor search", requestedAt: hoursAgo(20) });
  const w1 = pr({ number: 201, title: "Cart badge", myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" });
  const w2 = pr({ number: 202, title: "Docs", myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" });
  const h1 = pr({ number: 301, title: "Cart cleanup" });
  const h2 = pr({ number: 302, title: "Typos" });
  const full = view({
    queue: [a, b, h1, h2],
    waiting: [w1, w2],
    ignored: { [h1.key]: ignoredEntry(h1, hoursAgo(1)), [h2.key]: ignoredEntry(h2, hoursAgo(2)) },
    hiddenAuthors: { carol: { login: "carol", hiddenAt: hoursAgo(1) }, dave: { login: "Dave", hiddenAt: hoursAgo(2) } },
  });

  const cart = filterReviewView(full, parseQuery("cart"));
  assert.equal(cart.status, "ready");
  if (cart.status !== "ready" || full.status !== "ready") return;
  assert.deepEqual(
    cart.items.map((i) => i.pr.number),
    [101],
  );
  assert.deepEqual(
    cart.waiting.map((p) => p.number),
    [201],
  );
  assert.deepEqual(
    cart.hidden.map((h) => h.number),
    [301],
  );
  assert.deepEqual(cart.hiddenAuthors, []);
  assert.equal(reviewMatches(cart), 3);
  assert.equal(cart.sort, full.sort);
  assert.equal(cart.showOwner, full.showOwner);

  const dave = filterReviewView(full, parseQuery("dave"));
  assert.deepEqual(
    dave.status === "ready" && dave.hiddenAuthors.map((h) => h.login),
    ["Dave"],
    "a hidden author is found by login",
  );
  assert.equal(reviewMatches(dave), 0, "a hidden author is not a PR");

  assert.equal(reviewMatches(filterReviewView(full, parseQuery("302"))), 1);
  assert.equal(reviewMatches(filterReviewView(full, parseQuery("alice"))), 4, "a hidden entry keeps no author");
  assert.equal(reviewMatches(full), 6);
});

test("«На ревью»: the dividers of «Нужнее всего» count only the matches", async () => {
  const { queueRows } = await import("../lib/review-view.js");
  const ok = pr({ number: 1, title: "Cart one", approvedBy: ["x"], reviewDecision: "APPROVED", requestedAt: hoursAgo(5) });
  const ok2 = pr({ number: 2, title: "Other", approvedBy: ["x"], reviewDecision: "APPROVED", requestedAt: hoursAgo(6) });
  const fresh = pr({ number: 3, title: "Cart two", requestedAt: hoursAgo(7) });
  const full = view({ queue: [ok, ok2, fresh], s: showApproved });
  const cart = filterReviewView(full, parseQuery("cart"));
  if (cart.status !== "ready") throw new Error("not ready");
  const dividers = queueRows(cart.items, cart.sort).filter((r) => r.divider);
  assert.deepEqual(
    dividers.map((d) => d.divider && d.count),
    [1],
  );
});

test("«На ревью»: no query or a view that is not ready stays as it is", () => {
  const full = view({ queue: [pr()] });
  assert.equal(filterReviewView(full, null), full);
  const pending = view({ s: settings({ token: "" }) });
  assert.equal(filterReviewView(pending, parseQuery("x")), pending);
  assert.equal(reviewMatches(pending), 0);
});

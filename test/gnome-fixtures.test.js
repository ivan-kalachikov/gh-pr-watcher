import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { panelCounters } from "../gnome/src/counters.js";
import { withDefaults } from "../lib/settings.js";
import { badgeFor } from "../lib/badge.js";
import { mineView } from "../lib/mine-view.js";
import { reviewView } from "../lib/review-view.js";

const load = (key) => JSON.parse(readFileSync(new URL(`../gnome/test/fixtures/storage/${key}.json`, import.meta.url), "utf8"));
const [settings, state, reviewState, ignored, hiddenAuthors] = ["settings", "state", "reviewState", "reviewIgnored", "reviewHiddenAuthors"].map(load);

test("the nested-shell fixtures are stored settings: no token, repos and review repos set", () => {
  assert.equal(settings.token, "");
  assert.deepEqual(withDefaults(settings), settings);
  assert.ok(settings.repos.length && settings.review.repos.length);
});

test("the nested-shell fixtures give every counter and an alert", () => {
  assert.deepEqual(panelCounters({ settings, state, reviewState, ignored, hiddenAuthors }), {
    comments: 5,
    approvals: 3,
    reviews: 5,
    alert: true,
  });
  assert.equal(badgeFor(state, withDefaults(settings)).text, "10");
});

test("the fixtures render through the popup view models", () => {
  const now = Date.parse("2026-12-21T09:00:00Z");
  const mine = mineView({ settings: withDefaults({ ...settings, token: "t" }), state, sort: "need", now });
  assert.equal(mine.status, "ready");
  const review = reviewView({
    settings: withDefaults({ ...settings, token: "t" }),
    reviewState,
    ignored,
    hiddenAuthors,
    ui: { sort: "need", openSections: new Set(), overrides: new Map() },
    now,
  });
  assert.equal(review.status, "ready");
  assert.equal(review.items.filter((item) => item.pr).length, 5);
  assert.equal(review.waiting.length, 1);
  assert.equal(review.hidden.length, 1);
  assert.equal(review.hiddenAuthors.length, 1);
});

import { test } from "vitest";
import assert from "node:assert/strict";
import { withDefaults } from "../lib/settings.js";
import {
  readTab,
  saveTab,
  readMineSort,
  saveMineSort,
  readCollapsed,
  saveCollapsed,
  statusLine,
  errorSection,
  autoRefreshDue,
} from "../lib/popup-ui.js";
import { memoryStorage } from "./fixtures/review.js";

const throwing = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("quota");
  },
};

test("the open tab is kept under popupTab and falls back to «Мои PR»", () => {
  const storage = memoryStorage();
  assert.equal(readTab(storage), "mine");
  saveTab("review", storage);
  assert.deepEqual(storage.data, { popupTab: "review" });
  assert.equal(readTab(storage), "review");
  assert.equal(readTab(memoryStorage({ popupTab: "bogus" })), "mine");
  assert.equal(readTab(throwing), "mine");
  assert.doesNotThrow(() => saveTab("review", throwing));
});

test("the «Мои PR» sort is kept under mineSort and falls back to «Нужнее всего»", () => {
  const storage = memoryStorage();
  assert.equal(readMineSort(storage), "need");
  saveMineSort("oldest", storage);
  assert.deepEqual(storage.data, { mineSort: "oldest" });
  assert.equal(readMineSort(storage), "oldest");
  assert.equal(readMineSort(memoryStorage({ mineSort: "bogus" })), "need");
  assert.equal(readMineSort(throwing), "need");
});

test("collapsed repos are kept under collapsedRepos", () => {
  const storage = memoryStorage();
  saveCollapsed("o/a", true, storage);
  saveCollapsed("o/b", true, storage);
  saveCollapsed("o/a", false, storage);
  assert.deepEqual(storage.data, { collapsedRepos: JSON.stringify(["o/b"]) });
  assert.deepEqual([...readCollapsed(storage)], ["o/b"]);
  assert.deepEqual([...readCollapsed(memoryStorage({ collapsedRepos: "{oops" }))], []);
  assert.deepEqual([...readCollapsed(throwing)], []);
  assert.doesNotThrow(() => saveCollapsed("o/a", true, throwing));
});

test("the status line tells when the last check ran, for whom, how often, and the API budget in its title", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const s = withDefaults({ intervalMin: 5 });
  const line = statusLine(s, { lastCheck: "2026-12-04T11:57:00Z", viewer: "ivan", rateLimit: { remaining: 4321 } }, now);
  assert.deepEqual(line, {
    error: null,
    text: "Проверено 3 мин назад · ivan · каждые 5 мин",
    title: "Осталось запросов к API: 4321",
  });
  assert.equal(statusLine(s, { lastCheck: null }, now).text, "Проверено никогда · каждые 5 мин");
  assert.equal(statusLine(s, {}, now).title, "");
});

test("an error replaces the status line; setup and auth errors link to the settings", () => {
  assert.deepEqual(statusLine(withDefaults(), { lastError: { kind: "auth", message: "Токен отклонён" } }).error, {
    message: "Токен отклонён",
    settingsLink: true,
    section: "general",
  });
  assert.equal(statusLine(withDefaults(), { lastError: { kind: "setup", message: "x" } }).error.settingsLink, true);
  assert.equal(statusLine(withDefaults(), { lastError: { kind: "api", message: "x" } }).error.settingsLink, false);
});

test("a settings link opens the tab that fixes the error", () => {
  assert.equal(errorSection({ kind: "auth" }), "general");
  assert.equal(errorSection({ kind: "setup", step: "token" }), "general");
  assert.equal(errorSection({ kind: "setup", step: "mine" }), "mine");
  assert.equal(errorSection({ kind: "setup", step: "review" }), "review");
  assert.equal(errorSection({ kind: "setup" }), null, "a setup error stored before steps existed");
  assert.equal(errorSection({ kind: "api" }), null);
  assert.equal(errorSection(null), null);
});

test("the popup refreshes on open when a tab with repos was never checked or is older than a minute", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const fresh = "2026-12-04T11:59:30Z";
  const stale = "2026-12-04T11:58:00Z";
  const both = withDefaults({ token: "t", repos: ["o/r"], review: { repos: ["o/r"] } });
  assert.equal(autoRefreshDue(both, { lastCheck: fresh }, { lastCheck: fresh }, now), false);
  assert.equal(autoRefreshDue(both, { lastCheck: fresh }, { lastCheck: stale }, now), true);
  assert.equal(autoRefreshDue(both, { lastCheck: null }, { lastCheck: fresh }, now), true);

  const mineOnly = withDefaults({ token: "t", repos: ["o/r"] });
  assert.equal(autoRefreshDue(mineOnly, { lastCheck: fresh }, { lastCheck: null }, now), false);
  assert.equal(autoRefreshDue(withDefaults({ repos: ["o/r"] }), { lastCheck: null }, {}, now), false);
});

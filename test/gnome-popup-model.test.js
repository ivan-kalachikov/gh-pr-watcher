import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { badge, menuModel, popupData, sortLabel, statusFor, tabCounters, withReadMarks } from "../gnome/src/popup/model.js";
import { focusAfterUpdate, groupKey, mineRows } from "../gnome/src/popup/rows.js";
import { escapeAction, groupArrow, listMove, printable, searchKey, tabKey } from "../gnome/src/popup/keys.js";
import { t } from "../lib/i18n.js";

const NOW = Date.parse("2026-12-21T09:00:00Z");
const load = (key) => JSON.parse(readFileSync(new URL(`../gnome/test/fixtures/storage/${key}.json`, import.meta.url), "utf8"));
const raw = () => ({
  settings: { ...load("settings"), token: "t" },
  state: load("state"),
  reviewState: load("reviewState"),
  reviewIgnored: load("reviewIgnored"),
  reviewHiddenAuthors: load("reviewHiddenAuthors"),
});
const reviewUi = () => ({ sort: "need", openSections: new Set(), overrides: new Map(), authorOverrides: new Map() });
const model = (o = {}) =>
  menuModel({ data: popupData(raw()), tab: "mine", query: "", mineSort: "need", reviewUi: reviewUi(), now: NOW, ...o });

test("nothing is shown before the data is read", () => {
  assert.deepEqual(menuModel({ data: null, tab: "review", query: "", mineSort: "need", reviewUi: reviewUi() }), {
    loaded: false,
    tab: "review",
  });
});

test("popupData fills the defaults the Vue popup fills", () => {
  const data = popupData({});
  assert.deepEqual(data.state, { prs: {} });
  assert.deepEqual(data.ignored, {});
  assert.deepEqual(data.hiddenAuthors, {});
  assert.equal(data.settings.intervalMin > 0, true);
  assert.deepEqual(data.reviewState.queue, {});
});

test("the fixtures: counters, the mark-all button and the sort picker on «Мои PR»", () => {
  const m = model();
  assert.equal(m.loaded, true);
  assert.equal(m.mine.status, "ready");
  assert.equal(m.unread, 10);
  assert.equal(m.queued, 5);
  assert.deepEqual(m.counters.mine, { text: "10", title: t("tabs.unread"), accent: true });
  assert.deepEqual(m.counters.review, { text: "5", title: t("tabs.queued"), accent: false });
  assert.equal(m.markAllShown, true);
  assert.equal(m.sort.shown, true);
  assert.equal(m.sort.current, "need");
  assert.equal(m.sort.sorts.length, 4);
  assert.equal(m.searchShown, true);
  assert.equal(m.status.error, null);
  assert.match(m.status.text, /ivan-kalachikov/);
  assert.equal(m.status.title, t("statusLine.apiLeft", { n: 4873 }));
});

test("on «На ревью» the mark-all button goes and the review sorts and status come", () => {
  const m = model({ tab: "review" });
  assert.equal(m.markAllShown, false);
  assert.equal(m.sort.sorts.length, 5);
  assert.equal(m.sort.current, "need");
});

test("a search counts what each tab finds; a query with no match says so on the open tab", () => {
  const found = model({ query: "quick order" });
  assert.equal(found.searching, true);
  assert.deepEqual(found.matches, { mine: 1, review: 0 });
  assert.deepEqual(found.counters.mine, { text: "1", title: t("search.matches"), accent: false });
  assert.equal(found.nothingFound, false);
  assert.equal(model({ query: "quick order", tab: "review" }).nothingFound, true);
  const none = model({ query: "zzzz-nothing" });
  assert.equal(none.nothingFound, true);
  assert.equal(none.counters.review.text, "0");
});

test("a lone number finds the PR by number", () => {
  assert.equal(model({ query: "#2477" }).matches.mine, 1);
});

test("optimistic read marks clear the rows before the background stores them", () => {
  const one = model({ read: { pending: ["VirtoCommerce/vc-frontend#2481"] } });
  assert.equal(one.unread, 6);
  const all = model({ read: { all: true } });
  assert.equal(all.unread, 0);
  assert.equal(all.markAllShown, false);
  assert.equal(all.counters.mine, null);
});

test("withReadMarks leaves the state alone without marks", () => {
  const state = { prs: {} };
  assert.equal(withReadMarks(state), state);
  assert.equal(withReadMarks(state, { pending: [] }), state);
});

test("a keyring failure replaces the stored error with an auth error that links to General", () => {
  const settings = popupData({}).settings;
  const stored = { lastError: { kind: "setup", step: "token", message: "Add a token" } };
  assert.deepEqual(statusFor(settings, stored, "Keyring locked", NOW), {
    error: { message: "Keyring locked", settingsLink: true, section: "general" },
    text: "",
    title: "",
  });
  assert.equal(statusFor(settings, stored, null, NOW).error.message, "Add a token");
  const m = model({ secretError: "Keyring locked", tab: "review" });
  assert.equal(m.status.error.section, "general");
});

test("an unreadable keyring shows the stored lists with the keyring banner, not the setup hint", () => {
  const locked = { ...raw(), settings: { ...raw().settings, token: "" } };
  const data = popupData(locked);
  const without = menuModel({ data, tab: "mine", query: "", mineSort: "need", reviewUi: reviewUi(), now: NOW });
  assert.equal(without.mine.status, "setup"); // no token and no keyring error: the setup hint
  for (const tab of ["mine", "review"]) {
    const m = menuModel({ data, secretError: "Keyring locked", tab, query: "", mineSort: "need", reviewUi: reviewUi(), now: NOW });
    assert.equal(m.mine.status, "ready");
    assert.equal(m.review.status, "ready");
    assert.ok(m.mine.active.length > 0 && m.review.items.length > 0);
    assert.equal(m.status.error.message, "Keyring locked");
    assert.equal(m.settings.token, ""); // the views only: nothing else takes the stand-in for a token
  }
});

test("counters: 99+, hidden at zero", () => {
  assert.equal(badge(100), "99+");
  assert.equal(badge(99), "99");
  assert.deepEqual(tabCounters({ unread: 0, queued: 0, matches: null }), { mine: null, review: null });
});

test("sortLabel falls back to the first sort", () => {
  const sorts = [
    ["need", "Need"],
    ["oldest", "Oldest"],
  ];
  assert.equal(sortLabel(sorts, "oldest"), "Oldest");
  assert.equal(sortLabel(sorts, "nope"), "Need");
});

// ---- rows ----

const rowsOf = (m, o = {}) =>
  mineRows(m.mineFound, {
    settings: m.settings,
    collapsed: new Set(),
    searching: m.searching,
    nothingFound: m.nothingFound,
    now: NOW,
    ...o,
  });

test("groups come in the settings order with their PRs; the summary and counts are filled", () => {
  const rows = rowsOf(model());
  const groups = rows.filter((r) => r.kind === "group");
  assert.deepEqual(
    groups.map((g) => g.repo),
    ["VirtoCommerce/vc-frontend", "VirtoCommerce/vc-module-catalog", "ivan-kalachikov/gh-pr-watcher"],
  );
  const front = groups[0];
  assert.equal(front.owner, "VirtoCommerce");
  assert.equal(front.name, "vc-frontend");
  assert.equal(front.open, true);
  assert.equal(front.count.text, "3");
  assert.equal(front.failing.count, 1);
  assert.deepEqual(
    front.pills.map((p) => [p.kind, p.count]),
    [
      ["comment", 4],
      ["approve", 1],
      ["changes", 1],
    ],
  );
  const prs = rows.filter((r) => r.kind === "pr" && r.group === front.key);
  assert.deepEqual(
    prs.map((r) => r.pr.number),
    [2481, 2477, 2470],
  );
  const draft = rows.find((r) => r.kind === "pr" && r.pr.number === 809);
  assert.equal(draft.draft, true);
  assert.equal(draft.unread, false);
  assert.match(draft.meta, /^#809 · /);
  assert.equal(rows.find((r) => r.kind === "pr" && r.pr.number === 2470).ci.color, "red");
});

test("a collapsed repo shows only its header; while searching every group opens unless closed in this search", () => {
  const m = model();
  const collapsed = new Set(["VirtoCommerce/vc-frontend"]);
  const rows = rowsOf(m, { collapsed });
  assert.equal(rows.find((r) => r.key === groupKey("VirtoCommerce/vc-frontend")).open, false);
  assert.equal(
    rows.some((r) => r.kind === "pr" && r.pr.repo === "VirtoCommerce/vc-frontend"),
    false,
  );

  const searching = model({ query: "vc" });
  const open = rowsOf(searching, { collapsed });
  assert.equal(open.find((r) => r.key === groupKey("VirtoCommerce/vc-frontend")).open, true);
  const closed = rowsOf(searching, { collapsed, searchCollapsed: new Set(["VirtoCommerce/vc-frontend"]) });
  assert.equal(closed.find((r) => r.key === groupKey("VirtoCommerce/vc-frontend")).open, false);
});

test("quiet repos come last; setup, loading and nothing found are single rows", () => {
  const data = popupData(raw());
  data.settings.repos = [...data.settings.repos, "VirtoCommerce/vc-platform"];
  const m = menuModel({ data, tab: "mine", query: "", mineSort: "need", reviewUi: reviewUi(), now: NOW });
  const rows = rowsOf(m);
  assert.deepEqual(rows.at(-1), { kind: "quiet", key: "quiet", label: t("mineTab.quiet"), repos: ["VirtoCommerce/vc-platform"] });

  const setup = rowsOf(model({ data: popupData({ ...raw(), settings: { ...raw().settings, repos: [] } }) }));
  assert.deepEqual(setup, [
    {
      kind: "empty",
      key: "empty:setup",
      text: t("emptyState.mineSetup"),
      button: { label: t("links.openSettings"), action: "settings", section: "mine" },
    },
  ]);
  const noToken = rowsOf(model({ data: popupData({ ...raw(), settings: { ...raw().settings, token: "" } }) }));
  assert.equal(noToken[0].button.section, "general");

  const loading = rowsOf(model({ data: popupData({ ...raw(), state: { prs: {} } }) }));
  assert.equal(loading[0].key, "empty:loading");

  const nothing = rowsOf(model({ query: "zzzz" }));
  assert.equal(nothing.length, 1);
  assert.equal(nothing[0].button.action, "clear-search");
});

test("no open PRs at all says so", () => {
  const m = model({ data: popupData({ ...raw(), state: { ...raw().state, prs: {} } }) });
  assert.deepEqual(
    rowsOf(m).map((r) => r.key),
    ["empty:none", "quiet"],
  );
});

test("an error leaves the list empty for the status line", () => {
  const m = model({ data: popupData({ ...raw(), state: { prs: {}, lastError: { kind: "network", message: "x" } } }) });
  assert.equal(m.mine.status, "error");
  assert.deepEqual(rowsOf(m), []);
});

test("focus stays on the same row, else moves to the next survivor, else the previous one", () => {
  assert.equal(focusAfterUpdate(["a", "b", "c"], ["a", "b", "c"], "b"), "b");
  assert.equal(focusAfterUpdate(["a", "b", "c"], ["a", "c"], "b"), "c");
  assert.equal(focusAfterUpdate(["a", "b", "c"], ["a"], "c"), "a");
  assert.equal(focusAfterUpdate(["a", "b"], ["x"], "b"), "x");
  assert.equal(focusAfterUpdate(["a"], [], "a"), null);
  assert.equal(focusAfterUpdate(["a"], ["a"], null), null);
});

// ---- keys ----

test("printable characters and / go to the search field; shortcuts and space do not", () => {
  assert.equal(printable("a"), true);
  assert.equal(printable("ж"), true);
  assert.equal(printable(" "), false);
  assert.equal(printable(""), false);
  assert.equal(printable("\b"), false);
  assert.equal(printable("\u001b"), false);
  assert.equal(searchKey({ char: "/", modifiers: false, searchShown: true }), "focus");
  assert.equal(searchKey({ char: "q", modifiers: false, searchShown: true }), "type");
  assert.equal(searchKey({ char: "q", modifiers: true, searchShown: true }), null);
  assert.equal(searchKey({ char: " ", modifiers: false, searchShown: true }), null);
  assert.equal(searchKey({ char: "q", modifiers: false, searchShown: false }), null);
});

test("Esc closes the sort list, then clears the search, then closes the menu", () => {
  assert.equal(escapeAction({ sortOpen: true, query: "x" }), "close-sort");
  assert.equal(escapeAction({ sortOpen: false, query: "x" }), "clear-search");
  assert.equal(escapeAction({ sortOpen: false, query: "" }), "close-menu");
});

test("tab keys wrap around and jump to the ends", () => {
  assert.equal(tabKey("Right", "mine"), "review");
  assert.equal(tabKey("Right", "review"), "mine");
  assert.equal(tabKey("Left", "mine"), "review");
  assert.equal(tabKey("Home", "review"), "mine");
  assert.equal(tabKey("End", "mine"), "review");
  assert.equal(tabKey("Up", "mine"), null);
});

test("list keys: Up from the first row leaves the list, Down stops at the last", () => {
  assert.equal(listMove("Up", 0, 5), -1);
  assert.equal(listMove("Up", 3, 5), 2);
  assert.equal(listMove("Down", 4, 5), 4);
  assert.equal(listMove("Down", 1, 5), 2);
  assert.equal(listMove("Home", 3, 5), 0);
  assert.equal(listMove("End", 0, 5), 4);
  assert.equal(listMove("Page_Down", 0, 5, 3), 3);
  assert.equal(listMove("Page_Up", 4, 5, 3), 1);
  assert.equal(listMove("Left", 1, 5), null);
  assert.equal(listMove("Up", 0, 0), -1);
  assert.equal(listMove("Down", 0, 0), null);
});

test("repository headers open with → and close with ←", () => {
  assert.equal(groupArrow("Right", false), "open");
  assert.equal(groupArrow("Right", true), "first-child");
  assert.equal(groupArrow("Left", true), "close");
  assert.equal(groupArrow("Left", false), null);
});

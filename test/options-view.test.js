import { test } from "vitest";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, defaultPrompts, withDefaults } from "../lib/settings.js";
import {
  OPTIONS_TABS,
  TOKEN_URL,
  accessCheckRepos,
  accessResults,
  accessSummary,
  addRepoRow,
  exactRepos,
  formSettings,
  hiddenPrRows,
  openingTab,
  promptsIn,
  readOptionsTab,
  removeRepoValue,
  repoRows,
  reviewStateRepos,
  saveOptionsTab,
  setRepoValue,
  settingsForm,
  tabFromHash,
  tabsToSetUp,
  uniqueRepos,
} from "../lib/options-view.js";

const stored = {
  token: "t",
  language: "en",
  theme: "dark",
  repos: ["o/r", "o/*"],
  intervalMin: 5,
  ignoreBots: false,
  notify: { comments: false, approvals: true, changesRequested: true, ciFailure: true, ciSuccess: true },
  review: { repos: ["o/r"], includeTeams: true, showApproved: true, approvals: { "o/r": 2 }, notify: { requested: true, rerequested: false } },
  claude: { reviewPrompt: "r {url}", rereviewPrompt: "rr {url}", ownPrompt: "own {url}", folders: { "o/r": "/src/r" } },
  gnome: { panel: { comments: true, approvals: false, reviews: true } },
};

test("the form round-trips the stored settings unchanged", () => {
  assert.deepEqual(formSettings(settingsForm(withDefaults(stored))), stored);
  assert.deepEqual(formSettings(settingsForm(withDefaults(undefined))), withDefaults(undefined));
});

test("the form keeps other gnome keys and normalizes the panel switches to booleans", () => {
  const withExtra = { ...stored, gnome: { panel: { comments: false, approvals: true, reviews: true }, future: { x: 1 } } };
  const form = settingsForm(withDefaults(withExtra));
  assert.deepEqual(formSettings(form).gnome, withExtra.gnome);
  form.gnome.panel.reviews = 0;
  assert.deepEqual(formSettings(form).gnome, { panel: { comments: false, approvals: true, reviews: false }, future: { x: 1 } });
});

test("the form keeps text fields as strings, per-repo values as typed", () => {
  const form = settingsForm(withDefaults(stored));
  assert.equal(form.intervalMin, "5");
  assert.deepEqual(form.review.approvals, { "o/r": "2" });
  assert.deepEqual(form.claude.folders, { "o/r": "/src/r" });
  form.repos.push("x/y");
  assert.deepEqual(stored.repos, ["o/r", "o/*"], "the source is not changed");
});

test("saving trims text, restores empty prompts and drops empty folders and invalid approvals", () => {
  const form = settingsForm(withDefaults(stored));
  form.token = "  t2 ";
  form.claude.reviewPrompt = "   ";
  form.claude.ownPrompt = "";
  form.claude.folders = { "o/r": "  /src/r ", "o/empty": "  " };
  form.review.approvals = { "o/r": "3", "o/none": "", "o/zero": "0", "o/many": "11", "o/half": "1.5", "o/*": "2" };
  const s = formSettings(form);
  assert.equal(s.token, "t2");
  assert.equal(s.claude.reviewPrompt, DEFAULT_SETTINGS.claude.reviewPrompt);
  assert.equal(s.claude.ownPrompt, DEFAULT_SETTINGS.claude.ownPrompt);
  assert.equal(s.claude.rereviewPrompt, "rr {url}");
  assert.deepEqual(s.claude.folders, { "o/r": "/src/r" });
  assert.deepEqual(s.review.approvals, { "o/r": 3 });
  assert.equal(s.intervalMin, 5);
});

test("repo lists keep the first spelling and drop wildcards where exact names are needed", () => {
  assert.deepEqual(uniqueRepos(["o/R", "O/r", "o/x"]), ["o/R", "o/x"]);
  assert.deepEqual(exactRepos(["o/r", "o/*"]), ["o/r"]);
  const reviewState = {
    queue: { a: { repo: "z/q" }, b: { repo: "a/q" }, c: {} },
    waiting: { d: { repo: "Z/Q" }, e: null },
  };
  assert.deepEqual(reviewStateRepos(reviewState), ["a/q", "z/q"]);
  assert.deepEqual(reviewStateRepos(undefined), []);
});

test("repo rows: sources first and fixed, then other values removable, matched regardless of case", () => {
  const rows = repoRows(["o/r", "o/s"], { "O/R": "1", "x/y": "2" });
  assert.deepEqual(
    rows.map((r) => [r.repo, r.owner, r.name, r.value, r.removable]),
    [
      ["o/r", "o", "r", "1", false],
      ["o/s", "o", "s", "", false],
      ["x/y", "x", "y", "2", true],
    ],
  );
  assert.deepEqual(setRepoValue({ "O/R": "1" }, "o/r", "4"), { "O/R": "4" });
  assert.deepEqual(setRepoValue({}, "o/r", "4"), { "o/r": "4" });
  assert.deepEqual(removeRepoValue({ "O/R": "1", "x/y": "2" }, "o/r"), { "x/y": "2" });
});

test("adding a repo row needs an exact owner/name and never duplicates", () => {
  assert.equal(addRepoRow({}, [], "  "), null);
  assert.deepEqual(addRepoRow({}, [], "nope"), { error: "Нужно точное имя репозитория: owner/name" });
  assert.deepEqual(addRepoRow({}, [], "o/*"), { error: "Нужно точное имя репозитория: owner/name" });
  assert.deepEqual(addRepoRow({ "a/b": "1" }, [], "https://github.com/o/r"), { repo: "o/r", values: { "a/b": "1", "o/r": "" } });
  const values = { "a/b": "1" };
  assert.equal(addRepoRow(values, ["O/R"], "o/r").values, values, "a source repo gets no extra value");
  assert.equal(addRepoRow(values, [], "A/B").values, values);
});

test("hidden PRs list the latest hidden first and link only to github.com", () => {
  const rows = hiddenPrRows({
    "o/r#1": { ignoredAt: "2026-12-01T00:00:00Z", repo: "o/r", number: 1, title: "One", url: "https://github.com/o/r/pull/1" },
    "o/r#2": { ignoredAt: "2026-12-03T00:00:00Z", repo: "o/r", number: 2, title: "Two", url: "javascript:alert(1)" },
    "o/r#3": { repo: "o/r", number: 3, title: "Three" },
  });
  assert.deepEqual(
    rows.map((r) => [r.key, r.url]),
    [
      ["o/r#2", null],
      ["o/r#1", "https://github.com/o/r/pull/1"],
      ["o/r#3", null],
    ],
  );
  assert.deepEqual(hiddenPrRows(undefined), []);
});

test("the access check covers both repo lists once and sums up what failed", () => {
  assert.deepEqual(accessCheckRepos({ repos: ["o/r"], review: { repos: ["O/R", "o/*"] } }), ["o/r", "o/*"]);
  assert.deepEqual(accessResults("ivan", { "o/r": true, "x/y": false }), [
    { ok: true, text: "токен принят, пользователь ivan" },
    { ok: true, text: "o/r" },
    { ok: false, text: "x/y — не найден или нет доступа" },
  ]);
  assert.deepEqual(accessSummary({ "o/r": true }), { text: "Всё доступно", kind: "ok" });
  assert.deepEqual(accessSummary({ "o/r": false, "x/y": false }), { text: "Недоступно репозиториев: 2", kind: "error" });
});

test("the token link asks GitHub for a read-only token", () => {
  const url = new URL(TOKEN_URL);
  assert.equal(url.origin + url.pathname, "https://github.com/settings/personal-access-tokens/new");
  assert.equal(url.searchParams.get("pull_requests"), "read");
  assert.equal(url.searchParams.get("statuses"), "read");
  assert.equal(url.searchParams.get("expires_in"), "366");
  // Shared by the Chrome and the GNOME extension: the description names neither.
  assert.equal(url.searchParams.get("description"), "Read-only token for GitHub PR Watcher");
});

test("default prompts show in the page's language, edited ones as typed, and empty ones save as that language's default", () => {
  const [ru, en] = [defaultPrompts("ru"), defaultPrompts("en")];
  const claude = { reviewPrompt: ru.review, rereviewPrompt: "rr {url}", ownPrompt: en.own, folders: {} };
  assert.deepEqual(promptsIn(claude, "en"), { ...claude, reviewPrompt: en.review });
  assert.deepEqual(promptsIn(claude, "ru"), { ...claude, ownPrompt: ru.own });
  assert.equal(promptsIn(claude, "en").folders, claude.folders);

  const form = settingsForm(withDefaults({ claude }), "en");
  assert.deepEqual([form.claude.reviewPrompt, form.claude.rereviewPrompt, form.claude.ownPrompt], [en.review, "rr {url}", en.own]);
  assert.equal(formSettings(form, "en").claude.reviewPrompt, en.review, "a shown default is stored as it is");
  form.claude.reviewPrompt = " ";
  assert.equal(formSettings(form, "en").claude.reviewPrompt, en.review);
  assert.equal(formSettings(form, "ru").claude.reviewPrompt, ru.review);
});

test("the settings tabs go General, My PRs, Review, Claude; a URL hash names one", () => {
  assert.deepEqual(OPTIONS_TABS, ["general", "mine", "review", "claude"]);
  assert.equal(tabFromHash("#review"), "review");
  assert.equal(tabFromHash("claude"), "claude");
  assert.equal(tabFromHash("#Review"), null);
  assert.equal(tabFromHash("#nope"), null);
  assert.equal(tabFromHash(""), null);
  assert.equal(tabFromHash(undefined), null);
});

test("the page opens on the tab the URL names, on General without a token, otherwise on the last one used", () => {
  assert.equal(openingTab({ hash: "#review", stored: "claude", token: "" }), "review");
  assert.equal(openingTab({ hash: "#mine", stored: "claude", token: "t" }), "mine");
  assert.equal(openingTab({ hash: "", stored: "claude", token: "" }), "general");
  assert.equal(openingTab({ hash: "", stored: "claude", token: "t" }), "claude");
  assert.equal(openingTab({ hash: "#bad", stored: "review", token: "t" }), "review");
  assert.equal(openingTab({ hash: "", stored: null, token: "t" }), "general");
  assert.equal(openingTab({ hash: "", stored: "garbage", token: "t" }), "general");
});

test("the last tab used is kept in localStorage under its own key; a broken storage is ignored", () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(readOptionsTab(storage), null);
  saveOptionsTab("review", storage);
  assert.deepEqual([...data], [["optionsTab", "review"]]);
  assert.equal(readOptionsTab(storage), "review");
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  };
  assert.equal(readOptionsTab(broken), null);
  assert.doesNotThrow(() => saveOptionsTab("mine", broken));
});

test("a tab needs setting up: General without a token, My PRs and Review without repositories", () => {
  const form = settingsForm(withDefaults(stored));
  assert.deepEqual(tabsToSetUp(form), { general: false, mine: false, review: false, claude: false });
  form.token = "  ";
  form.repos = [];
  form.review.repos = [];
  assert.deepEqual(tabsToSetUp(form), { general: true, mine: true, review: true, claude: false });
});

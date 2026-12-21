import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { menuModel, popupData } from "../gnome/src/popup/model.js";
import { byOthers, hiddenAuthorKey, hiddenPrKey, nextFocusKey, reviewKey, reviewRows } from "../gnome/src/popup/review-rows.js";
import { MIN_LEFT_MS, TOAST_MS, reviewActions, undoToast } from "../gnome/src/popup/review-actions.js";
import { Z_KEYCODE, undoShortcut } from "../gnome/src/popup/keys.js";
import { scrollToShow, toastRoom } from "../gnome/src/popup/scroll.js";
import { t } from "../lib/i18n.js";

const NOW = Date.parse("2026-12-21T09:00:00Z");
const load = (key) => JSON.parse(readFileSync(new URL(`../gnome/test/fixtures/storage/${key}.json`, import.meta.url), "utf8"));
const raw = (o = {}) => ({
  settings: { ...load("settings"), token: "t" },
  state: load("state"),
  reviewState: load("reviewState"),
  reviewIgnored: load("reviewIgnored"),
  reviewHiddenAuthors: load("reviewHiddenAuthors"),
  ...o,
});
const reviewUi = (open = []) => ({ sort: "need", openSections: new Set(open), overrides: new Map(), authorOverrides: new Map() });
const model = ({ ui = reviewUi(), query = "", data = raw() } = {}) =>
  menuModel({ data: popupData(data), tab: "review", query, mineSort: "need", reviewUi: ui, now: NOW });
const rowsOf = (m, o = {}) => reviewRows(m.reviewFound, { searching: m.searching, nothingFound: m.nothingFound, ...o });
const keys = (rows) => rows.map((r) => r.key);

// ---- rows ----

test("the queue under «Нужнее всего»: rows, then a divider with its count before the approved and the changes-requested groups", () => {
  const rows = rowsOf(model());
  const queue = rows.filter((r) => r.list === "queue");
  assert.deepEqual(keys(queue), [
    "rv:VirtoCommerce/vc-frontend#2490",
    "rv:VirtoCommerce/vc-platform#2967",
    "rv:VirtoCommerce/vc-frontend#2493",
    "divider:approved",
    "rv:VirtoCommerce/vc-platform#2970",
    "divider:changes",
    "rv:VirtoCommerce/vc-frontend#2486",
  ]);
  const approved = queue[3];
  assert.equal(approved.kind, "divider");
  assert.equal(approved.label, t("reviewPr.enoughApprovals"));
  assert.equal(approved.title, "");
  assert.equal(approved.count, 1);
  assert.equal(approved.first, false);
  assert.equal(queue[5].title, t("reviewPr.changesRequestedHint"));
});

test("a divider that opens the list has no line above it; other sorts have no dividers", () => {
  const ui = reviewUi();
  ui.overrides.set("VirtoCommerce/vc-frontend#2490", true);
  ui.overrides.set("VirtoCommerce/vc-platform#2967", true);
  ui.overrides.set("VirtoCommerce/vc-frontend#2493", true);
  const first = rowsOf(model({ ui }))[0];
  assert.equal(first.kind, "divider");
  assert.equal(first.first, true);

  const oldest = rowsOf(model({ ui: { ...reviewUi(), sort: "oldest" } }));
  assert.equal(
    oldest.some((r) => r.kind === "divider"),
    false,
  );
});

test("a queue row: title, repo #number, author, size, statuses, threads and the re-review tag with the wait", () => {
  const row = rowsOf(model()).find((r) => r.key === "rv:VirtoCommerce/vc-frontend#2490");
  assert.equal(row.kind, "review");
  assert.equal(row.title, "feat: saved carts for B2B buyers");
  assert.equal(row.ref, "vc-frontend #2490"); // one owner: the name alone
  assert.equal(row.repo, "VirtoCommerce/vc-frontend");
  assert.equal(row.author, "olegoid");
  assert.equal(row.side.size.text, "L");
  assert.equal(row.side.threads.count, 1);
  assert.equal(row.side.review, null);
  assert.deepEqual(
    row.meta.map((p) => p.kind),
    ["rerequest", "wait"],
  );
  assert.equal(row.meta[0].text, t("reviewPr.rerequest"));
  assert.ok(row.meta[0].title);

  const late = rowsOf(model()).find((r) => r.key === "rv:VirtoCommerce/vc-platform#2967");
  assert.equal(late.meta.at(-1).age, "warn");
  assert.equal(late.side.ci.color, "yellow");
});

test("sections come closed with their counts; open ones show the hint and their rows", () => {
  const closed = rowsOf(model());
  assert.deepEqual(
    closed.filter((r) => r.kind === "section").map((r) => [r.section, r.count, r.open]),
    [
      ["waiting", 1, false],
      ["hidden", 2, false],
    ],
  );
  assert.equal(
    closed.some((r) => r.list === "waiting" && r.kind !== "section"),
    false,
  );

  const open = rowsOf(model({ ui: reviewUi(["waiting", "hidden"]) }));
  const waiting = open.filter((r) => r.list === "waiting");
  assert.deepEqual(keys(waiting), ["section:waiting", "hint:waiting", "rv:VirtoCommerce/vc-platform#2941"]);
  assert.equal(waiting[1].text, t("reviewTab.waitingHint"));
  assert.equal(waiting[1].unhideAll, null);
  assert.deepEqual(
    waiting[2].meta.map((p) => p.kind),
    ["review"],
  );

  const hidden = open.filter((r) => r.list === "hidden");
  assert.deepEqual(keys(hidden), ["section:hidden", "hint:hidden", "author:dependabot-fan", "hid:VirtoCommerce/vc-platform#2955"]);
  assert.equal(hidden[1].unhideAll, t("reviewTab.unhideAll")); // two entries
  assert.equal(hidden[2].login, "dependabot-fan");
  assert.equal(hidden[2].label, t("reviewTab.allPrsBy"));
  assert.equal(hidden[3].prKey, "VirtoCommerce/vc-platform#2955");
  assert.equal(hidden[3].ref, "vc-platform #2955");
});

test("«Вернуть все» needs two hidden entries", () => {
  const ui = reviewUi(["hidden"]);
  ui.authorOverrides.set("dependabot-fan", { hidden: false, login: "dependabot-fan" });
  const hint = rowsOf(model({ ui })).find((r) => r.key === "hint:hidden");
  assert.equal(hint.unhideAll, null);
});

test("while searching both sections open, «Вернуть все» goes, a section closed in this search stays closed", () => {
  // "olegoid" matches queue rows, the waiting row; the hidden author matches "dependabot".
  const m = model({ query: "olegoid" });
  assert.equal(m.searching, true);
  const rows = rowsOf(m);
  const waiting = rows.find((r) => r.key === "section:waiting");
  assert.equal(waiting.open, true);
  assert.ok(rows.some((r) => r.key === "rv:VirtoCommerce/vc-platform#2941"));
  assert.equal(
    rows.some((r) => r.key === "section:hidden"),
    false,
  ); // nothing hidden matches

  const platform = rowsOf(model({ query: "vc-platform" })); // the hidden PR matches, the hidden author does not
  assert.equal(platform.find((r) => r.key === "section:hidden").count, 1);
  assert.ok(platform.some((r) => r.key === "hid:VirtoCommerce/vc-platform#2955"));
  const dep = rowsOf(model({ query: "dependabot" }));
  assert.equal(dep.find((r) => r.key === "section:hidden").open, true);

  const two = rowsOf(model({ query: "e" }));
  assert.equal(two.find((r) => r.key === "hint:hidden").unhideAll, null);

  const closed = rowsOf(model({ query: "olegoid" }), { searchClosed: new Set(["waiting"]) });
  assert.equal(closed.find((r) => r.key === "section:waiting").open, false);
  assert.equal(
    closed.some((r) => r.key === "rv:VirtoCommerce/vc-platform#2941"),
    false,
  );
});

test("empty states: no token, no repos, loading, done, nothing found, an error", () => {
  const noToken = rowsOf(model({ data: raw({ settings: { ...load("settings"), token: "" } }) }));
  assert.deepEqual(noToken, [
    {
      kind: "empty",
      key: "empty:no-token",
      text: t("emptyState.reviewNoToken"),
      button: { label: t("links.openSettings"), action: "settings", section: "general" },
    },
  ]);
  const settings = load("settings");
  const noRepos = rowsOf(model({ data: raw({ settings: { ...settings, token: "t", review: { ...settings.review, repos: [] } } }) }));
  assert.equal(noRepos[0].key, "empty:no-repos");
  assert.equal(noRepos[0].text, t("setup.review"));
  assert.equal(noRepos[0].button.section, "review");

  const loading = rowsOf(model({ data: raw({ reviewState: {} }) }));
  assert.deepEqual(keys(loading), ["empty:loading"]);
  const error = rowsOf(model({ data: raw({ reviewState: { lastError: { message: "boom" } } }) }));
  assert.deepEqual(error, []);

  // Everything in the queue hidden: the done note, then the sections.
  const ui = reviewUi();
  for (const key of Object.keys(load("reviewState").queue)) ui.overrides.set(key, true);
  const done = rowsOf(model({ ui }));
  assert.equal(done[0].kind, "done");
  assert.equal(done[0].text, t("emptyState.reviewDone"));

  const nothing = rowsOf(model({ query: "zzz" }));
  assert.deepEqual(keys(nothing), ["empty:nothing-found"]);
  assert.equal(nothing[0].button.action, "clear-search");
});

test("a search that finds only «Ждут автора» shows no done note", () => {
  const rows = rowsOf(model({ query: "per-store" }));
  assert.equal(rows[0].key, "section:waiting");
});

test("several owners show owner/name in the ref", () => {
  const state = load("reviewState");
  const pr = state.queue["VirtoCommerce/vc-frontend#2490"];
  state.queue["acme/tools#5"] = { ...pr, key: "acme/tools#5", repo: "acme/tools", number: 5, url: "https://github.com/acme/tools/pull/5" };
  const settings = load("settings");
  const data = raw({
    reviewState: state,
    settings: { ...settings, token: "t", review: { ...settings.review, repos: [...settings.review.repos, "acme/tools"] } },
  });
  const row = rowsOf(model({ data })).find((r) => r.key === "rv:acme/tools#5");
  assert.equal(row.ref, "acme/tools #5");
});

// ---- focus after a keyboard action ----

test("after a hide the focus goes to the next row of the same list, skipping dividers, else the previous one", () => {
  const rows = rowsOf(model({ ui: reviewUi(["waiting", "hidden"]) }));
  assert.equal(nextFocusKey(rows, "rv:VirtoCommerce/vc-frontend#2493"), "rv:VirtoCommerce/vc-platform#2970");
  assert.equal(nextFocusKey(rows, "rv:VirtoCommerce/vc-frontend#2486"), "rv:VirtoCommerce/vc-platform#2970"); // the last: back
  assert.equal(nextFocusKey(rows, "rv:VirtoCommerce/vc-platform#2941"), null); // alone in «Ждут автора»
  assert.equal(nextFocusKey(rows, hiddenAuthorKey("Dependabot-Fan")), hiddenPrKey("VirtoCommerce/vc-platform#2955"));
  assert.equal(nextFocusKey(rows, hiddenPrKey("VirtoCommerce/vc-platform#2955")), hiddenAuthorKey("dependabot-fan"));
  assert.equal(nextFocusKey(rows, "nope"), null);
});

test("after hiding an author the focus skips the author's other rows", () => {
  const rows = rowsOf(model());
  // olegoid has #2490 (first) and #2486 (last); the next row by someone else is #2967.
  assert.equal(nextFocusKey(rows, reviewKey("VirtoCommerce/vc-frontend#2490"), byOthers("OlegOid")), "rv:VirtoCommerce/vc-platform#2967");
  assert.equal(nextFocusKey(rows, reviewKey("VirtoCommerce/vc-frontend#2486"), byOthers("olegoid")), "rv:VirtoCommerce/vc-platform#2970");
});

// ---- optimistic hides ----

/** The actions with a recorder for messages and a controllable reload. */
function harness({ data = { ignored: {}, hiddenAuthors: {}, reviewState: {} } } = {}) {
  const ui = reviewUi();
  const log = [];
  let release;
  const actions = reviewActions({
    ui,
    send: async (message) => log.push(["send", message]),
    reload: () =>
      new Promise((resolve) => {
        log.push(["reload"]);
        release = resolve;
      }),
    rerender: () => log.push(["render", new Map(ui.overrides), new Map(ui.authorOverrides)]),
    data: () => data,
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { ui, log, actions, flush, release: () => release() };
}

test("a hide shows at once, is sent, and the override goes after the reload", async () => {
  const h = harness();
  const done = h.actions.setHidden("a#1", true);
  assert.equal(h.ui.overrides.get("a#1"), true);
  assert.deepEqual(h.log[0][0], "render");
  await h.flush();
  assert.deepEqual(h.log[1], ["send", { type: "ignore", key: "a#1" }]);
  assert.deepEqual(h.log[2], ["reload"]);
  assert.equal(h.ui.overrides.get("a#1"), true); // until the reload ends
  h.release();
  await done;
  assert.equal(h.ui.overrides.has("a#1"), false);
  assert.equal(h.log.at(-1)[0], "render");
});

test("an undo before the reload keeps its own override", async () => {
  const h = harness();
  const hide = h.actions.setHidden("a#1", true);
  await h.flush();
  const releaseHide = h.release;
  const undo = h.actions.setHidden("a#1", false);
  assert.equal(h.ui.overrides.get("a#1"), false);
  releaseHide();
  await hide;
  assert.equal(h.ui.overrides.get("a#1"), false); // the hide's cleanup leaves the undo's value
  await h.flush();
  h.release();
  await undo;
  assert.equal(h.ui.overrides.has("a#1"), false);
  assert.deepEqual(
    h.log.filter(([kind]) => kind === "send").map(([, m]) => m.type),
    ["ignore", "unignore"],
  );
});

test("hiding an author keys by lower-case login and sends the login as typed", async () => {
  const h = harness();
  const done = h.actions.setAuthorHidden("OlegOid", true);
  assert.deepEqual(h.ui.authorOverrides.get("olegoid"), { hidden: true, login: "OlegOid" });
  await h.flush();
  assert.deepEqual(h.log[1], ["send", { type: "hideAuthor", author: "OlegOid" }]);
  h.release();
  await done;
  assert.equal(h.ui.authorOverrides.size, 0);
});

test("unhide all returns every stored and pending entry at once", async () => {
  const data = {
    ignored: { "a#1": { title: "x" } },
    hiddenAuthors: { bob: { login: "Bob", hiddenAt: null } },
    reviewState: { queue: { "a#2": { key: "a#2", title: "y", url: "u", repo: "a", number: 2 } }, waiting: {} },
  };
  const h = harness({ data });
  h.ui.overrides.set("a#2", true); // a hide not stored yet
  const done = h.actions.unhideAll();
  assert.deepEqual(
    [...h.ui.overrides],
    [
      ["a#2", false],
      ["a#1", false],
    ],
  );
  assert.deepEqual(h.ui.authorOverrides.get("bob"), { hidden: false, login: "Bob" });
  await h.flush();
  assert.deepEqual(h.log[1], ["send", { type: "unignoreAll" }]);
  h.release();
  await done;
  assert.equal(h.ui.overrides.size, 0);
  assert.equal(h.ui.authorOverrides.size, 0);
});

// ---- the undo toast ----

/** A fake clock for the toast. */
function clock() {
  let now = 0;
  let next = 1;
  const pending = new Map();
  return {
    timers: {
      set: (fn, ms) => {
        const id = next++;
        pending.set(id, { fn, at: now + ms });
        return id;
      },
      clear: (id) => pending.delete(id),
      now: () => now,
    },
    advance(ms) {
      now += ms;
      for (const [id, { fn, at }] of [...pending]) {
        if (at <= now) {
          pending.delete(id);
          fn();
        }
      }
    },
    get pending() {
      return pending.size;
    },
  };
}

test("the toast shows for 5 s, then goes without undoing", () => {
  const c = clock();
  let changes = 0;
  let undone = 0;
  const toast = undoToast({ timers: c.timers, onChange: () => changes++ });
  toast.show("Hidden", () => undone++);
  assert.equal(toast.visible, true);
  assert.equal(toast.text, "Hidden");
  c.advance(TOAST_MS - 1);
  assert.equal(toast.visible, true);
  c.advance(1);
  assert.equal(toast.visible, false);
  assert.equal(undone, 0);
  assert.equal(changes, 2);
  toast.undo(); // nothing left to undo
  assert.equal(undone, 0);
});

test("undo runs the last hide's undo once; a new hide replaces the previous undo", () => {
  const c = clock();
  const calls = [];
  const toast = undoToast({ timers: c.timers, onChange: () => {} });
  toast.show("Hidden", () => calls.push("first"));
  toast.show("PRs by bob hidden", () => calls.push("second"));
  assert.equal(toast.text, "PRs by bob hidden");
  toast.undo();
  toast.undo();
  assert.deepEqual(calls, ["second"]);
  assert.equal(toast.visible, false);
  assert.equal(c.pending, 0);
});

test("hovering pauses the countdown; leaving resumes with what was left, at least 1.5 s", () => {
  const c = clock();
  const toast = undoToast({ timers: c.timers, onChange: () => {} });
  toast.show("Hidden", () => {});
  c.advance(2000);
  toast.pause();
  c.advance(60_000);
  assert.equal(toast.visible, true);
  toast.resume();
  c.advance(TOAST_MS - 2000 - 1);
  assert.equal(toast.visible, true);
  c.advance(1);
  assert.equal(toast.visible, false);

  toast.show("Hidden", () => {});
  c.advance(4900);
  toast.pause();
  toast.resume();
  c.advance(MIN_LEFT_MS - 1);
  assert.equal(toast.visible, true);
  c.advance(1);
  assert.equal(toast.visible, false);
});

test("dismiss (the menu closing) drops the undo; destroy stops the timer", () => {
  const c = clock();
  let undone = 0;
  const toast = undoToast({ timers: c.timers, onChange: () => {} });
  toast.show("Hidden", () => undone++);
  toast.dismiss();
  assert.equal(toast.visible, false);
  toast.resume();
  toast.undo();
  assert.equal(undone, 0);
  toast.show("Hidden", () => {});
  toast.destroy();
  assert.equal(c.pending, 0);
});

test("Ctrl+Z (also by the key's position in another layout) undoes only while the toast shows", () => {
  const key = (o) => undoShortcut({ char: "z", keycode: Z_KEYCODE, ctrl: true, shift: false, visible: true, ...o });
  assert.equal(key({}), true);
  assert.equal(key({ char: "я" }), true);
  assert.equal(key({ char: "Z", keycode: 0 }), true);
  assert.equal(key({ visible: false }), false);
  assert.equal(key({ ctrl: false }), false);
  assert.equal(key({ shift: true }), false);
  assert.equal(key({ char: "y", keycode: 29 }), false);
});

// ---- the toast over the list ----

test("the list makes room for the toast only while it shows", () => {
  assert.equal(toastRoom({ visible: true, height: 36.4, margin: 12 }), 55);
  assert.equal(toastRoom({ visible: false, height: 36, margin: 12 }), 0);
});

test("the focused row scrolls above the toast; rows already clear of it stay put", () => {
  const view = { value: 0, pageSize: 470, upper: 1000, fade: 24 };
  // A row at the bottom edge, clear of the fade but under the toast (54 px).
  assert.equal(scrollToShow({ ...view, top: 400, bottom: 440, cover: 0 }), null);
  assert.equal(scrollToShow({ ...view, top: 400, bottom: 440, cover: 54 }), 24);
  assert.equal(scrollToShow({ ...view, top: 100, bottom: 160, cover: 54 }), null);
  // Above the view: under the top fade, as ensureActorVisibleInScrollView does.
  assert.equal(scrollToShow({ ...view, value: 300, top: 310, bottom: 370, cover: 54 }), 286);
  // The last row: the padding under it is what lets it clear the toast; never past the end.
  assert.equal(scrollToShow({ ...view, upper: 600, top: 540, bottom: 600, cover: 54 }), 130);
  assert.equal(scrollToShow({ ...view, value: 130, upper: 600, top: 540, bottom: 600, cover: 54 }), null);
});

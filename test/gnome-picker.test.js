import { beforeEach, expect, test } from "vitest";
import { SEARCH_DEBOUNCE_MS, createPickerModel } from "../gnome/src/prefs/picker-model.js";
import { approvalSources, approvalsText, approvalsValue, folderSources, parseApprovals, rowKeys, folderPath, isFolderPath, expandFolders } from "../gnome/src/prefs/repo-values.js";
import { setLanguage } from "../lib/i18n.js";

beforeEach(() => setLanguage("en"));

const repo = (nameWithOwner, extra = {}) => ({ nameWithOwner, isArchived: false, isPrivate: false, description: null, openPullRequests: { totalCount: 4 }, ...extra });

const DATA = {
  viewer: "me",
  openRepos: [repo("acme/web"), repo("acme/web"), repo("acme/api", { isPrivate: true })],
  recentRepos: [repo("other/old", { isArchived: true, description: "Old things" })],
};

/** A deferred promise: settle it when the test says so. */
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

/** Timers the test runs by hand. */
function manualTimers() {
  const pending = new Map();
  let id = 0;
  return {
    setTimer: (fn, ms) => (pending.set(++id, { fn, ms }), id),
    clearTimer: (n) => pending.delete(n),
    pending,
    async fire() {
      const all = [...pending.values()];
      pending.clear();
      for (const { fn } of all) await fn();
    },
  };
}

function setup({ load = async () => DATA, search = async () => [] } = {}) {
  const timers = manualTimers();
  const calls = { load: [], search: [] };
  const picker = createPickerModel({
    counts: "mine",
    loadSuggestions: (token) => (calls.load.push(token), load(token)),
    searchRepositories: (token, q) => (calls.search.push([token, q]), search(token, q)),
    texts: { noToken: () => "NO TOKEN", loading: () => "LOADING" },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  let changes = 0;
  picker.onChange(() => changes++);
  return { picker, timers, calls, changes: () => changes };
}

const ids = (view) => view.rows.map((r) => r.id);

test("without a token: the no-token hint, and the keyring error when the token could not be read", async () => {
  const { picker, calls } = setup();
  await picker.reload("");
  expect(picker.view([]).status).toMatchObject({ kind: "info" });
  expect(picker.view([]).status.text()).toBe("NO TOKEN");
  await picker.reload("", { tokenUnknown: true });
  expect(picker.view([]).status).toMatchObject({ kind: "error" });
  expect(picker.view([]).status.text()).toMatch(/keyring/);
  expect(calls.load).toEqual([]);
});

test("loads the suggestions once per token: owners/* first, then repos by your open PRs, with tags", async () => {
  const { picker, calls } = setup();
  const loading = picker.reload("tok");
  expect(picker.view([]).status).toMatchObject({ kind: "busy" });
  await loading;
  await picker.reload("tok");
  expect(calls.load).toEqual(["tok"]);
  const view = picker.view([]);
  expect(view.status).toBeNull();
  expect(ids(view)).toEqual(["acme/*", "other/*", "me/*", "acme/web", "acme/api", "other/old"]);
  const tags = Object.fromEntries(view.rows.map((r) => [r.id, r.tags.map((tag) => tag.text || tag.icon)]));
  expect(tags["acme/*"]).toEqual(["all repositories"]);
  expect(tags["acme/web"]).toEqual(["2 of 4 mine"]);
  expect(tags["acme/api"]).toEqual(["1 of 4 mine", "lock"]);
  expect(tags["other/old"]).toEqual(["4 open PRs", "archived"]);
  expect(view.rows.find((r) => r.id === "other/old").description).toBe("Old things");
});

test("selected repos and the repos an owner/* covers are not offered", async () => {
  const { picker } = setup();
  await picker.reload("tok");
  expect(ids(picker.view(["acme/*", "other/old"]))).toEqual(["other/*", "me/*"]);
});

test("a failed load says why, follows the language, and a later reload tries again", async () => {
  let fail = true;
  const { picker, calls } = setup({
    load: async () => {
      if (fail) throw new Error("boom");
      return DATA;
    },
  });
  await picker.reload("tok");
  const { status } = picker.view([]);
  expect(status).toMatchObject({ kind: "error" });
  expect(status.text()).toBe("Could not load the list: boom");
  setLanguage("ru");
  expect(status.text()).toContain("boom");
  expect(status.text()).not.toBe("Could not load the list: boom");
  fail = false;
  await picker.reload("tok");
  expect(calls.load).toEqual(["tok", "tok"]);
  expect(picker.view([]).status).toBeNull();
});

test("a load for a token replaced meanwhile is dropped", async () => {
  const first = deferred();
  const { picker } = setup({ load: (token) => (token === "old" ? first.promise : Promise.resolve({ viewer: "new", openRepos: [], recentRepos: [] })) });
  const old = picker.reload("old");
  await picker.reload("new");
  first.resolve(DATA);
  await old;
  expect(ids(picker.view([]))).toEqual(["new/*"]);
});

test("GitHub is searched 350 ms after typing stops, with the typed token; only the last query counts", async () => {
  const { picker, timers, calls } = setup({ search: async () => [repo("zed/web-kit")] });
  await picker.reload("tok");
  picker.setQuery("we", "typed");
  picker.setQuery("web", "typed");
  expect(timers.pending.size).toBe(1);
  expect([...timers.pending.values()][0].ms).toBe(SEARCH_DEBOUNCE_MS);
  expect(calls.search).toEqual([]);
  await timers.fire();
  expect(calls.search).toEqual([["typed", { scoped: "web in:name user:acme user:other user:me", global: "web in:name" }]]);
  const view = picker.view([]);
  expect(ids(view)).toEqual(["acme/web", "zed/web-kit"]);
  expect(view.firstRemote).toBe(1);
  expect(view.status).toBeNull();
});

test("searching shows a spinner status; a failed search says why; no token or a short query does not search", async () => {
  const pending = deferred();
  const { picker, timers, calls } = setup({ search: () => pending.promise });
  await picker.reload("tok");
  picker.setQuery("w", "typed");
  expect(timers.pending.size).toBe(0);
  picker.setQuery("web", "");
  expect(timers.pending.size).toBe(0);
  picker.setQuery("web", "typed");
  const fired = timers.fire();
  expect(picker.view([]).status).toMatchObject({ kind: "busy" });
  expect(picker.view([]).status.text()).toBe("Searching GitHub…");
  pending.reject(new Error("offline"));
  await fired;
  expect(picker.view([]).status.text()).toBe("Search failed: offline");
  expect(calls.search).toHaveLength(1);
  // A new query clears a pending search's spinner.
  picker.setQuery("web", "typed");
  picker.setQuery("", "typed");
  expect(picker.view([]).status?.text()).toBe("Search failed: offline");
});

test("a search answered after the query changed is dropped", async () => {
  const slow = deferred();
  const { picker, timers } = setup({ search: () => slow.promise });
  await picker.reload("tok");
  picker.setQuery("web", "typed");
  const fired = timers.fire();
  picker.setQuery("api", "typed");
  slow.resolve([repo("zed/web-kit")]);
  await fired;
  expect(ids(picker.view([]))).toEqual(["acme/api"]);
});

test("a typed exact name: offered as a manual row last, or the status says it is already selected or covered", async () => {
  const { picker } = setup();
  await picker.reload("tok");
  picker.setQuery("acme/new", "");
  const view = picker.view([]);
  expect(view.rows.at(-1)).toMatchObject({ id: "acme/new", manual: true });
  expect(view.rows.at(-1).tags.map((tag) => tag.text)).toEqual(["add manually"]);
  picker.setQuery("acme/web", "");
  expect(picker.view(["acme/web"]).status.text()).toBe("acme/web is already selected");
  expect(picker.view(["acme/*"]).status.text()).toBe("acme/web is already part of acme/*");
  picker.setQuery("zzzz", "");
  expect(picker.view([]).status.text()).toBe("Nothing found");
});

test("dispose stops the pending search and drops late results", async () => {
  const late = deferred();
  const { picker, timers, changes } = setup({ load: () => late.promise });
  const loading = picker.reload("tok");
  picker.setQuery("acme/x", "typed");
  const before = changes();
  picker.dispose();
  expect(timers.pending.size).toBe(0);
  late.resolve(DATA);
  await loading;
  expect(changes()).toBe(before);
});

test("approvals rows: sources, spin values and the form text", () => {
  const form = { repos: ["a/b", "c/*"], review: { repos: ["x/y", "z/*"] } };
  expect(approvalSources(form, ["q/r"])).toEqual(["x/y", "q/r"]);
  expect(folderSources(form)).toEqual(["x/y", "a/b"]);
  expect(approvalsValue("")).toBe(0);
  expect(approvalsValue("3")).toBe(3);
  expect(approvalsValue("11")).toBe(0);
  expect(approvalsValue("2.5")).toBe(0);
  expect(approvalsText(0)).toBe("");
  expect(approvalsText(4)).toBe("4");
  expect(parseApprovals("as on GitHub")).toBe(0);
  expect(parseApprovals(" 7 ")).toBe(7);
  expect(parseApprovals("42")).toBe(10);
  expect(parseApprovals("")).toBe(0);
});

test("rowKeys: one per repo, ignoring case, and whether it can be removed", () => {
  expect(rowKeys([{ repo: "A/b", removable: false }, { repo: "c/D", removable: true }])).toEqual(["a/b fixed", "c/d"]);
});

test("folderPath: ~ and ~/ become the home folder; other relative paths are not ok", () => {
  expect(folderPath("~/projects/web", "/home/me")).toEqual({ path: "/home/me/projects/web", ok: true });
  expect(folderPath("  ~/x ", "/home/me/")).toEqual({ path: "/home/me/x", ok: true });
  expect(folderPath("~", "/home/me")).toEqual({ path: "/home/me", ok: true });
  expect(folderPath("/srv/web", "/home/me")).toEqual({ path: "/srv/web", ok: true });
  expect(folderPath("", "/home/me")).toEqual({ path: "", ok: true });
  expect(folderPath("~other/web", "/home/me")).toEqual({ path: "~other/web", ok: false });
  expect(folderPath("projects/web", "/home/me")).toEqual({ path: "projects/web", ok: false });
  expect(isFolderPath("   ")).toBe(true);
  expect(isFolderPath("~/x")).toBe(false);
  expect(isFolderPath("/x")).toBe(true);
});

test("expandFolders: what Save stores has every ~ path expanded, the rest untouched", () => {
  const folders = { "a/b": "~/x", "c/d": "/srv/y", "e/f": "rel/z", "g/h": "", "i/j": " ~ " };
  expect(expandFolders(folders, "/home/me")).toEqual({ "a/b": "/home/me/x", "c/d": "/srv/y", "e/f": "rel/z", "g/h": "", "i/j": "/home/me" });
  expect(folders["a/b"]).toBe("~/x");
  const absolute = { "a/b": "/x", "c/d": "~other/y" };
  expect(expandFolders(absolute, "/home/me")).toBe(absolute);
});

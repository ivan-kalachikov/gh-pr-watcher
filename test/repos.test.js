import { test } from "vitest";
import assert from "node:assert/strict";
import { buildSuggestions, buildRepoSearch, pickerItems, toggleRepo, coveringWildcard, prCountTag, pickerTags } from "../lib/repos.js";
import { searchRepositories } from "../lib/github.js";

const r = (nameWithOwner, extra = {}) => ({ nameWithOwner, isArchived: false, isPrivate: false, description: null, ...extra });

const { items: suggestions, owners } = buildSuggestions({
  viewer: "ivan",
  openRepos: [r("VC/front", { openPullRequests: { totalCount: 9 } }), r("VC/front"), r("VC/cms"), r("ivan/pet")],
  recentRepos: [r("VC/front"), r("VC/deploy", { isArchived: true }), r("Other/lib")],
});

test("suggestions rank repos by open PRs and add owner wildcards", () => {
  assert.deepEqual(owners, ["VC", "ivan", "Other"]);
  assert.deepEqual(
    suggestions.map((i) => `${i.id}:${i.openPrs}`),
    ["VC/*:0", "ivan/*:0", "Other/*:0", "VC/front:2", "VC/cms:1", "ivan/pet:1", "VC/deploy:0", "Other/lib:0"],
  );
  assert.equal(suggestions.find((i) => i.id === "VC/deploy").archived, true);
});

test("search strings scope to your owners and to an owner prefix", () => {
  assert.equal(buildRepoSearch("a", owners), null);
  assert.deepEqual(buildRepoSearch("front", owners), {
    scoped: "front in:name user:VC user:ivan user:Other",
    global: "front in:name",
  });
  assert.deepEqual(buildRepoSearch("VC/fr", owners), { scoped: "user:VC fr in:name", global: null });
  assert.deepEqual(buildRepoSearch("https://github.com/VC/", owners), { scoped: "user:VC sort:updated", global: null });
  assert.equal(buildRepoSearch("bad owner!/x", owners), null);
});

const ids = (rows) => rows.map((x) => x.id);

test("empty query lists selections first, then suggestions", () => {
  const rows = pickerItems({ query: "", suggestions, remote: [], selected: ["Elsewhere/thing", "VC/cms"] });
  assert.deepEqual(ids(rows).slice(0, 3), ["Elsewhere/thing", "VC/cms", "VC/*"]);
  assert.equal(rows.find((x) => x.id === "VC/cms").checked, true);
  assert.equal(rows.length, suggestions.length + 1);
});

test("query filters locally and appends GitHub results without duplicates", () => {
  const remote = [
    { id: "VC/front", owner: "VC", name: "front", wildcard: false, openPrs: 0 },
    { id: "X/frontier", owner: "X", name: "frontier", wildcard: false, openPrs: 0 },
  ];
  const rows = pickerItems({ query: "front", suggestions, remote, selected: [] });
  assert.deepEqual(ids(rows), ["VC/front", "X/frontier"]);
  assert.equal(rows[1].remote, true);
  assert.equal(rows[0].openPrs, 2, "the suggestion wins over the bare search hit");
});

test("a typed owner/name or URL can be added even when unknown", () => {
  const rows = pickerItems({ query: "https://github.com/New/repo", suggestions, remote: [], selected: [] });
  assert.equal(rows[0].id, "New/repo");
  assert.equal(rows[0].manual, true);

  const prefix = pickerItems({
    query: "VC/fr",
    suggestions,
    remote: [{ id: "VC/frost", owner: "VC", name: "frost", wildcard: false, openPrs: 0 }],
    selected: [],
  });
  assert.deepEqual(ids(prefix), ["VC/front", "VC/frost", "VC/fr"], "a half-typed name stays below real matches");
  const wildcard = pickerItems({ query: "VC/*", suggestions, remote: [], selected: [] });
  assert.equal(wildcard[0].id, "VC/*");
  assert.equal(wildcard[0].manual, undefined, "known wildcard is not marked manual");
});

test("repos covered by a selected wildcard are shown checked and locked", () => {
  const rows = pickerItems({ query: "", suggestions, remote: [], selected: ["vc/*"] });
  const front = rows.find((x) => x.id === "VC/front");
  assert.equal(front.checked, true);
  assert.equal(front.coveredBy, "vc/*");
  assert.equal(rows.find((x) => x.id === "VC/*").checked, true);
  assert.equal(coveringWildcard("ivan/pet", ["vc/*"]), null);
});

test("toggle adds and removes case-insensitively", () => {
  assert.deepEqual(toggleRepo(["VC/front"], "vc/FRONT"), []);
  assert.deepEqual(toggleRepo(["VC/front"], "VC/cms"), ["VC/front", "VC/cms"]);
});

test("searchRepositories sends only the present parts and dedupes", async () => {
  let body;
  const fetchImpl = async (_u, init) => {
    body = JSON.parse(init.body);
    return {
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => ({ data: { scoped: { nodes: [r("VC/front"), {}] }, global: { nodes: [r("vc/front"), r("X/y")] } } }),
    };
  };
  const out = await searchRepositories("t", { scoped: "a", global: "b" }, fetchImpl);
  assert.deepEqual(Object.keys(body.variables), ["scoped", "global"]);
  assert.deepEqual(out.map((x) => x.nameWithOwner), ["VC/front", "X/y"]);
  assert.deepEqual(await searchRepositories("t", { scoped: null, global: null }, fetchImpl), []);
});

test("suggestions carry the repo's total of open PRs; wildcards have none", () => {
  assert.equal(suggestions.find((i) => i.id === "VC/front").totalPrs, 9);
  assert.equal(suggestions.find((i) => i.id === "VC/cms").totalPrs, null);
  assert.equal(suggestions.find((i) => i.id === "VC/*").totalPrs, undefined);
});

test("PR-count tag shows yours out of all, or all open when none is yours", () => {
  const mine = ["мой", "моих", "моих"];
  assert.deepEqual(prCountTag({ openPrs: 1, totalPrs: 9 }, mine), { accent: true, text: "1 мой из 9 PR" });
  assert.deepEqual(prCountTag({ openPrs: 3, totalPrs: 44 }, mine), { accent: true, text: "3 моих из 44 PR" });
  assert.deepEqual(prCountTag({ openPrs: 2, totalPrs: null }, mine), { accent: true, text: "2 моих PR" });
  assert.deepEqual(prCountTag({ openPrs: 0, totalPrs: 5 }, mine), { accent: false, text: "5 открытых PR" });
  assert.deepEqual(prCountTag({ openPrs: 0, totalPrs: 1 }, mine), { accent: false, text: "1 открытый PR" });
  assert.equal(prCountTag({ openPrs: 0, totalPrs: 0 }, mine), null);
  assert.equal(prCountTag({ id: "VC/*", wildcard: true, openPrs: 0 }, mine), null);
  const review = ["на ревью", "на ревью", "на ревью"];
  assert.equal(prCountTag({ openPrs: 2, totalPrs: 7 }, review).text, "2 на ревью из 7 PR");
});

test("picker tags: what covers the row, or its kind, count, origin, archive and privacy", () => {
  const forms = ["мой", "моих", "моих"];
  assert.deepEqual(pickerTags({ id: "VC/front", coveredBy: "VC/*", openPrs: 2, isPrivate: true }, forms), [{ text: "входит в VC/*" }]);
  assert.deepEqual(pickerTags({ id: "VC/*", wildcard: true, openPrs: 0 }, forms), [{ text: "все репозитории" }]);
  assert.deepEqual(pickerTags({ id: "a/b", openPrs: 2, totalPrs: 9, archived: true, isPrivate: true }, forms), [
    { accent: true, text: "2 моих из 9 PR" },
    { text: "архив" },
    { text: "", icon: "lock", title: "Приватный" },
  ]);
  assert.deepEqual(pickerTags({ id: "a/b", openPrs: 0, manual: true }, forms), [{ text: "добавить вручную" }]);
});

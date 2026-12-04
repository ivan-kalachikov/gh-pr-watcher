import { test } from "vitest";
import assert from "node:assert/strict";
import {
  BACKUP_APP,
  BACKUP_VERSION,
  buildBackup,
  parseBackup,
  importedStorage,
  backupFileName,
  tokenChangeResets,
  importPlan,
  readLocalStorage,
  replaceLocalStorage,
} from "../lib/backup.js";

const storage = {
  settings: { token: "secret", repos: ["o/r"], review: { repos: ["o/*"] } },
  reviewIgnored: { "o/r#1": { ignoredAt: "2026-12-01T00:00:00Z" } },
  reviewHiddenAuthors: { bot: { login: "bot", hiddenAt: "2026-12-01T00:00:00Z" } },
  state: { prs: {} },
};
const local = { popupTab: "review", reviewSort: "oldest", collapsedRepos: '["o/r"]' };
const NOW = Date.parse("2026-12-04T10:00:00Z");

test("a backup holds all storage and the popup's localStorage, without the token unless asked", () => {
  const b = buildBackup(storage, local, { now: NOW });
  assert.equal(b.app, BACKUP_APP);
  assert.equal(b.version, BACKUP_VERSION);
  assert.equal(b.exportedAt, "2026-12-04T10:00:00.000Z");
  assert.equal(b.storage.settings.token, "");
  assert.deepEqual(b.storage.settings.repos, ["o/r"]);
  assert.deepEqual(b.storage.reviewHiddenAuthors, storage.reviewHiddenAuthors);
  assert.deepEqual(b.localStorage, local);
  assert.equal(storage.settings.token, "secret", "the source is not changed");
  assert.equal(buildBackup(storage, local, { withToken: true, now: NOW }).storage.settings.token, "secret");
});

test("parseBackup reads its own files and rejects anything else", () => {
  const text = JSON.stringify(buildBackup(storage, local, { withToken: true, now: NOW }));
  const parsed = parseBackup(text);
  assert.deepEqual(parsed.storage, storage);
  assert.deepEqual(parsed.localStorage, local);
  assert.equal(parsed.hasToken, true);
  assert.throws(() => parseBackup("not json"), /не удалось прочитать/);
  assert.throws(() => parseBackup(JSON.stringify({ app: "other" })), /не файл настроек/);
  assert.throws(() => parseBackup(JSON.stringify({ app: BACKUP_APP, version: 99 })), /версия/);
  const odd = parseBackup(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, storage: [], localStorage: { a: "x", b: 1 } }));
  assert.deepEqual(odd.storage, {});
  assert.deepEqual(odd.localStorage, { a: "x" }, "only string values go back into localStorage");
});

test("importing a file without a token keeps the token already set", () => {
  const parsed = parseBackup(JSON.stringify(buildBackup(storage, local, { now: NOW })));
  assert.equal(parsed.hasToken, false);
  assert.equal(importedStorage({ settings: { token: "current" } }, parsed).settings.token, "current");
  assert.equal(importedStorage({}, parsed).settings.token, "");
  const withToken = parseBackup(JSON.stringify(buildBackup(storage, local, { withToken: true, now: NOW })));
  assert.equal(importedStorage({ settings: { token: "current" } }, withToken).settings.token, "secret");
});

test("the file name carries the date", () => {
  assert.equal(backupFileName(NOW), "gh-pr-watcher-settings-2026-12-04.json");
});

test("a token change resets the account's data unless the same write brings that data", () => {
  const change = (a, b, extra = {}) => ({ settings: { oldValue: a && { token: a }, newValue: b && { token: b } }, ...extra });
  assert.equal(tokenChangeResets(change("a", "b")), true, "another account");
  assert.equal(tokenChangeResets(change(undefined, "b")), true, "first token");
  assert.equal(tokenChangeResets(change("a", "a")), false);
  assert.equal(tokenChangeResets(change(undefined, "b", { state: { newValue: {} } })), false, "import");
  assert.equal(tokenChangeResets(change("a", "b", { reviewState: { newValue: {} } })), false, "import");
  assert.equal(tokenChangeResets({ reviewIgnored: {} }), false, "no settings change");
});

test("import writes in one go: keys missing from the file are removed, not cleared first", () => {
  const parsed = parseBackup(JSON.stringify(buildBackup(storage, local, { withToken: true, now: NOW })));
  const { set, remove } = importPlan({ settings: {}, extra: 1, state: {} }, parsed);
  assert.deepEqual(Object.keys(set).sort(), Object.keys(storage).sort());
  assert.deepEqual(remove, ["extra"]);
});

function memoryLocalStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    clear: () => map.clear(),
    entries: () => Object.fromEntries(map),
  };
}

test("the popup's localStorage is read whole and replaced whole; an unreadable one is skipped", () => {
  const ls = memoryLocalStorage({ popupTab: "review", stale: "x" });
  assert.deepEqual(readLocalStorage(ls), { popupTab: "review", stale: "x" });
  replaceLocalStorage({ popupTab: "mine", mineSort: "new" }, ls);
  assert.deepEqual(ls.entries(), { popupTab: "mine", mineSort: "new" });

  const broken = {
    get length() {
      throw new Error("denied");
    },
    clear() {
      throw new Error("denied");
    },
  };
  assert.deepEqual(readLocalStorage(broken), {});
  assert.doesNotThrow(() => replaceLocalStorage({ a: "b" }, broken));
});

import { beforeEach, expect, test } from "vitest";
import { exportBackup, importBackup } from "../gnome/src/backup-io.js";
import { withTokenStore } from "../gnome/src/token-settings.js";
import { createUiStorage } from "../gnome/src/ui-storage.js";
import { setLanguage } from "../lib/i18n.js";

beforeEach(() => setLanguage("en"));

function fileStore(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    get: async (keys) => {
      if (keys === null || keys === undefined) return structuredClone(data);
      const list = typeof keys === "string" ? [keys] : keys;
      return structuredClone(Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    set: async (items) => void Object.assign(data, structuredClone(items)),
    remove: async (keys) => void [].concat(keys).forEach((k) => delete data[k]),
    onChanged: () => () => {},
  };
}

function fakeSecrets(token = "", { failSet = false } = {}) {
  const s = {
    token,
    get: async () => s.token,
    set: async (v) => {
      if (failSet) throw Object.assign(new Error("keyring locked"), { kind: "auth" });
      s.token = v;
    },
    clear: async () => void (s.token = ""),
  };
  return s;
}

function setup({ files = {}, token = "", ui = {}, failSet = false } = {}) {
  const raw = fileStore(files);
  const secrets = fakeSecrets(token, { failSet });
  const uiData = { ...ui };
  const uiStorage = createUiStorage({
    load: () => ({ ...uiData }),
    save: (k, v) => (v === null ? delete uiData[k] : (uiData[k] = v)),
  });
  return { raw, secrets, store: withTokenStore(raw, secrets), ui: uiStorage, uiData };
}

const chromeBackup = (settings, localStorage = {}, extra = {}) =>
  JSON.stringify({ app: "gh-pr-watcher", version: 1, exportedAt: "2026-01-01T00:00:00.000Z", storage: { settings, ...extra }, localStorage });

test("export without the token blanks it; with the token includes it", async () => {
  const env = setup({ files: { settings: { token: "", tokenRev: "r1", repos: ["a/b"] }, state: { prs: {} } }, token: "ghp_x", ui: { reviewSort: "oldest" } });
  const now = Date.UTC(2026, 11, 21);
  const without = JSON.parse(await exportBackup({ ...env, withToken: false, now }));
  expect(without).toMatchObject({ app: "gh-pr-watcher", version: 1, exportedAt: "2026-12-21T00:00:00.000Z", localStorage: { reviewSort: "oldest" } });
  expect(without.storage.settings.token).toBe("");
  expect(without.storage.settings.repos).toEqual(["a/b"]);
  expect(without.storage.settings).not.toHaveProperty("tokenRev");
  expect(without.storage.state).toEqual({ prs: {} });
  const withToken = JSON.parse(await exportBackup({ ...env, withToken: true, now }));
  expect(withToken.storage.settings.token).toBe("ghp_x");
});

test("import of a Chrome backup moves the token into the keyring and restores ui keys", async () => {
  const env = setup({ files: { settings: { token: "", repos: [] }, stale: 1 }, ui: { old: "x" } });
  await importBackup(chromeBackup({ token: "ghp_x", repos: ["a/b"] }, { reviewSort: "oldest" }, { state: { prs: {} } }), env);
  expect(env.secrets.token).toBe("ghp_x");
  expect(env.raw.data.settings.token).toBe("");
  expect(env.raw.data.settings.repos).toEqual(["a/b"]);
  expect(JSON.stringify(env.raw.data)).not.toContain("ghp_x");
  expect(env.raw.data.state).toEqual({ prs: {} });
  expect(env.raw.data).not.toHaveProperty("stale");
  expect(env.ui.getItem("reviewSort")).toBe("oldest");
  expect(env.ui.getItem("old")).toBeNull();
  expect(env.uiData).toEqual({ reviewSort: "oldest" });
});

test("the GNOME install marker survives an import and stays out of an export", async () => {
  const env = setup({ files: { settings: { token: "", repos: [] } }, ui: { gnomeInstalledVersion: "0.2.0", reviewSort: "need" } });
  const exported = JSON.parse(await exportBackup({ ...env, withToken: false }));
  expect(exported.localStorage).toEqual({ reviewSort: "need" });
  // A file from another install (or one that carries a marker) never moves this one.
  await importBackup(chromeBackup({ token: "", repos: [] }, { reviewSort: "oldest", gnomeInstalledVersion: "9.9.9" }), env);
  expect(env.uiData).toEqual({ gnomeInstalledVersion: "0.2.0", reviewSort: "oldest" });
});

test("import without a token keeps the current one", async () => {
  const env = setup({ files: { settings: { token: "", repos: [] } }, token: "ghp_keep" });
  await importBackup(chromeBackup({ token: "", repos: ["c/d"] }), env);
  expect(env.secrets.token).toBe("ghp_keep");
  expect(env.raw.data.settings).toMatchObject({ token: "", repos: ["c/d"] });
});

test("a backup without settings clears the keyring token too", async () => {
  const env = setup({ files: { settings: { token: "", repos: ["a/b"] } }, token: "ghp_old" });
  await importBackup(JSON.stringify({ app: "gh-pr-watcher", version: 1, storage: { state: { prs: {} } }, localStorage: {} }), env);
  expect(env.secrets.token).toBe("");
  expect(env.raw.data).not.toHaveProperty("settings");
  expect(env.raw.data.state).toEqual({ prs: {} });
});

test("a backup without settings reports an unavailable keyring but applies the rest", async () => {
  const env = setup({ files: { settings: { token: "" } }, token: "ghp_old" });
  env.secrets.clear = async () => {
    throw Object.assign(new Error("keyring locked"), { kind: "auth" });
  };
  env.secrets.get = async () => "ghp_old";
  await expect(importBackup(JSON.stringify({ app: "gh-pr-watcher", version: 1, storage: { state: {} }, localStorage: {} }), env)).rejects.toMatchObject({ kind: "auth" });
  expect(env.raw.data).not.toHaveProperty("settings");
  expect(env.raw.data.state).toEqual({});
});

test("a token-less import never touches the keyring, even when it cannot be read", async () => {
  const env = setup({ files: { settings: { token: "", tokenRev: "r1", repos: [] } }, token: "ghp_keep" });
  let cleared = 0;
  env.secrets.get = async () => {
    throw new Error("keyring locked");
  };
  env.secrets.clear = async () => void cleared++;
  await importBackup(chromeBackup({ token: "", repos: ["c/d"] }), env);
  expect(cleared).toBe(0);
  expect(env.secrets.token).toBe("ghp_keep");
  expect(env.raw.data.settings).toMatchObject({ token: "", tokenRev: "r1", repos: ["c/d"] });
});

test("a keyring failure still applies the rest of the import, then reports it", async () => {
  const env = setup({ failSet: true });
  await expect(importBackup(chromeBackup({ token: "ghp_x", repos: ["a/b"] }, { k: "v" }), env)).rejects.toMatchObject({ kind: "auth" });
  expect(env.raw.data.settings.repos).toEqual(["a/b"]);
  expect(JSON.stringify(env.raw.data)).not.toContain("ghp_x");
  expect(env.ui.getItem("k")).toBe("v");
});

test("bad files are rejected before anything changes", async () => {
  const env = setup({ files: { settings: { token: "", repos: ["keep"] } } });
  await expect(importBackup("nope", env)).rejects.toThrow(/JSON/i);
  await expect(importBackup('{"app":"other"}', env)).rejects.toThrow();
  await expect(importBackup('{"app":"gh-pr-watcher","version":9}', env)).rejects.toThrow(/9/);
  expect(env.raw.data.settings.repos).toEqual(["keep"]);
});

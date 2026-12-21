import { expect, test } from "vitest";
import { withTokenStore } from "../gnome/src/token-settings.js";

function fakeStore(initial = {}) {
  const data = { ...initial };
  const listeners = new Set();
  return {
    data,
    get: async (keys) => {
      if (keys === null || keys === undefined) return structuredClone(data);
      const list = typeof keys === "string" ? [keys] : keys;
      return structuredClone(Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    set: async (items) => Object.assign(data, structuredClone(items)),
    remove: async (keys) => [].concat(keys).forEach((k) => delete data[k]),
    onChanged: (l) => (listeners.add(l), () => listeners.delete(l)),
    emit: (changes) => listeners.forEach((l) => l(changes)),
  };
}

function fakeSecrets(token = "", { fail = false } = {}) {
  const s = {
    token,
    clears: 0,
    get: async () => {
      if (fail) throw new Error("keyring locked");
      return s.token;
    },
    set: async (v) => {
      if (fail) throw new Error("keyring locked");
      s.token = v;
    },
    clear: async () => {
      s.clears++;
      s.token = "";
    },
  };
  return s;
}

test("token is stripped on write and restored on read", async () => {
  const store = fakeStore();
  const secrets = fakeSecrets();
  const wrapped = withTokenStore(store, secrets);
  await wrapped.set({ settings: { token: "ghp_x", repos: ["a/b"] }, other: 1 });
  expect(store.data.settings).toEqual({ token: "", repos: ["a/b"] });
  expect(secrets.token).toBe("ghp_x");
  expect(JSON.stringify(store.data)).not.toContain("ghp_x");
  expect((await wrapped.get("settings")).settings.token).toBe("ghp_x");
  expect((await wrapped.get(null)).settings.token).toBe("ghp_x");
  expect((await wrapped.get()).other).toBe(1);
  expect(await wrapped.get("other")).toEqual({ other: 1 });
});

test("empty token clears the secret", async () => {
  const store = fakeStore();
  const secrets = fakeSecrets("old");
  const wrapped = withTokenStore(store, secrets);
  await wrapped.set({ settings: { token: "", repos: [] } });
  expect(secrets.clears).toBe(1);
  expect(secrets.token).toBe("");
  expect(store.data.settings.token).toBe("");
});

test("a failing keyring yields an empty token and records the error, never writes the token to the store", async () => {
  const store = fakeStore({ settings: { token: "", repos: [] } });
  const secrets = fakeSecrets("", { fail: true });
  const wrapped = withTokenStore(store, secrets);
  expect(wrapped.lastSecretError()).toBeNull();
  expect((await wrapped.get("settings")).settings.token).toBe("");
  expect(wrapped.lastSecretError().message).toBe("keyring locked");
  await expect(wrapped.set({ settings: { token: "ghp_secret", repos: [] } })).rejects.toThrow("keyring locked");
  expect(JSON.stringify(store.data)).not.toContain("ghp_secret");
});

test("a legacy token in the stored file is moved to the keyring when keyring is empty", async () => {
  const store = fakeStore({ settings: { token: "ghp_old" } });
  const secrets = fakeSecrets("");
  const wrapped = withTokenStore(store, secrets);
  expect((await wrapped.get("settings")).settings.token).toBe("ghp_old");
});

test("changes carry the restored token; a token-only change still emits", async () => {
  const store = fakeStore({ settings: { token: "", repos: [] } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  const off = wrapped.onChanged((c) => seen.push(c));
  store.emit({ settings: { oldValue: { token: "", repos: [] }, newValue: { token: "", repos: ["a/b"] } }, x: { newValue: 1 } });
  await new Promise((r) => setTimeout(r, 0));
  expect(seen[0].settings.newValue).toEqual({ token: "ghp_1", repos: ["a/b"] });
  expect(seen[0].x).toEqual({ newValue: 1 });

  await wrapped.set({ settings: { token: "ghp_2", repos: [] } });
  await new Promise((r) => setTimeout(r, 0));
  expect(seen[1].settings.newValue.token).toBe("ghp_2");
  expect(seen[1].settings.oldValue.token).toBe("ghp_1");
  off();
});

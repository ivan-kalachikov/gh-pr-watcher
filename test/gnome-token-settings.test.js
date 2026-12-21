import { expect, test } from "vitest";
import { withTokenStore } from "../gnome/src/token-settings.js";
import { tokenChangeResets } from "../lib/backup.js";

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

function fakeSecrets(token = "", opts = {}) {
  const fail = opts.fail;
  const s = {
    token,
    clears: 0,
    get: async () => {
      if (fail) throw new Error("keyring locked");
      return s.token;
    },
    sets: 0,
    set: async (v) => {
      s.sets++;
      if (fail || opts.failSet) throw new Error("keyring locked");
      s.token = v;
    },
    clear: async () => {
      s.clears++;
      if (opts.failSet) throw new Error("keyring locked");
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
  expect(store.data.settings).toMatchObject({ token: "", repos: ["a/b"] });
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

const tick = () => new Promise((r) => setTimeout(r, 0));

test("a legacy file token is moved to the keyring and scrubbed from the file", async () => {
  const store = fakeStore({ settings: { token: "ghp_old", repos: [] } });
  const secrets = fakeSecrets("");
  const wrapped = withTokenStore(store, secrets);
  expect((await wrapped.get("settings")).settings.token).toBe("ghp_old");
  expect(secrets.token).toBe("ghp_old");
  expect(store.data.settings.token).toBe("");
});

test("legacy migration failure keeps using the file token, does not scrub, records the error", async () => {
  const store = fakeStore({ settings: { token: "ghp_old" } });
  const secrets = fakeSecrets("", { failSet: true });
  const wrapped = withTokenStore(store, secrets);
  expect((await wrapped.get("settings")).settings.token).toBe("ghp_old");
  expect(store.data.settings.token).toBe("ghp_old");
  expect(wrapped.lastSecretError()).not.toBeNull();
});

test("token + repos changed in one save: oldValue.token differs from newValue.token", async () => {
  const store = fakeStore({ settings: { token: "", repos: [] } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick();
  const old = structuredClone(store.data.settings);
  await wrapped.set({ settings: { token: "ghp_2", repos: ["a/b"] } });
  store.emit({ settings: { oldValue: old, newValue: structuredClone(store.data.settings) } });
  await tick();
  expect(seen[0].settings.oldValue.token).toBe("ghp_1");
  expect(seen[0].settings.newValue.token).toBe("ghp_2");
});

test("token-only save changes the file text (tokenRev) so other processes see it", async () => {
  const store = fakeStore({ settings: { token: "", repos: [] } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const before = JSON.stringify(store.data.settings);
  await wrapped.set({ settings: { token: "ghp_2", repos: [] } });
  const after = JSON.stringify(store.data.settings);
  expect(after).not.toBe(before);
  expect(after).not.toContain("ghp_2");
  // unchanged token keeps the rev, so no spurious change
  await wrapped.set({ settings: { token: "ghp_2", repos: [] } });
  expect(JSON.stringify(store.data.settings)).toBe(after);
});

test("external write: the keyring changed, file got a new rev -> old/new tokens differ", async () => {
  const store = fakeStore({ settings: { token: "", repos: [], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick();
  secrets.token = "ghp_9";
  store.emit({ settings: { oldValue: { token: "", tokenRev: "a" }, newValue: { token: "", tokenRev: "b" } } });
  await tick();
  expect(seen[0].settings.oldValue.token).toBe("ghp_1");
  expect(seen[0].settings.newValue.token).toBe("ghp_9");
});

test("unchanged token does not touch the keyring; a failing keyring does not block other settings", async () => {
  const store = fakeStore({ settings: { token: "", repos: [] } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  await wrapped.set({ settings: { token: "ghp_1", repos: ["a/b"] } });
  expect(secrets.sets).toBe(0);
  expect(store.data.settings.repos).toEqual(["a/b"]);

  const failing = fakeSecrets("ghp_1", { failSet: true });
  const w2 = withTokenStore(store, failing);
  await expect(w2.set({ settings: { token: "ghp_new", repos: ["c/d"] } })).rejects.toThrow("keyring locked");
  expect(store.data.settings.repos).toEqual(["c/d"]);
  expect(JSON.stringify(store.data)).not.toContain("ghp_new");
  expect(w2.lastSecretError()).not.toBeNull();
});

test("keepToken saves the other settings and never touches the keyring or the token's rev", async () => {
  const store = fakeStore({ settings: { token: "", repos: [], tokenRev: "r1" } });
  const secrets = fakeSecrets("ghp_1", { fail: true });
  const wrapped = withTokenStore(store, secrets);
  // The preferences could not read the token, so the form holds "": saving must not clear it.
  await wrapped.set({ settings: { token: "", repos: ["a/b"] } }, { keepToken: true });
  expect(secrets.sets).toBe(0);
  expect(secrets.clears).toBe(0);
  expect(store.data.settings).toEqual({ token: "", repos: ["a/b"], tokenRev: "r1" });
  expect(secrets.token).toBe("ghp_1");
});

test("no events after unsubscribe, order preserved, throwing listener is contained", async () => {
  const store = fakeStore({ settings: { token: "" } });
  const secrets = fakeSecrets("t");
  const wrapped = withTokenStore(store, secrets);
  const order = [];
  const off = wrapped.onChanged((c) => order.push(Object.keys(c)[0]));
  const throwing = wrapped.onChanged(() => {
    throw new Error("boom");
  });
  await tick();
  store.emit({ settings: { newValue: { token: "" } } });
  store.emit({ x: { newValue: 1 } });
  await tick();
  expect(order).toEqual(["settings", "x"]);
  off();
  throwing();
  store.emit({ settings: { newValue: { token: "" } } });
  await tick();
  expect(order).toEqual(["settings", "x"]);
});

test("a keyring failing during a settings change reads as an unchanged token, so nothing resets", async () => {
  const store = fakeStore({ settings: { token: "", repos: ["a/b"], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick(); // seenToken = "ghp_1"
  secrets.get = async () => {
    throw new Error("keyring locked");
  };
  store.emit({ settings: { oldValue: { token: "", repos: ["a/b"], tokenRev: "a" }, newValue: { token: "", repos: ["c/d"], tokenRev: "a" } } });
  await tick();
  const change = seen[0].settings;
  expect(change.oldValue.token).toBe("ghp_1");
  expect(change.newValue.token).toBe("ghp_1");
  expect(tokenChangeResets(seen[0])).toBe(false);
  expect(wrapped.lastSecretError()).not.toBeNull();
});

test("seed failed (keyring locked at subscribe), then a settings change after unlock: nothing resets", async () => {
  const store = fakeStore({ settings: { token: "", repos: ["a/b"], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const locked = secrets.get;
  secrets.get = async () => {
    throw new Error("keyring locked");
  };
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick(); // the seed read fails: the previous token is unknown
  secrets.get = locked; // the preferences unlocked the keyring
  store.emit({ settings: { oldValue: { token: "", repos: ["a/b"], tokenRev: "a" }, newValue: { token: "", repos: ["c/d"], tokenRev: "a" } } });
  await tick();
  const change = seen[0].settings;
  expect(change.oldValue.token).toBe("ghp_1");
  expect(change.newValue.token).toBe("ghp_1");
  expect(tokenChangeResets(seen[0])).toBe(false);
});

test("seed failed, then a genuine token change (new rev): it resets", async () => {
  const store = fakeStore({ settings: { token: "", repos: [], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const unlocked = secrets.get;
  secrets.get = async () => {
    throw new Error("keyring locked");
  };
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick();
  secrets.get = unlocked;
  secrets.token = "ghp_2";
  store.emit({ settings: { oldValue: { token: "", repos: [], tokenRev: "a" }, newValue: { token: "", repos: [], tokenRev: "b" } } });
  await tick();
  expect(seen[0].settings.newValue.token).toBe("ghp_2");
  expect(tokenChangeResets(seen[0])).toBe(true);
});

test("a settings change with the same rev reports the token unchanged even if the seen token is stale", async () => {
  const store = fakeStore({ settings: { token: "", repos: [], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick(); // seenToken = "ghp_1"
  secrets.token = "ghp_other"; // e.g. the keyring item was edited behind our back
  store.emit({ settings: { oldValue: { token: "", repos: [], tokenRev: "a" }, newValue: { token: "", repos: ["x/y"], tokenRev: "a" } } });
  await tick();
  expect(seen[0].settings.oldValue.token).toBe("ghp_other");
  expect(seen[0].settings.newValue.token).toBe("ghp_other");
  expect(tokenChangeResets(seen[0])).toBe(false);
});

test("a genuine token change with a known previous token still resets", async () => {
  const store = fakeStore({ settings: { token: "", repos: [], tokenRev: "a" } });
  const secrets = fakeSecrets("ghp_1");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick();
  const old = structuredClone(store.data.settings);
  await wrapped.set({ settings: { token: "ghp_2", repos: [] } });
  store.emit({ settings: { oldValue: old, newValue: structuredClone(store.data.settings) } });
  await tick();
  expect(tokenChangeResets(seen[0])).toBe(true);
});

test("the scrub of a legacy file token that moved to the keyring is not a token change", async () => {
  const store = fakeStore({ settings: { token: "ghp_old", repos: [] } });
  const secrets = fakeSecrets("");
  const wrapped = withTokenStore(store, secrets);
  const seen = [];
  wrapped.onChanged((c) => seen.push(c));
  await tick(); // seenToken = "" (the keyring is empty until the migration)
  await wrapped.get("settings"); // migrates and scrubs
  store.emit({ settings: { oldValue: { token: "ghp_old", repos: [] }, newValue: structuredClone(store.data.settings) } });
  await tick();
  expect(seen[0].settings.newValue.token).toBe("ghp_old");
  expect(tokenChangeResets(seen[0])).toBe(false);
});

// Two processes (preferences and shell) over one storage directory: what an import looks like to
// the shell. The fake backend batches file events per directory like gio-files.js's watch.
import { beforeEach, expect, test } from "vitest";
import { importBackup } from "../gnome/src/backup-io.js";
import { createStore } from "../gnome/src/store-core.js";
import { withTokenStore } from "../gnome/src/token-settings.js";
import { createUiStorage } from "../gnome/src/ui-storage.js";
import { tokenChangeResets } from "../lib/backup.js";
import { setLanguage } from "../lib/i18n.js";

beforeEach(() => setLanguage("en"));

/** One directory of JSON files; flush() delivers every key touched since the last flush in one call, to every store. */
function sharedDirectory(initial = {}) {
  const texts = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  const watchers = new Set();
  const pending = new Set();
  const backend = () => ({
    read: async (key) => texts.get(key) ?? null,
    write: async (key, text) => {
      texts.set(key, text);
      pending.add(key);
    },
    remove: async (key) => {
      texts.delete(key);
      pending.add(key);
    },
    list: async () => [...texts.keys()],
    watch: (cb) => {
      watchers.add(cb);
      return () => watchers.delete(cb);
    },
  });
  const flush = () => {
    const keys = [...pending];
    pending.clear();
    if (keys.length) for (const cb of watchers) cb(keys);
  };
  return { backend, flush, texts };
}

function keyring(token) {
  const s = {
    token,
    get: async () => s.token,
    set: async (v) => void (s.token = v),
    clear: async () => void (s.token = ""),
  };
  return s;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function twoProcesses() {
  const dir = sharedDirectory({
    settings: { token: "", tokenRev: "r1", repos: ["old/repo"] },
    state: { prs: { "old/repo#1": { title: "old" } } },
    reviewState: { items: ["old"] },
    reviewIgnored: { "old/repo#1": 1 },
  });
  const secrets = keyring("ghp_old");
  const prefs = withTokenStore(createStore(dir.backend()), secrets);
  const shellFiles = createStore(dir.backend());
  const shell = withTokenStore(shellFiles, secrets);
  await shellFiles.get(null); // the shell has read everything at enable
  const events = [];
  shell.onChanged((changes) => events.push(changes));
  await settle(); // the shell's seed read of the token
  return { dir, secrets, prefs, shell, events };
}

const ui = () => createUiStorage({ load: () => ({}), save: () => {} });

test("an import with another token reaches the shell as one event that does not reset the imported data", async () => {
  const { dir, secrets, prefs, events } = await twoProcesses();
  const backup = {
    app: "gh-pr-watcher",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    storage: {
      settings: { token: "ghp_new", repos: ["new/repo"] },
      state: { prs: { "new/repo#7": { title: "imported" } } },
      reviewState: { items: ["imported"] },
      reviewIgnored: { "new/repo#9": 1 },
    },
    localStorage: {},
  };
  await importBackup(JSON.stringify(backup), { store: prefs, ui: ui() });
  expect(secrets.token).toBe("ghp_new");
  dir.flush();
  await settle();
  await settle();

  expect(events).toHaveLength(1);
  const [changes] = events;
  expect(Object.keys(changes).sort()).toEqual(["reviewIgnored", "reviewState", "settings", "state"]);
  expect(changes.settings.oldValue.token).toBe("ghp_old");
  expect(changes.settings.newValue.token).toBe("ghp_new");
  expect(changes.state.newValue.prs).toHaveProperty("new/repo#7");
  expect(tokenChangeResets(changes)).toBe(false);
});

test("a plain token change in the preferences still resets in the shell", async () => {
  const { dir, prefs, events } = await twoProcesses();
  await prefs.set({ settings: { token: "ghp_new", repos: ["old/repo"] } });
  dir.flush();
  await settle();
  await settle();

  expect(events).toHaveLength(1);
  expect(Object.keys(events[0])).toEqual(["settings"]);
  expect(tokenChangeResets(events[0])).toBe(true);
});

test("a settings save without a token change does not reset in the shell", async () => {
  const { dir, prefs, events } = await twoProcesses();
  await prefs.set({ settings: { token: "ghp_old", repos: ["other/repo"] } });
  dir.flush();
  await settle();
  await settle();

  expect(events).toHaveLength(1);
  expect(tokenChangeResets(events[0])).toBe(false);
});

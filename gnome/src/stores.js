// The extension's storage, opened the same way in the shell and in the preferences process.
// Gio, GLib and Secret only: safe to import from either process.
import GLib from "gi://GLib";
import { createGioBackend } from "./gio-files.js";
import { createStore } from "./store-core.js";
import { createSecretStore } from "./secret-store.js";
import { withTokenStore } from "./token-settings.js";
import { createUiStorage } from "./ui-storage.js";

/** $XDG_DATA_HOME/gh-pr-watcher-gnome/{storage,ui}: storage.local and the localStorage substitute. */
export function dataDirs() {
  const base = GLib.build_filenamev([GLib.get_user_data_dir(), "gh-pr-watcher-gnome"]);
  return { storeDir: GLib.build_filenamev([base, "storage"]), uiDir: GLib.build_filenamev([base, "ui"]) };
}

/**
 * storage.local: `files` is the plain file store (with a file monitor), `local` the same with the
 * token spliced in from the keyring (token-settings.js). `unlock`: reading the token may prompt to
 * unlock the keyring (secret-store.js; the preferences only).
 * @param {string} storeDir
 * @param {{ unlock?: boolean }} [options]
 */
export function openLocalStore(storeDir, { unlock = false } = {}) {
  const files = createStore(createGioBackend(storeDir));
  return { files, local: withTokenStore(files, createSecretStore({ unlock })) };
}

/**
 * localStorage substitute over ui/<key>.json (each file holds the value as a JSON string). Loaded
 * once, asynchronously; saves are queued per store and never block the caller.
 * @param {string} dir
 */
export async function openUiStorage(dir) {
  // No file monitor: each process only needs what it writes itself after the initial load.
  const store = createStore({ ...createGioBackend(dir), watch: () => () => {} });
  const initial = Object.fromEntries(Object.entries(await store.get(null)).filter(([, v]) => typeof v === "string"));
  const ui = createUiStorage({
    load: () => initial,
    save: (key, value) => {
      const write = value === null ? store.remove(key) : store.set({ [key]: value });
      write.catch((error) => console.error(`gh-pr-watcher: cannot save ui key ${key}`, error));
    },
  });
  // A read queues behind every write already made, so awaiting it means they are on disk.
  return { ui, flush: () => store.get([]), dispose: () => store.dispose() };
}

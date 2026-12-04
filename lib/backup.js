import { t } from "./i18n.js";

export const BACKUP_APP = "gh-pr-watcher";
export const BACKUP_VERSION = 1;

const isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Everything in chrome.storage.local plus the popup's localStorage; the token only when asked. */
export function buildBackup(storage, local, { withToken = false, now = Date.now() } = {}) {
  const data = structuredClone(storage ?? {});
  if (!withToken && data.settings) data.settings = { ...data.settings, token: "" };
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    storage: data,
    localStorage: { ...local },
  };
}

export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(t("backupError.notJson"));
  }
  if (parsed?.app !== BACKUP_APP) throw new Error(t("backupError.notBackup"));
  if (parsed.version !== BACKUP_VERSION) throw new Error(t("backupError.unknownVersion", { version: String(parsed.version) }));
  const storage = isPlainObject(parsed.storage) ? parsed.storage : {};
  const local = isPlainObject(parsed.localStorage)
    ? Object.fromEntries(Object.entries(parsed.localStorage).filter(([, v]) => typeof v === "string"))
    : {};
  return { storage, localStorage: local, hasToken: Boolean(storage.settings?.token) };
}

/** What import writes: the file's data, keeping the current token when the file has none. */
export function importedStorage(current, backup) {
  const storage = structuredClone(backup.storage);
  const token = current?.settings?.token;
  if (storage.settings && !storage.settings.token && token) storage.settings = { ...storage.settings, token };
  return storage;
}

/** Import as one write (so the service worker sees settings and data arrive together) plus removal of keys the file lacks. */
export function importPlan(current, backup) {
  const set = importedStorage(current, backup);
  return { set, remove: Object.keys(current ?? {}).filter((k) => !(k in set)) };
}

/** Every entry of the popup's localStorage; none when it cannot be read. */
export function readLocalStorage(storage = globalThis.localStorage) {
  /** @type {Record<string, string>} */
  const out = {};
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null) out[key] = storage.getItem(key) ?? "";
    }
  } catch {
    // Without localStorage the file simply carries no popup state.
  }
  return out;
}

/** Replaces the popup's localStorage with the file's entries. */
export function replaceLocalStorage(entries, storage = globalThis.localStorage) {
  try {
    storage.clear();
    for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
  } catch {
    // Popup state is a convenience; settings are already in place.
  }
}

export function backupFileName(now = Date.now()) {
  return `gh-pr-watcher-settings-${new Date(now).toISOString().slice(0, 10)}.json`;
}

/**
 * A new token means another account whose PRs must be baselined again, unless the same write also
 * brought the data that goes with it (an import).
 */
export function tokenChangeResets(changes) {
  const before = changes?.settings?.oldValue?.token ?? "";
  const after = changes?.settings?.newValue?.token ?? "";
  return before !== after && !changes.state && !changes.reviewState;
}

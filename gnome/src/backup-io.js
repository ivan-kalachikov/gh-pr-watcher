// Settings backup (Task 10), compatible with the Chrome extension's files. Pure: no gi:// imports.
//
// `store` is the token-wrapped storage.local (token-settings.js): it hands out the token from the
// keyring and sends an imported one back there, never to the file. `ui` is the localStorage
// substitute (ui-storage.js).
import { buildBackup, importPlan, parseBackup, readLocalStorage } from "../../lib/backup.js";
import { INSTALLED_KEY } from "./ui-storage.js";

/** The popup state a backup carries: everything in ui but GNOME's own install marker. */
const popupState = (ui) => {
  const entries = readLocalStorage(ui);
  delete entries[INSTALLED_KEY];
  return entries;
};

/**
 * replaceLocalStorage of lib/backup.js, except that the install marker stays as it is (without it
 * the next enable would count as a fresh install), and keys whose value stays are not rewritten.
 * @param {Record<string, string>} entries
 * @param {Storage} ui
 */
function replacePopupState(entries, ui) {
  const keep = { ...entries };
  delete keep[INSTALLED_KEY];
  for (let i = ui.length - 1; i >= 0; i--) {
    const key = ui.key(i);
    if (key !== null && key !== INSTALLED_KEY && !(key in keep)) ui.removeItem(key);
  }
  for (const [key, value] of Object.entries(keep)) ui.setItem(key, value);
}

/**
 * The backup file's text.
 * @param {{ store: { get(keys: null): Promise<Record<string, any>> }, ui: Storage, withToken: boolean, now?: number }} options
 * @returns {Promise<string>}
 */
export async function exportBackup({ store, ui, withToken, now = Date.now() }) {
  const storage = await store.get(null);
  // tokenRev is this build's bookkeeping for the keyring, not a setting.
  if (storage.settings && typeof storage.settings === "object") delete storage.settings.tokenRev;
  const backup = buildBackup(storage, popupState(ui), { withToken, now });
  return JSON.stringify(backup, null, 2);
}

/**
 * Replaces storage and ui with the file's data (like Chrome: keys the file lacks are removed, the
 * current token stays when the file has none, and goes when the file has no settings at all). A keyring failure is thrown after everything else
 * is applied. parseBackup's errors (not JSON, not a backup, unknown version) throw before any change.
 * @param {string} text
 * @param {{ store: { get(keys: null): Promise<Record<string, any>>, set(items: object): Promise<void>, remove(keys: string[]): Promise<void> }, ui: Storage }} io
 * @returns {Promise<void>}
 */
export async function importBackup(text, { store, ui }) {
  const backup = parseBackup(text);
  const { set, remove } = importPlan(await store.get(null), backup);
  /** @type {unknown} */
  let failure = null;
  try {
    // A file without settings takes the token away with them (Chrome keeps it in the settings):
    // the keyring is cleared through the wrapper before the settings go.
    if (!set.settings && remove.includes("settings")) await store.set({ settings: { token: "" } });
  } catch (error) {
    failure = error;
  }
  if (remove.length) await store.remove(remove);
  try {
    // A file without a token never touches the keyring (it may be unreadable right now, which
    // would read as "no token" and delete it): keepToken leaves it and its rev alone.
    if (Object.keys(set).length) await store.set(set, { keepToken: !backup.hasToken });
  } catch (error) {
    failure = error;
  }
  replacePopupState(backup.localStorage, ui);
  if (failure) throw failure;
}

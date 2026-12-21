// localStorage substitute for the GNOME preferences/popup views, over a synchronous cache.
//
// sync = { load(): Record<string,string>, save(key, value|null): void }

/**
 * The ui key holding the version-name that last ran in the shell; a different one means install
 * or update. GNOME's own bookkeeping: a backup neither carries nor replaces it.
 */
export const INSTALLED_KEY = "gnomeInstalledVersion";

export function createUiStorage(sync) {
  const entries = new Map(Object.entries(sync.load()));

  return {
    get length() {
      return entries.size;
    },

    key(index) {
      return [...entries.keys()][index] ?? null;
    },

    getItem(key) {
      return entries.get(String(key)) ?? null;
    },

    setItem(key, value) {
      const k = String(key);
      const v = String(value);
      if (entries.get(k) === v) return;
      entries.set(k, v);
      sync.save(k, v);
    },

    removeItem(key) {
      const k = String(key);
      if (!entries.delete(k)) return;
      sync.save(k, null);
    },

    clear() {
      const keys = [...entries.keys()];
      entries.clear();
      for (const key of keys) sync.save(key, null);
    },

    /**
     * Takes values another process stored (null = removed) without saving them back.
     * @param {Record<string, string | null>} changes
     * @returns {Record<string, string | null>} the entries that changed
     */
    applyExternal(changes) {
      /** @type {Record<string, string | null>} */
      const changed = {};
      for (const [key, value] of Object.entries(changes)) {
        if ((entries.get(key) ?? null) === value) continue;
        if (value === null) entries.delete(key);
        else entries.set(key, value);
        changed[key] = value;
      }
      return changed;
    },
  };
}

/**
 * Keeps a ui storage in step with the files other processes write (the preferences importing a
 * backup, the shell asking for a settings page). `read(keys)` gets the stored values; it must queue
 * behind this process's own pending writes (store-core's get does), so an echo of our own write
 * reads as what we hold. A key saved here while the read was under way keeps this process's value.
 * @param {{ ui: ReturnType<typeof createUiStorage>, read: (keys: string[]) => Promise<Record<string, unknown>> }} options
 */
export function createUiFollower({ ui, read }) {
  const saves = new Map(); // key → number of saves made here

  return {
    /** Call on every save this process makes. */
    noteSave(key) {
      saves.set(key, (saves.get(key) ?? 0) + 1);
    },

    /**
     * Reads `keys` and applies what another process changed.
     * @param {string[]} keys
     * @returns {Promise<Record<string, string | null>>} the entries that changed
     */
    async pickUp(keys) {
      const before = new Map(keys.map((key) => [key, saves.get(key) ?? 0]));
      const values = await read(keys);
      /** @type {Record<string, string | null>} */
      const changes = {};
      for (const key of keys) {
        if ((saves.get(key) ?? 0) !== before.get(key)) continue;
        changes[key] = typeof values[key] === "string" ? values[key] : null;
      }
      return ui.applyExternal(changes);
    },
  };
}

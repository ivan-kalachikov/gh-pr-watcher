// localStorage substitute for the GNOME preferences/popup views, over a synchronous cache.
//
// sync = { load(): Record<string,string>, save(key, value|null): void }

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
  };
}

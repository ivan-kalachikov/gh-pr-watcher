// Key-value store over a backend of per-key JSON texts, with change events. Pure: no Gio here.
//
// backend = { read(key): Promise<string|null>, write(key, text), remove(key), list(): Promise<string[]>,
//             watch(onExternal(key)): () => void }
//
// The cache holds each loaded key as its JSON text (null = known absent). A watcher event re-reads the
// key and fires only when the text differs from the cache, which also swallows echoes of our own writes.
// All work on one store runs on a single queue, so a re-read never races an in-flight write.

const parse = (text) => {
  if (text === null || text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // a corrupt file reads as absent
  }
};

const toKeys = (keys) => (typeof keys === "string" ? [keys] : keys);

export function createStore(backend) {
  /** @type {Map<string, string|null>} */
  const cache = new Map();
  const listeners = new Set();
  let queue = Promise.resolve();
  let disposed = false;

  const enqueue = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const emit = (changes) => {
    if (disposed || Object.keys(changes).length === 0) return;
    for (const listener of [...listeners]) {
      try {
        listener(changes);
      } catch (error) {
        console.error("storage listener failed", error);
      }
    }
  };

  const load = async (key) => {
    if (!cache.has(key)) cache.set(key, (await backend.read(key)) ?? null);
    return cache.get(key);
  };

  const change = (oldText, newText) => {
    const entry = {};
    const oldValue = parse(oldText);
    const newValue = parse(newText);
    if (oldValue !== undefined) entry.oldValue = oldValue;
    if (newValue !== undefined) entry.newValue = newValue;
    return entry;
  };

  const unwatch = backend.watch((key) => {
    if (disposed) return;
    enqueue(async () => {
      if (disposed) return;
      const known = cache.has(key);
      const before = cache.get(key) ?? null;
      const after = (await backend.read(key)) ?? null;
      if (known && canonical(before) === canonical(after)) return;
      cache.set(key, after);
      if (!known && after === null) return;
      emit({ [key]: change(before, after) });
    }).catch((error) => console.error("storage watch failed", error));
  });

  // Compare by value, so formatting differences between writers are not changes.
  const canonical = (text) => {
    const value = parse(text);
    return value === undefined ? null : JSON.stringify(value);
  };

  return {
    get(keys) {
      return enqueue(async () => {
        const wanted = keys == null ? await backend.list() : toKeys(keys);
        const out = {};
        for (const key of wanted) {
          const value = parse(await load(key));
          if (value !== undefined) out[key] = value; // parse makes a fresh copy every time
        }
        return out;
      });
    },

    set(items) {
      return enqueue(async () => {
        const changes = {};
        try {
          for (const [key, value] of Object.entries(items ?? {})) {
            const text = JSON.stringify(value);
            if (text === undefined) continue;
            const before = await load(key);
            // Always write: the cache may be stale (an external change not yet seen), so it only decides emitting.
            await backend.write(key, text);
            cache.set(key, text);
            if (canonical(before) !== canonical(text)) changes[key] = change(before, text);
          }
        } finally {
          emit(changes); // keys already written still report, even if a later write throws
        }
      });
    },

    remove(keys) {
      return enqueue(async () => {
        const changes = {};
        try {
          for (const key of toKeys(keys)) {
            const before = await load(key);
            await backend.remove(key); // idempotent; the cache may be stale
            cache.set(key, null);
            if (before !== null) changes[key] = change(before, null);
          }
        } finally {
          emit(changes);
        }
      });
    },

    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      disposed = true;
      listeners.clear();
      unwatch();
    },
  };
}

// Key-value store over a backend of per-key JSON texts, with change events. Pure: no Gio here.
//
// backend = { read(key): Promise<string|null>, write(key, text), remove(key), list(): Promise<string[]>,
//             watch(onExternal(keys: string | string[])): () => void }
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

  // The backend reports keys changed together in one call (gio-files batches a directory's events),
  // and they go out as one change event, like chrome.storage does for one set() of several keys:
  // lib/backup.js's tokenChangeResets relies on an import's settings and state arriving together.
  const unwatch = backend.watch((keys) => {
    if (disposed) return;
    enqueue(async () => {
      const changes = {};
      try {
        for (const key of new Set(toKeys(keys))) {
          if (disposed) return;
          const known = cache.has(key);
          const before = cache.get(key) ?? null;
          const after = (await backend.read(key)) ?? null;
          if (known && canonical(before) === canonical(after)) continue;
          cache.set(key, after);
          if (!known && after === null) continue;
          changes[key] = change(before, after);
        }
      } finally {
        emit(changes); // keys already re-read still report, even if a later read throws
      }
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

// Gio backend for store-core: one JSON file per key in a directory, async I/O only, atomic writes.
import Gio from "gi://Gio";
import GLib from "gi://GLib";

Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async", "replace_contents_finish");
Gio._promisify(Gio.File.prototype, "delete_async", "delete_finish");
Gio._promisify(Gio.File.prototype, "make_directory_async", "make_directory_finish");
Gio._promisify(Gio.File.prototype, "enumerate_children_async", "enumerate_children_finish");
Gio._promisify(Gio.FileEnumerator.prototype, "next_files_async", "next_files_finish");
Gio._promisify(Gio.FileEnumerator.prototype, "close_async", "close_finish");

const EXT = ".json";
const DEBOUNCE_MS = 50;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const fileName = (key) => `${encodeURIComponent(key)}${EXT}`;

/** Key for a directory entry, or null for anything that is not one of our files (e.g. Gio's temp files). */
function keyOf(name) {
  if (!name || !name.endsWith(EXT) || name.startsWith(".")) return null;
  try {
    return decodeURIComponent(name.slice(0, -EXT.length));
  } catch {
    return null;
  }
}

const isNotFound = (error) => error?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND);

const isExists = (error) => error?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS);

/** make_directory_with_parents without blocking: Gio has no async variant of it. */
async function makeDirectories(file) {
  try {
    await file.make_directory_async(GLib.PRIORITY_DEFAULT, null);
  } catch (error) {
    if (isExists(error)) return;
    const parent = file.get_parent();
    if (!isNotFound(error) || !parent) throw error;
    await makeDirectories(parent);
    try {
      await file.make_directory_async(GLib.PRIORITY_DEFAULT, null);
    } catch (again) {
      if (!isExists(again)) throw again;
    }
  }
}

export function createGioBackend(dir) {
  const root = Gio.File.new_for_path(dir);
  // Created asynchronously (the shell must not block on I/O in enable()); writes wait for it, and
  // a write that finds the directory gone creates it again.
  const ensureRoot = () => makeDirectories(root);
  // A failure here is logged; the first write then tries again and reports it.
  const ready = ensureRoot().catch((error) => console.error(`gh-pr-watcher: cannot create ${dir}`, error));
  const fileFor = (key) => root.get_child(fileName(key));

  return {
    async read(key) {
      try {
        const [bytes] = await fileFor(key).load_contents_async(null);
        return decoder.decode(bytes);
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async write(key, text) {
      // replace_contents writes a temp file and renames it over the target.
      const replace = () =>
        fileFor(key).replace_contents_async(encoder.encode(text), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
      await ready;
      try {
        await replace();
      } catch (error) {
        if (!isNotFound(error)) throw error;
        await ensureRoot();
        await replace();
      }
    },

    async remove(key) {
      try {
        await fileFor(key).delete_async(GLib.PRIORITY_DEFAULT, null);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    },

    async list() {
      let enumerator;
      try {
        enumerator = await root.enumerate_children_async(
          "standard::name",
          Gio.FileQueryInfoFlags.NONE,
          GLib.PRIORITY_DEFAULT,
          null,
        );
      } catch (error) {
        if (isNotFound(error)) return [];
        throw error;
      }
      const keys = [];
      try {
        for (;;) {
          const infos = await enumerator.next_files_async(64, GLib.PRIORITY_DEFAULT, null);
          if (infos.length === 0) break;
          for (const info of infos) {
            const key = keyOf(info.get_name());
            if (key !== null) keys.push(key);
          }
        }
      } finally {
        await enumerator.close_async(GLib.PRIORITY_DEFAULT, null).catch(() => {});
      }
      return keys;
    },

    watch(onExternal) {
      // The monitor starts once the directory exists: on a directory still missing, Gio's inotify
      // backend only looks for it every few seconds and misses the changes made meanwhile.
      let monitor = null;
      let handlerId = 0;
      let stopped = false;
      // One timer for the whole directory: keys written together (one set() of several keys, an
      // import) reach onExternal in one call, so store-core reports them as one change event.
      const pending = new Set();
      let timer = 0;

      const schedule = (key) => {
        pending.add(key);
        if (timer) GLib.source_remove(timer);
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
          timer = 0;
          const keys = [...pending];
          pending.clear();
          onExternal(keys);
          return GLib.SOURCE_REMOVE;
        });
      };

      const Event = Gio.FileMonitorEvent;
      const handled = new Set([
        Event.CHANGES_DONE_HINT,
        Event.CREATED,
        Event.DELETED,
        Event.MOVED_IN,
        Event.MOVED_OUT,
        Event.RENAMED,
      ]);

      const onChanged = (_monitor, file, other, eventType) => {
        if (!handled.has(eventType)) return;
        // On RENAMED, `file` is the old name (often Gio's temp file) and `other` the new one.
        for (const f of [file, other]) {
          const key = f ? keyOf(f.get_basename()) : null;
          if (key !== null) schedule(key);
        }
      };

      void ready.then(() => {
        if (stopped) return;
        monitor = root.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        handlerId = monitor.connect("changed", onChanged);
      });

      return () => {
        stopped = true;
        if (monitor) {
          monitor.disconnect(handlerId);
          monitor.cancel();
          monitor = null;
        }
        if (timer) GLib.source_remove(timer);
        timer = 0;
        pending.clear();
      };
    },
  };
}

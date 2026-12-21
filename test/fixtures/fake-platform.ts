import type { Platform, StorageChanges, Unsubscribe } from "../../platform";

type Listener<A extends unknown[]> = (...args: A) => unknown;

function emitter<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>();
  return {
    on(listener: Listener<A>): Unsubscribe {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit: (...args: A) => Promise.all([...listeners].map((fn) => fn(...args))),
    list: () => [...listeners],
  };
}

function memoryStore() {
  const data: Record<string, any> = {};
  const changed = emitter<[StorageChanges]>();
  return {
    get: async (keys?: string | string[] | null) => {
      const names = keys == null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys];
      const out: Record<string, any> = {};
      for (const k of names) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    set: async (items: Record<string, unknown>) => {
      const changes: StorageChanges = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      await changed.emit(changes);
    },
    remove: async (keys: string | string[]) => {
      const changes: StorageChanges = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        if (k in data) changes[k] = { oldValue: data[k] };
        delete data[k];
      }
      if (Object.keys(changes).length) await changed.emit(changes);
    },
    onChanged: changed.on,
  };
}

/** An in-memory Platform for tests: storage fires onChanged like Chrome, the rest records what was asked of it. */
export function createFakePlatform() {
  const installed = emitter<[]>();
  const startup = emitter<[]>();
  const timer = emitter<[string]>();
  const clicked = emitter<[string]>();
  const closed = emitter<[string]>();
  const messages = emitter<[unknown]>();

  const opened = { urls: [] as string[], appLinks: [] as string[], settings: [] as (string | undefined)[] };
  const badge = { text: "", color: "", title: "" };
  const shown: { id: string; title: string; message: string }[] = [];

  const platform: Platform = {
    storage: { local: memoryStore(), session: memoryStore() },
    timer: { ensure: async () => {}, clear: async () => {}, onFire: timer.on },
    notifications: {
      show: async (id, { title, message }) => void shown.push({ id, title, message }),
      clear: async () => {},
      onClicked: clicked.on,
      onClosed: closed.on,
    },
    open: {
      url: async (url) => void opened.urls.push(url),
      appLink: async (url) => void opened.appLinks.push(url),
      settings: async (section) => void opened.settings.push(section),
    },
    indicator: {
      setBadge: async ({ text, color }) => {
        badge.text = text;
        badge.color = color;
      },
      setTitle: async (title) => void (badge.title = title),
    },
    lifecycle: { onInstalled: installed.on, onStartup: startup.on },
    messaging: {
      send: async <R>(message: unknown) => {
        for (const fn of messages.list()) {
          const reply = fn(message);
          if (reply !== undefined) return (await reply) as R;
        }
        throw new Error("no listener answered");
      },
      onMessage: messages.on as Platform["messaging"]["onMessage"],
    },
    clipboard: { writeText: async () => {} },
  };

  return Object.assign(platform, {
    fire: {
      installed: async () => void (await installed.emit()),
      startup: async () => void (await startup.emit()),
      timer: (name: string) => void timer.emit(name),
      notificationClick: async (id: string) => void (await clicked.emit(id)),
    },
    opened,
    badge,
    /** Notifications shown so far (named `shown`: `notifications` is the Platform member). */
    shown,
  });
}

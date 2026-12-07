import { vi } from "vitest";
import type { KeyValueStore, Platform, StorageChanges } from "../../platform";
import { PLATFORM } from "../../composables/usePlatform";
import { markAllRead, markRead } from "../../lib/diff.js";
import { addIgnored, removeIgnored, addHiddenAuthor, removeHiddenAuthor } from "../../lib/review-state.js";

type Data = Record<string, any>;

export function memoryStore(initial: Data = {}) {
  const data: Data = structuredClone(initial);
  const listeners = new Set<(changes: StorageChanges) => void>();
  const store: KeyValueStore = {
    async get(keys) {
      const wanted = keys == null ? Object.keys(data) : [keys].flat();
      return Object.fromEntries(wanted.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(items) {
      const changes: StorageChanges = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data[key], newValue: structuredClone(value) };
        data[key] = structuredClone(value);
      }
      listeners.forEach((listener) => listener(changes));
    },
    async remove(keys) {
      const changes: StorageChanges = {};
      for (const key of [keys].flat()) {
        changes[key] = { oldValue: data[key] };
        delete data[key];
      }
      listeners.forEach((listener) => listener(changes));
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { data, store };
}

/**
 * The platform with in-memory storage and a background that answers popup messages the way the
 * service worker does. `hold()` keeps answers back until `release()`, to see the popup before the
 * background confirms.
 */
export function platformStub(initial: Data = {}) {
  const local = memoryStore(initial);
  const sent: Data[] = [];
  let gate: Promise<void> | null = null;
  let open: (() => void) | null = null;

  const now = () => new Date().toISOString();
  const reviewLists = () => local.data.reviewState ?? { queue: {}, waiting: {} };
  const background: Record<string, (msg: Data) => Promise<void> | void> = {
    ignore: (msg) => local.store.set({ reviewIgnored: addIgnored(local.data.reviewIgnored ?? {}, reviewLists(), msg.key, now()) }),
    unignore: (msg) => local.store.set({ reviewIgnored: removeIgnored(local.data.reviewIgnored ?? {}, msg.key) }),
    hideAuthor: (msg) =>
      local.store.set({ reviewHiddenAuthors: addHiddenAuthor(local.data.reviewHiddenAuthors ?? {}, msg.author, now()) }),
    unhideAuthor: (msg) => local.store.set({ reviewHiddenAuthors: removeHiddenAuthor(local.data.reviewHiddenAuthors ?? {}, msg.author) }),
    unignoreAll: () => local.store.set({ reviewIgnored: {}, reviewHiddenAuthors: {} }),
    markAllRead: () => local.store.set({ state: { ...local.data.state, prs: markAllRead(local.data.state?.prs ?? {}) } }),
    markRead: (msg) => local.store.set({ state: { ...local.data.state, prs: markRead(local.data.state?.prs ?? {}, msg.key as string) } }),
  };

  const platform: Platform = {
    storage: { local: local.store, session: memoryStore().store },
    timer: { ensure: vi.fn(async () => {}), clear: vi.fn(async () => {}), onFire: vi.fn(() => () => {}) },
    notifications: {
      show: vi.fn(async () => {}),
      clear: vi.fn(async () => {}),
      onClicked: vi.fn(() => () => {}),
      onClosed: vi.fn(() => () => {}),
    },
    open: { url: vi.fn(async () => {}), appLink: vi.fn(async () => {}), settings: vi.fn(async () => {}) },
    indicator: { setBadge: vi.fn(async () => {}), setTitle: vi.fn(async () => {}) },
    lifecycle: { onInstalled: vi.fn(() => () => {}), onStartup: vi.fn(() => () => {}) },
    messaging: {
      send: vi.fn(async (msg: Data) => {
        sent.push(msg);
        if (gate) await gate;
        await background[msg.type]?.(msg);
        return { ok: true } as any;
      }),
      onMessage: vi.fn(() => () => {}),
    },
    clipboard: { writeText: vi.fn(async () => {}) },
  };

  return {
    platform,
    data: local.data,
    store: local.store,
    sent,
    /** Message types sent so far. */
    types: () => sent.map((m) => m.type),
    hold() {
      gate = new Promise((resolve) => (open = resolve));
    },
    release() {
      open?.();
      gate = null;
    },
    provide: { [PLATFORM as symbol]: platform },
  };
}

export type PlatformStub = ReturnType<typeof platformStub>;

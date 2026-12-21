import { expect, test, vi } from "vitest";
import { createStore } from "../gnome/src/store-core.js";

/** In-memory backend; `external(key, text)` simulates another process writing a file. */
function fakeBackend(initial = {}) {
  const files = new Map(Object.entries(initial));
  let watcher = null;
  const backend = {
    files,
    writes: 0,
    read: async (key) => files.get(key) ?? null,
    write: async (key, text) => {
      backend.writes++;
      files.set(key, text);
      watcher?.(key); // the file monitor sees our own write too
    },
    remove: async (key) => {
      files.delete(key);
      watcher?.(key);
    },
    list: async () => [...files.keys()],
    watch: (cb) => {
      watcher = cb;
      return () => {
        watcher = null;
      };
    },
    watcherFor: (keys) => watcher?.(keys),
    external: (key, text) => {
      if (text === null) files.delete(key);
      else files.set(key, text);
      watcher?.(key);
    },
  };
  return backend;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test("set fires onChanged with old and new values", async () => {
  const store = createStore(fakeBackend({ a: JSON.stringify({ n: 1 }) }));
  const listener = vi.fn();
  store.onChanged(listener);
  await store.set({ a: { n: 2 }, b: [1] });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({ a: { oldValue: { n: 1 }, newValue: { n: 2 } }, b: { newValue: [1] } });
  expect(await store.get(["a", "b"])).toEqual({ a: { n: 2 }, b: [1] });
});

test("remove fires onChanged with newValue undefined and drops the key", async () => {
  const store = createStore(fakeBackend({ a: "1", b: "2" }));
  const listener = vi.fn();
  store.onChanged(listener);
  await store.remove(["a", "missing"]);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.calls[0][0]).toEqual({ a: { oldValue: 1 } });
  expect("newValue" in listener.mock.calls[0][0].a && listener.mock.calls[0][0].a.newValue !== undefined).toBe(false);
  expect(await store.get(null)).toEqual({ b: 2 });
});

test("external write fires onChanged once; identical rewrite fires nothing", async () => {
  const backend = fakeBackend({ s: JSON.stringify({ v: 1 }) });
  const store = createStore(backend);
  await store.get("s");
  const listener = vi.fn();
  store.onChanged(listener);
  backend.external("s", JSON.stringify({ v: 2 }));
  backend.external("s", JSON.stringify({ v: 2 }));
  await settle();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({ s: { oldValue: { v: 1 }, newValue: { v: 2 } } });
  backend.external("s", JSON.stringify({ v: 2 }));
  await settle();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(await store.get("s")).toEqual({ s: { v: 2 } });
});

test("external changes to several keys reported together arrive as one event", async () => {
  const backend = fakeBackend({ a: "1", b: "2" });
  const store = createStore(backend);
  await store.get(["a", "b"]);
  const listener = vi.fn();
  store.onChanged(listener);
  backend.files.set("a", "10");
  backend.files.delete("b");
  backend.files.set("c", "3"); // never read here before: still news
  backend.watcherFor(["a", "b", "c", "absent"]);
  await settle();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({ a: { oldValue: 1, newValue: 10 }, b: { oldValue: 2 }, c: { newValue: 3 } });
});

test("external delete fires onChanged without newValue", async () => {
  const backend = fakeBackend({ s: "5" });
  const store = createStore(backend);
  await store.get("s");
  const listener = vi.fn();
  store.onChanged(listener);
  backend.external("s", null);
  await settle();
  expect(listener).toHaveBeenCalledWith({ s: { oldValue: 5 } });
  expect(await store.get("s")).toEqual({});
});

test("own writes are not echoed by the watcher", async () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  const listener = vi.fn();
  store.onChanged(listener);
  await store.set({ k: { x: 1 } });
  await store.remove("k");
  await settle();
  expect(listener).toHaveBeenCalledTimes(2);
});

test("get(null) returns every key; get(string) and missing keys", async () => {
  const store = createStore(fakeBackend({ a: "1", b: '{"x":2}' }));
  expect(await store.get(null)).toEqual({ a: 1, b: { x: 2 } });
  expect(await store.get()).toEqual({ a: 1, b: { x: 2 } });
  expect(await store.get("a")).toEqual({ a: 1 });
  expect(await store.get(["a", "nope"])).toEqual({ a: 1 });
});

test("get returns copies the caller can mutate", async () => {
  const store = createStore(fakeBackend());
  const value = { list: [1] };
  await store.set({ k: value });
  value.list.push(2);
  const first = (await store.get("k")).k;
  first.list.push(3);
  expect((await store.get("k")).k).toEqual({ list: [1] });
});

test("corrupt files read as absent", async () => {
  const store = createStore(fakeBackend({ bad: "{oops", ok: "1" }));
  expect(await store.get(null)).toEqual({ ok: 1 });
});

test("unsubscribe and dispose stop events and the watcher", async () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  const listener = vi.fn();
  const off = store.onChanged(listener);
  off();
  await store.set({ a: 1 });
  expect(listener).not.toHaveBeenCalled();
  const other = vi.fn();
  store.onChanged(other);
  store.dispose();
  backend.external("a", "2");
  await settle();
  expect(other).not.toHaveBeenCalled();
});

test("a throwing listener does not block the others", async () => {
  const store = createStore(fakeBackend());
  const good = vi.fn();
  store.onChanged(() => {
    throw new Error("boom");
  });
  store.onChanged(good);
  await store.set({ a: 1 });
  expect(good).toHaveBeenCalled();
});

test("set writes even when the cache is stale and equals the new value", async () => {
  const backend = fakeBackend({ k: "1" });
  const store = createStore(backend);
  await store.get("k"); // cache holds 1
  backend.files.set("k", "2"); // external write the store has not seen yet
  await store.set({ k: 1 });
  expect(backend.files.get("k")).toBe("1");
  expect(await store.get("k")).toEqual({ k: 1 });
});

test("remove deletes even when the cache says the key is absent", async () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  await store.get("k"); // cached as absent
  backend.files.set("k", "2");
  await store.remove("k");
  expect(backend.files.has("k")).toBe(false);
});

test("a failing later write still emits earlier keys' changes and rejects", async () => {
  const backend = fakeBackend();
  const realWrite = backend.write;
  backend.write = async (key, text) => {
    if (key === "b") throw new Error("disk full");
    return realWrite(key, text);
  };
  const store = createStore(backend);
  const listener = vi.fn();
  store.onChanged(listener);
  await expect(store.set({ a: 1, b: 2 })).rejects.toThrow("disk full");
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({ a: { newValue: 1 } });
});

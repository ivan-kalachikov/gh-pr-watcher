import { expect, test, vi } from "vitest";
import { createUiFollower, createUiStorage } from "../gnome/src/ui-storage.js";
import { readLocalStorage, replaceLocalStorage } from "../lib/backup.js";

function fakeSync(initial = {}) {
  const saved = { ...initial };
  return {
    saved,
    load: () => ({ ...saved }),
    save: vi.fn((key, value) => {
      if (value === null) delete saved[key];
      else saved[key] = value;
    }),
  };
}

test("ui storage behaves like localStorage for backup", () => {
  const ui = createUiStorage(fakeSync({ old: "x" }));
  replaceLocalStorage({ a: "1" }, ui);
  expect(readLocalStorage(ui)).toEqual({ a: "1" });
});

test("localStorage surface: get/set/remove/key/length/clear", () => {
  const sync = fakeSync({ a: "1" });
  const ui = createUiStorage(sync);
  expect(ui.length).toBe(1);
  expect(ui.getItem("a")).toBe("1");
  expect(ui.getItem("nope")).toBeNull();
  ui.setItem("b", 2);
  expect(ui.getItem("b")).toBe("2");
  expect(ui.key(0)).toBe("a");
  expect(ui.key(1)).toBe("b");
  expect(ui.key(2)).toBeNull();
  expect(sync.save).toHaveBeenCalledWith("b", "2");
  ui.removeItem("a");
  expect(sync.save).toHaveBeenCalledWith("a", null);
  expect(ui.length).toBe(1);
  ui.clear();
  expect(ui.length).toBe(0);
  expect(sync.saved).toEqual({});
});

test("removing a missing key does not hit the disk", () => {
  const sync = fakeSync();
  createUiStorage(sync).removeItem("x");
  expect(sync.save).not.toHaveBeenCalled();
});

test("applyExternal takes another process's values without saving them back", () => {
  const sync = fakeSync({ a: "1", b: "2" });
  const ui = createUiStorage(sync);
  expect(ui.applyExternal({ a: "10", b: null, c: "3", same: null })).toEqual({ a: "10", b: null, c: "3" });
  expect(readLocalStorage(ui)).toEqual({ a: "10", c: "3" });
  expect(ui.applyExternal({ a: "10" })).toEqual({});
  expect(sync.save).not.toHaveBeenCalled();
});

test("the follower applies external changes, but never over a save made here meanwhile", async () => {
  const sync = fakeSync({ tab: "mine", sort: "need" });
  const ui = createUiStorage(sync);
  const disk = { tab: "review", sort: "oldest" };
  let release;
  const gate = new Promise((r) => (release = r));
  const follower = createUiFollower({
    ui,
    read: async (keys) => {
      await gate;
      return Object.fromEntries(keys.filter((k) => k in disk).map((k) => [k, disk[k]]));
    },
  });
  const pending = follower.pickUp(["tab", "sort", "gone"]);
  // Saved here while the read is under way: this process's value stays.
  ui.setItem("sort", "newest");
  follower.noteSave("sort");
  release();
  expect(await pending).toEqual({ tab: "review" });
  expect(ui.getItem("tab")).toBe("review");
  expect(ui.getItem("sort")).toBe("newest");
});

test("the follower reports nothing for echoes of this process's own writes", async () => {
  const ui = createUiStorage(fakeSync({ tab: "mine" }));
  const follower = createUiFollower({ ui, read: async () => ({ tab: "mine" }) });
  expect(await follower.pickUp(["tab"])).toEqual({});
});

test("the follower drops non-string values and reads removed keys as null", async () => {
  const ui = createUiStorage(fakeSync({ tab: "mine", x: "1" }));
  const follower = createUiFollower({ ui, read: async () => ({ tab: 5 }) });
  expect(await follower.pickUp(["tab", "x"])).toEqual({ tab: null, x: null });
  expect(ui.length).toBe(0);
});

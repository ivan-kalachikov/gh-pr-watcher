import { expect, test, vi } from "vitest";
import { createUiStorage } from "../gnome/src/ui-storage.js";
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

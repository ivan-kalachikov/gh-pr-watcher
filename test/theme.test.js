import { test } from "vitest";
import assert from "node:assert/strict";
import { applyTheme, followTheme, THEME_KEY } from "../lib/theme.js";
import { withDefaults, THEME_SETTINGS } from "../lib/settings.js";

function fakeRoot() {
  return { dataset: /** @type {Record<string, string>} */ ({}) };
}

function memoryLocalStorage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), map };
}

function fakeStore(settings) {
  const listeners = [];
  return {
    get: async () => ({ settings }),
    onChanged: (fn) => listeners.push(fn),
    change: (newValue) => listeners.forEach((fn) => fn({ settings: { newValue } })),
  };
}

test("the theme setting is auto, light or dark; anything else is auto", () => {
  assert.deepEqual(THEME_SETTINGS, ["auto", "light", "dark"]);
  assert.equal(withDefaults().theme, "auto");
  assert.equal(withDefaults({ theme: "dark" }).theme, "dark");
  assert.equal(withDefaults({ theme: "purple" }).theme, "auto");
});

test("light and dark pin the page's colour scheme; auto leaves it to the system", () => {
  const root = fakeRoot();
  applyTheme("dark", root);
  assert.equal(root.dataset.theme, "dark");
  applyTheme("light", root);
  assert.equal(root.dataset.theme, "light");
  applyTheme("auto", root);
  assert.equal("theme" in root.dataset, false);
  applyTheme("purple", root);
  assert.equal("theme" in root.dataset, false);
});

test("a page follows the stored theme, remembers it for the next first paint and switches on change", async () => {
  const root = fakeRoot();
  const ls = memoryLocalStorage();
  ls.setItem(THEME_KEY, "light");
  const store = fakeStore({ theme: "dark" });
  const pending = followTheme(store, root, ls);
  assert.equal(root.dataset.theme, "light", "the remembered theme applies before storage answers");
  await pending;
  assert.equal(root.dataset.theme, "dark");
  assert.equal(ls.getItem(THEME_KEY), "dark");
  store.change({ theme: "auto" });
  assert.equal("theme" in root.dataset, false);
  assert.equal(ls.getItem(THEME_KEY), "auto");
});

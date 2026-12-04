import { THEME_SETTINGS } from "./settings.js";

/** The popup's and the settings page's copy of the theme, read before storage answers so the first paint has it. */
export const THEME_KEY = "theme";

/**
 * Pins the page to light or dark; "auto" (or anything unknown) leaves it to the system.
 * @param {unknown} theme
 * @param {{ dataset: DOMStringMap }} [root]
 */
export function applyTheme(theme, root = document.documentElement) {
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  else delete root.dataset.theme;
}

function remember(storage, theme) {
  try {
    storage.setItem(THEME_KEY, THEME_SETTINGS.includes(theme) ? theme : "auto");
  } catch {
    // Without localStorage the first paint simply follows the system.
  }
}

function remembered(storage) {
  try {
    return storage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

/**
 * Applies the remembered theme at once, then the stored setting, and again on every settings change.
 * @param {{ get(key: string): Promise<Record<string, any>>, onChanged(fn: (changes: Record<string, { newValue?: any }>) => void): unknown }} store
 * @param {{ dataset: DOMStringMap }} [root]
 * @param {Pick<Storage, "getItem" | "setItem">} [storage]
 */
export async function followTheme(store, root = document.documentElement, storage = globalThis.localStorage) {
  applyTheme(remembered(storage), root);
  const apply = (settings) => {
    applyTheme(settings?.theme, root);
    remember(storage, settings?.theme);
  };
  store.onChanged((changes) => {
    if (changes.settings) apply(changes.settings.newValue);
  });
  apply((await store.get("settings")).settings);
}

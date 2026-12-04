import { createI18n } from "vue-i18n";
import { SUPPORTED, messages, pluralRules } from "../locales/index.js";

export const i18n = createI18n({
  legacy: false,
  locale: "ru",
  fallbackLocale: "ru",
  messages,
  pluralRules,
});

/** @param {string} key @param {Record<string, unknown>} [params] @returns {string} */
export const t = (key, params = {}) => i18n.global.t(key, params);

/**
 * The form of `key` for the count n; {n} in the message is the count.
 * @param {string} key @param {number} n @param {Record<string, unknown>} [params] @returns {string}
 */
export const plural = (key, n, params = {}) => i18n.global.t(key, params, n);

/** Switches to a supported language; any other value is ignored. @param {string} lang */
export function setLanguage(lang) {
  if (SUPPORTED.includes(lang)) i18n.global.locale.value = lang;
}

/** @returns {string} */
export const getLanguage = () => i18n.global.locale.value;

/**
 * The language to show: the chosen one, or for "auto" (and anything unknown) the browser's when it
 * is supported, matched by the exact code first and then by its prefix, otherwise English.
 * @param {unknown} setting
 * @param {string | undefined} browserLanguage
 * @returns {string}
 */
export function resolveLanguage(setting, browserLanguage) {
  if (typeof setting === "string" && SUPPORTED.includes(setting)) return setting;
  const browser = String(browserLanguage ?? "").toLowerCase();
  const prefix = (code) => code.toLowerCase().split("-")[0];
  return (
    SUPPORTED.find((l) => l.toLowerCase() === browser) ?? SUPPORTED.find((l) => prefix(l) === prefix(browser)) ?? "en"
  );
}

/**
 * Switches to the language the stored settings choose, then again whenever they change.
 * Resolves once the first one is set, so a page can mount in the right language.
 * @param {{ get(keys: string): Promise<Record<string, any>>, onChanged(listener: (changes: Record<string, { newValue?: any }>) => void): unknown }} store
 * @param {string | undefined} [browserLanguage]
 */
export async function followLanguage(store, browserLanguage = globalThis.navigator?.language) {
  const apply = (settings) => setLanguage(resolveLanguage(settings?.language, browserLanguage));
  store.onChanged((changes) => {
    if (changes.settings) apply(changes.settings.newValue);
  });
  apply((await store.get("settings")).settings);
}

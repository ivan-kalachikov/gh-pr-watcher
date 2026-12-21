import { expect, test, vi } from "vitest";
import { createI18n as realCreateI18n } from "vue-i18n";
import { createI18n as shimCreateI18n } from "../gnome/src/shims/vue-i18n.js";
import { SUPPORTED, messages, pluralRules } from "../locales/index.js";

/** Leaf keys with their messages: [["time.never", "…"], ...]. */
function leaves(dict, prefix = "") {
  return Object.entries(dict).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]],
  );
}

const placeholders = (message) => [...new Set([...message.matchAll(/\{\s*([A-Za-z_]\w*)\s*\}/g)].map((m) => m[1]))];
const options = (locale) => ({ legacy: false, locale, fallbackLocale: "ru", messages, pluralRules });

test("the shim renders every message like vue-i18n, in every language", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  let compared = 0;
  for (const lang of SUPPORTED) {
    const real = realCreateI18n(options(lang)).global;
    const shim = shimCreateI18n(options(lang)).global;
    for (const [key, message] of leaves(messages[lang])) {
      const params = Object.fromEntries(placeholders(message).map((p) => [p, "X"]));
      expect(shim.t(key, params), `${lang} ${key}`).toBe(real.t(key, params));
      compared++;
      if (!message.includes("|")) continue;
      for (const n of [0, 1, 2, 5, 21]) {
        expect(shim.t(key, params, n), `${lang} ${key} n=${n}`).toBe(real.t(key, params, n));
        compared++;
      }
    }
  }
  expect(compared).toBeGreaterThan(SUPPORTED.length * 100);
});

test("locale is switchable, a missing key falls back to the fallback locale, then to the key", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const extra = { ru: { only: "только {n}" }, en: {} };
  for (const make of [realCreateI18n, shimCreateI18n]) {
    const { global } = make({ legacy: false, locale: "ru", fallbackLocale: "ru", messages: extra });
    global.locale.value = "en";
    expect(global.locale.value).toBe("en");
    expect(global.t("only", { n: 1 })).toBe("только 1");
    expect(global.t("nope")).toBe("nope");
  }
});

test("literal interpolation renders the quoted text", () => {
  const m = { ru: { lit: "{'@'}o/{'{'}u{'}'} {'|'} {x}" } };
  const make = (f) => f({ legacy: false, locale: "ru", messages: m }).global.t("lit", { x: "y" });
  expect(make(shimCreateI18n)).toBe(make(realCreateI18n));
});

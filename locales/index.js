/** Languages the extension ships dictionaries for, each with its folder here, by their own names. */
export const LANGUAGE_NAMES = {
  ru: "Русский",
  en: "English",
  uk: "Українська",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  pt: "Português (Portugal)",
  pl: "Polski",
  "zh-CN": "中文(简体)",
  ja: "日本語",
};

/** Language codes the extension ships dictionaries for. */
export const SUPPORTED = Object.keys(LANGUAGE_NAMES);

const files = import.meta.glob("./*/*.json", { eager: true, import: "default" });

/** Each language folder's area files merged into one dictionary: { ru: {...}, en: {...}, ... }. */
export const messages = Object.fromEntries(SUPPORTED.map((lang) => [lang, {}]));
for (const [path, dict] of Object.entries(files)) {
  const lang = path.split("/")[1];
  if (messages[lang]) Object.assign(messages[lang], dict);
}

const CATEGORY_ORDER = ["zero", "one", "two", "few", "many", "other"];

/**
 * The plural rule of a language: messages list its forms in the order of its own
 * Intl.PluralRules categories (ru: one | few | many, en: one | other); a category past the
 * last form given uses the last one.
 * @param {string} lang
 */
export function pluralRule(lang) {
  const rules = new Intl.PluralRules(lang);
  const order = CATEGORY_ORDER.filter((c) => rules.resolvedOptions().pluralCategories.includes(c));
  return (choice, choicesLength) => Math.min(order.indexOf(rules.select(Math.abs(choice))), choicesLength - 1);
}

/** The Intl locale whose plural rules a language follows, where its code alone picks another variant. */
const PLURAL_LOCALES = { pt: "pt-PT" };

export const pluralRules = Object.fromEntries(SUPPORTED.map((lang) => [lang, pluralRule(PLURAL_LOCALES[lang] ?? lang)]));

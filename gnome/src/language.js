// The system language as lib/i18n's resolveLanguage expects a browser language. Pure: no gi://.

/**
 * "ru_RU.UTF-8" → "ru-RU", "zh_CN.utf8@pinyin" → "zh-CN"; "C", "POSIX" and nothing → "en".
 * @param {string | null | undefined} name one of GLib.get_language_names()
 */
export function localeTag(name) {
  const base = String(name ?? "").split(/[.@]/)[0];
  if (!base || base === "C" || base === "POSIX") return "en";
  return base.replace(/_/g, "-");
}

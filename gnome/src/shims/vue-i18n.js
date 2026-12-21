// The subset of vue-i18n that lib/i18n.js uses, without Vue, for the GNOME build.
// Message syntax: {name}, literal {'text'}, and `|`-separated plural forms.

/** Splits a message into plural forms; each form is a list of text and { param } parts. */
function parse(message) {
  const forms = [[]];
  let text = "";
  const flush = () => {
    if (text) forms[forms.length - 1].push(text);
    text = "";
  };
  for (let i = 0; i < message.length; i++) {
    const c = message[i];
    const end = c === "{" ? closingBrace(message, i) : -1;
    if (end > -1) {
      const body = message.slice(i + 1, end).trim();
      const literal = /^'(.*)'$/s.exec(body);
      if (literal) text += literal[1];
      else {
        flush();
        forms[forms.length - 1].push({ param: body });
      }
      i = end;
    } else if (c === "|") {
      flush();
      forms.push([]);
    } else text += c;
  }
  flush();
  return forms.map((parts) => trim(parts));
}

/** The index of the `}` closing the `{` at `start`; a quoted literal may itself hold braces. */
function closingBrace(message, start) {
  const quote = message.indexOf("'", start);
  const quoted = quote > -1 && message.slice(start + 1, quote).trim() === "";
  return message.indexOf("}", quoted ? message.indexOf("'", quote + 1) : start);
}

/** Trims the whitespace around a form (the text next to a `|`). */
function trim(parts) {
  const out = [...parts];
  if (typeof out[0] === "string") out[0] = out[0].trimStart();
  const last = out.length - 1;
  if (typeof out[last] === "string") out[last] = out[last].trimEnd();
  return out.filter((p) => p !== "");
}

const defaultRule = (n, length) => (length === 2 ? (n === 1 ? 0 : 1) : n === 0 ? 0 : n === 1 ? 1 : 2);

export function createI18n({ locale, fallbackLocale, messages = {}, pluralRules = {} }) {
  const lookup = (lang, key) => key.split(".").reduce((node, k) => (node && typeof node === "object" ? node[k] : undefined), messages[lang]);

  const global = {
    locale: { value: locale },
    t(key, params = {}, n) {
      const message = [global.locale.value, fallbackLocale].map((lang) => [lang, lookup(lang, key)]).find(([, m]) => typeof m === "string");
      if (!message) return key;
      const [lang, source] = message;
      const forms = parse(source);
      const count = n ?? 1;
      const rule = pluralRules[lang] ?? defaultRule;
      const form = forms[forms.length === 1 ? 0 : Math.min(rule(count, forms.length), forms.length - 1)];
      const named = { count, n: count, ...params };
      return form.map((part) => (typeof part === "string" ? part : String(named[part.param] ?? ""))).join("");
    },
  };
  return { global };
}

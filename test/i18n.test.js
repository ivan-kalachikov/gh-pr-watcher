import { afterEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { i18n, t, plural, setLanguage, getLanguage, resolveLanguage, followLanguage } from "../lib/i18n.js";
import { describeChange, describeReviewRequest, timeAgo } from "../lib/format.js";
import { formatWait } from "../lib/review.js";
import { claudeLinkFor, queueMeta } from "../lib/review-view.js";
import { prCountTag } from "../lib/repos.js";
import { badgeFor } from "../lib/badge.js";
import { EMPTY_STATE, setupError } from "../lib/state.js";
import { graphql } from "../lib/github.js";
import { DEFAULT_SETTINGS, defaultPrompts, isDefaultPrompt, withDefaults } from "../lib/settings.js";
import { SUPPORTED, pluralRule } from "../locales/index.js";

const files = import.meta.glob("../locales/*/*.json", { eager: true, import: "default" });

/** { ru: { common: {...}, popup: {...} }, en: {...} } */
const areas = {};
for (const [path, dict] of Object.entries(files)) {
  const [lang, file] = path.split("/").slice(-2);
  areas[lang] = { ...areas[lang], [file.replace(/\.json$/, "")]: dict };
}

/** Leaf keys of a dictionary with their messages: [["time.never", "никогда"], ...]. */
function leaves(dict, prefix = "") {
  return Object.entries(dict).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]],
  );
}

/** Named placeholders of a message; literal interpolations like {'@'} are not placeholders. */
const placeholders = (message) => [...new Set([...message.matchAll(/\{\s*([A-Za-z_]\w*)\s*\}/g)].map((m) => m[1]))].sort();

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-04T12:00:00Z");
const ago = (ms) => new Date(NOW - ms).toISOString();

afterEach(() => setLanguage("ru"));

test("every language has the same area files, keys and placeholders", () => {
  assert.deepEqual(Object.keys(areas).sort(), [...SUPPORTED].sort());
  const areaNames = Object.keys(areas.ru).sort();
  assert.deepEqual(areaNames, ["common", "options", "popup"]);
  for (const lang of Object.keys(areas)) {
    assert.deepEqual(Object.keys(areas[lang]).sort(), areaNames, lang);
    for (const area of areaNames) {
      const ru = Object.fromEntries(leaves(areas.ru[area]));
      const other = Object.fromEntries(leaves(areas[lang][area]));
      assert.deepEqual(Object.keys(other).sort(), Object.keys(ru).sort(), `${lang}/${area}.json keys`);
      for (const [key, message] of Object.entries(ru)) {
        assert.equal(typeof message, "string", `${lang}/${area}.json ${key}`);
        assert.deepEqual(placeholders(other[key]), placeholders(message), `${lang}/${area}.json ${key}`);
      }
    }
  }
});

test("area files of one language share no top-level group", () => {
  for (const [lang, byArea] of Object.entries(areas)) {
    const seen = new Map();
    for (const [area, dict] of Object.entries(byArea)) {
      for (const group of Object.keys(dict)) {
        assert.ok(!seen.has(group), `${lang}: «${group}» is in ${seen.get(group)}.json and ${area}.json`);
        seen.set(group, area);
      }
    }
  }
});

test("every message compiles and renders in every language", () => {
  for (const lang of Object.keys(areas)) {
    setLanguage(lang);
    for (const dict of Object.values(areas[lang])) {
      for (const [key, message] of leaves(dict)) {
        const params = Object.fromEntries(placeholders(message).map((p) => [p, `<${p}>`]));
        for (const n of [0, 1, 2, 5, 22]) {
          const out = plural(key, n, params);
          assert.equal(typeof out, "string", `${lang} ${key}`);
          assert.notEqual(out, key, `${lang} ${key}`);
          assert.ok(!/\{\s*\w+\s*\}/.test(out), `${lang} ${key} left a placeholder: ${out}`);
        }
      }
    }
  }
});

test("characters vue-i18n treats as syntax render literally when escaped", () => {
  i18n.global.mergeLocaleMessage("ru", { testLiteral: "{'@'}owner/{'{'}url{'}'} {'|'} {'$'}1 {name}" });
  assert.equal(t("testLiteral", { name: "x" }), "@owner/{url} | $1 x");
});

test("the language is ru until set; unknown languages are ignored", () => {
  assert.equal(getLanguage(), "ru");
  setLanguage("en");
  assert.equal(getLanguage(), "en");
  setLanguage("ko");
  assert.equal(getLanguage(), "en");
  for (const lang of SUPPORTED) {
    setLanguage(lang);
    assert.equal(getLanguage(), lang);
  }
});

test("resolveLanguage: an explicit choice wins, auto follows the browser, ru only for ru*", () => {
  assert.equal(resolveLanguage("ru", "en-US"), "ru");
  assert.equal(resolveLanguage("en", "ru-RU"), "en");
  assert.equal(resolveLanguage("auto", "ru-RU"), "ru");
  assert.equal(resolveLanguage("auto", "RU"), "ru");
  assert.equal(resolveLanguage("auto", "en-GB"), "en");
  assert.equal(resolveLanguage("auto", "ko-KR"), "en");
  assert.equal(resolveLanguage("auto", undefined), "en");
  assert.equal(resolveLanguage("bogus", "ru"), "ru");
  assert.equal(resolveLanguage(undefined, "ko"), "en");
});

test("resolveLanguage: every language by its exact code and by its prefix", () => {
  for (const lang of SUPPORTED) {
    assert.equal(resolveLanguage(lang, "en-US"), lang, lang);
    assert.equal(resolveLanguage("auto", lang), lang, lang);
  }
  const cases = {
    "uk-UA": "uk",
    "de-DE": "de",
    "de-AT": "de",
    "es-419": "es",
    "es-ES": "es",
    "fr-CA": "fr",
    pt: "pt",
    "pt-PT": "pt",
    "pt-BR": "pt",
    "pl-PL": "pl",
    zh: "zh-CN",
    "zh-CN": "zh-CN",
    "zh-cn": "zh-CN",
    "ja-JP": "ja",
  };
  for (const [browser, lang] of Object.entries(cases)) assert.equal(resolveLanguage("auto", browser), lang, browser);
  assert.equal(resolveLanguage("zh", "en"), "en", "an explicit choice is an exact code");
});

test("a key missing in English falls back to Russian", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  i18n.global.mergeLocaleMessage("ru", { testOnlyRu: "только по-русски {n}" });
  setLanguage("en");
  assert.equal(t("testOnlyRu", { n: 1 }), "только по-русски 1");
  warn.mockRestore();
});

test("one plural rule for every language, ordered by its own Intl categories", () => {
  const ru = pluralRule("ru");
  assert.deepEqual([1, 3, 5, 11, 21, 1.5].map((n) => ru(n, 3)), [0, 1, 2, 2, 0, 2]);
  assert.equal(ru(5, 1), 0);
  const en = pluralRule("en");
  assert.deepEqual([0, 1, 2].map((n) => en(n, 2)), [1, 0, 1]);
  assert.deepEqual([1, 2, 5].map((n) => pluralRule("pl")(n, 3)), [0, 1, 2]);
  assert.equal(pluralRule("ja")(5, 1), 0);
});

test("plurals in every language for 1, 2, 5, 22", () => {
  const days = {
    ru: ["1 день назад", "2 дня назад", "5 дней назад", "22 дня назад"],
    en: ["1 day ago", "2 days ago", "5 days ago", "22 days ago"],
    uk: ["1 день тому", "2 дні тому", "5 днів тому", "22 дні тому"],
    de: ["vor 1 Tag", "vor 2 Tagen", "vor 5 Tagen", "vor 22 Tagen"],
    es: ["hace 1 día", "hace 2 días", "hace 5 días", "hace 22 días"],
    fr: ["il y a 1 jour", "il y a 2 jours", "il y a 5 jours", "il y a 22 jours"],
    pt: ["há 1 dia", "há 2 dias", "há 5 dias", "há 22 dias"],
    pl: ["1 dzień temu", "2 dni temu", "5 dni temu", "22 dni temu"],
    "zh-CN": ["1 天前", "2 天前", "5 天前", "22 天前"],
    ja: ["1 日前", "2 日前", "5 日前", "22 日前"],
  };
  assert.deepEqual(Object.keys(days).sort(), [...SUPPORTED].sort());
  for (const [lang, expected] of Object.entries(days)) {
    setLanguage(lang);
    assert.deepEqual([1, 2, 5, 22].map((n) => plural("time.daysAgo", n)), expected, lang);
  }
  const files = {
    uk: ["1 файл", "2 файли", "5 файлів", "22 файли"],
    pl: ["1 plik", "2 pliki", "5 plików", "22 pliki"],
    de: ["1 Datei", "2 Dateien", "5 Dateien", "22 Dateien"],
    fr: ["1 fichier", "2 fichiers", "5 fichiers", "22 fichiers"],
    pt: ["1 ficheiro", "2 ficheiros", "5 ficheiros", "22 ficheiros"],
    ja: ["1 ファイル", "2 ファイル", "5 ファイル", "22 ファイル"],
  };
  for (const [lang, expected] of Object.entries(files)) {
    setLanguage(lang);
    assert.deepEqual([1, 2, 5, 22].map((n) => plural("reviewPr.files", n)), expected, lang);
  }
  setLanguage("pl");
  assert.deepEqual(
    [1, 3, 12, 22].map((n) => plural("notification.newComments", n, { authors: "a" })),
    ["1 nowy komentarz: a", "3 nowe komentarze: a", "12 nowych komentarzy: a", "22 nowe komentarze: a"],
  );
  setLanguage("pt");
  assert.equal(plural("reviewPr.files", 0), "0 ficheiros", "European Portuguese: zero takes the plural");
  setLanguage("fr");
  assert.equal(plural("reviewPr.files", 0), "0 fichier", "French: zero takes the singular");
});

test("each language's messages give no more plural forms than its Intl categories", () => {
  for (const [lang, byArea] of Object.entries(areas)) {
    const intl = lang === "pt" ? "pt-PT" : lang;
    const categories = new Intl.PluralRules(intl).resolvedOptions().pluralCategories.length;
    for (const dict of Object.values(byArea)) {
      for (const [key, message] of leaves(dict)) {
        const forms = message.split(/\s\|\s/).length;
        assert.ok(forms <= categories, `${lang} ${key}: ${forms} forms, ${categories} categories`);
      }
    }
  }
});

test("plurals: three Russian forms, two English ones", () => {
  assert.deepEqual(
    [1, 2, 5, 11, 21, 22].map((n) => plural("time.daysAgo", n)),
    ["1 день назад", "2 дня назад", "5 дней назад", "11 дней назад", "21 день назад", "22 дня назад"],
  );
  setLanguage("en");
  assert.deepEqual(
    [1, 2, 5, 21].map((n) => plural("time.daysAgo", n)),
    ["1 day ago", "2 days ago", "5 days ago", "21 days ago"],
  );
});

test("English time phrases", () => {
  setLanguage("en");
  assert.equal(timeAgo(null, NOW), "never");
  assert.equal(timeAgo(ago(30_000), NOW), "just now");
  assert.equal(timeAgo(ago(5 * 60_000), NOW), "5 min ago");
  assert.equal(timeAgo(ago(3 * HOUR), NOW), "3h ago");
  assert.equal(timeAgo(ago(DAY), NOW), "1 day ago");
  assert.equal(timeAgo(ago(3 * DAY), NOW), "3 days ago");
  assert.equal(timeAgo(ago(40 * DAY), NOW), "1+ month ago");
  assert.equal(timeAgo(ago(300 * DAY), NOW), "9+ months ago");
  assert.equal(timeAgo(ago(800 * DAY), NOW), "2+ years ago");
});

test("English wait phrases", () => {
  setLanguage("en");
  assert.equal(formatWait(6.4), "6h");
  assert.equal(formatWait(48), "2d");
  assert.equal(formatWait(31 * 24), "1+ mo");
  assert.equal(formatWait(800 * 24), "2+ yr");
  const pr = { key: "o/r#1", repo: "o/r", number: 1, requestedAt: ago(2 * DAY) };
  assert.deepEqual(queueMeta({ pr, group: "unreviewed", hours: 50 }, NOW), [
    { kind: "wait", text: "waiting 2d", title: "Waiting for your review", age: "warn" },
  ]);
});

test("English notifications", () => {
  setLanguage("en");
  const pr = { repo: "o/vc-frontend", number: 5, title: "Fix cart", url: "pr-url", author: "bob" };
  const ev = (id, kind, author) => ({ id, kind, author, url: `u/${id}` });
  const many = describeChange({
    pr,
    events: [ev(1, "approved", "alice"), ev(2, "comment", "bob"), ev(3, "comment", "bob"), ev(4, "changes_requested", "eve")],
    ci: "failure",
  });
  assert.equal(many.message, "✅ Approved: alice\n⛔ Changes requested: eve\n💬 2 new comments: bob\n❌ CI failed");
  assert.equal(describeChange({ pr, events: [ev(1, "comment", "bob")], ci: null }).message, "💬 1 new comment: bob");
  assert.equal(describeChange({ pr, events: [], ci: "success" }).message, "🟢 CI passed");
  assert.equal(describeReviewRequest({ pr, kind: "requested" }).message, "Your review is requested · bob");
  assert.equal(describeReviewRequest({ pr, kind: "rerequested" }).message, "Review requested again · bob");
});

test("Russian comment counts keep three forms", () => {
  const pr = { repo: "o/r", number: 1, title: "T", url: "u" };
  const comments = (n) =>
    describeChange({ pr, events: Array.from({ length: n }, (_, i) => ({ id: i, kind: "comment", author: "a", url: "x" })), ci: null })
      .message;
  assert.equal(comments(1), "💬 1 новый комментарий: a");
  assert.equal(comments(2), "💬 2 новых комментария: a");
  assert.equal(comments(5), "💬 5 новых комментариев: a");
});

test("English badge titles, setup hints and GitHub errors", async () => {
  setLanguage("en");
  const prs = { "o/r#1": { unread: { comments: 2, approvals: 0, changes: 0, ci: null } } };
  const settings = { review: { repos: [] } };
  assert.equal(badgeFor({ ...EMPTY_STATE, prs }, settings).title, "GitHub PR Watcher — 2 new");
  assert.equal(
    badgeFor({ ...EMPTY_STATE, prs, lastError: { kind: "api", message: "offline" } }, settings).title,
    "GitHub PR Watcher (error: offline)",
  );
  assert.deepEqual(setupError("token"), { kind: "setup", step: "token", message: "Add a token in the settings" });
  const fail = (status) => async () => ({ status, ok: false, headers: { get: () => null }, json: async () => ({}) });
  await assert.rejects(graphql("t", "q", {}, fail(401)), { message: "GitHub rejected the token (401)" });
  await assert.rejects(graphql("t", "q", {}, fail(502)), { message: "GitHub returned 502" });
  await assert.rejects(graphql("t", "q", {}, fail(429)), { message: "GitHub rate limit reached" });
});

test("English PR-count tags", () => {
  setLanguage("en");
  assert.deepEqual(prCountTag({ openPrs: 0, totalPrs: 1 }, "mine"), { accent: false, text: "1 open PR" });
  assert.deepEqual(prCountTag({ openPrs: 0, totalPrs: 5 }, "mine"), { accent: false, text: "5 open PRs" });
  assert.deepEqual(prCountTag({ openPrs: 3, totalPrs: 44 }, "mine"), { accent: true, text: "3 of 44 mine" });
  assert.deepEqual(prCountTag({ openPrs: 2, totalPrs: 7 }, "review"), { accent: true, text: "2 of 7 to review" });
});

test("language setting: auto by default, unknown values back to auto", () => {
  assert.equal(DEFAULT_SETTINGS.language, "auto");
  assert.equal(withDefaults().language, "auto");
  assert.equal(withDefaults({ language: "en" }).language, "en");
  assert.equal(withDefaults({ language: "ru" }).language, "ru");
  for (const lang of SUPPORTED) assert.equal(withDefaults({ language: lang }).language, lang);
  assert.equal(withDefaults({ language: "ko" }).language, "auto");
  assert.equal(withDefaults({ language: 1 }).language, "auto");
});

test("default prompts per language; any language's default counts as default", () => {
  const ru = defaultPrompts("ru");
  assert.deepEqual(ru, {
    review: DEFAULT_SETTINGS.claude.reviewPrompt,
    rereview: DEFAULT_SETTINGS.claude.rereviewPrompt,
    own: DEFAULT_SETTINGS.claude.ownPrompt,
  });
  assert.equal(ru.review, "Сделай ревью pull request {url}");
  const en = defaultPrompts("en");
  for (const kind of ["review", "rereview", "own"]) {
    assert.ok(en[kind].includes("{url}"), kind);
    assert.notEqual(en[kind], ru[kind], kind);
    assert.ok(isDefaultPrompt(kind, ru[kind]), kind);
    assert.ok(isDefaultPrompt(kind, en[kind]), kind);
    assert.ok(!isDefaultPrompt(kind, `${en[kind]}!`), kind);
  }
  assert.ok(!isDefaultPrompt("own", ru.review));
  assert.deepEqual(defaultPrompts("ko"), ru);
  for (const kind of ["review", "rereview", "own"]) {
    const texts = SUPPORTED.map((lang) => defaultPrompts(lang)[kind]);
    assert.equal(new Set(texts).size, SUPPORTED.length, `${kind}: one default per language`);
    for (const [i, text] of texts.entries()) {
      assert.ok(text.includes("{url}"), `${SUPPORTED[i]} ${kind}`);
      assert.ok(isDefaultPrompt(kind, text), `${SUPPORTED[i]} ${kind}`);
      assert.ok(!isDefaultPrompt(kind, `${text}!`), `${SUPPORTED[i]} ${kind}`);
      assert.ok(!isDefaultPrompt(kind === "own" ? "review" : "own", text), `${SUPPORTED[i]} ${kind}`);
    }
  }
});

test("a default prompt follows the language in the Claude link; an edited one stays", () => {
  const pr = { key: "o/r#1", repo: "o/r", number: 1, title: "T", url: "https://github.com/o/r/pull/1" };
  const settings = withDefaults({});
  setLanguage("en");
  const prompt = defaultPrompts("en").review.replace("{url}", pr.url);
  assert.equal(claudeLinkFor(settings, pr), `claude://code/new?q=${encodeURIComponent(prompt)}`);
  const edited = withDefaults({ claude: { reviewPrompt: "Look at {url}" } });
  assert.equal(claudeLinkFor(edited, pr), `claude://code/new?q=${encodeURIComponent(`Look at ${pr.url}`)}`);
});

test("followLanguage applies the stored language before resolving, then follows changes", async () => {
  const listeners = [];
  let stored = { language: "en" };
  const store = {
    get: async () => ({ settings: stored }),
    onChanged: (listener) => listeners.push(listener),
  };
  await followLanguage(store, "ru-RU");
  assert.equal(getLanguage(), "en");
  const change = (settings) => listeners.forEach((l) => l({ settings: { newValue: settings } }));
  change({ language: "auto" });
  assert.equal(getLanguage(), "ru");
  change(undefined);
  assert.equal(getLanguage(), "ru", "no settings means auto");
  change({ language: "en" });
  listeners.forEach((l) => l({ state: { newValue: {} } }));
  assert.equal(getLanguage(), "en", "other keys change nothing");
  stored = undefined;
  await followLanguage(store, "ko");
  assert.equal(getLanguage(), "en");
  await followLanguage(store, "pt-BR");
  assert.equal(getLanguage(), "pt");
});

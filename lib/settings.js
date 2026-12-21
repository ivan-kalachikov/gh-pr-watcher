import { SUPPORTED } from "../locales/index.js";

/**
 * Default Claude prompts per language. Plain strings, not dictionary messages: {url} and the
 * other placeholders are filled by fillTemplate.
 */
const PROMPTS = {
  ru: {
    review: "Сделай ревью pull request {url}",
    rereview:
      "Сделай повторное ревью pull request {url}: проверь, как учтены мои прошлые замечания, и посмотри изменения после моего последнего ревью",
    own: "Разбери комментарии ревьюеров в моём pull request {url} и предложи, что исправить",
  },
  en: {
    review: "Review pull request {url}",
    rereview:
      "Review pull request {url} again: check how my previous comments were addressed and look at the changes since my last review",
    own: "Go through the reviewers' comments on my pull request {url} and suggest what to fix",
  },
  uk: {
    review: "Зроби рев’ю pull request {url}",
    rereview:
      "Зроби повторне рев’ю pull request {url}: перевір, як враховано мої попередні зауваження, і переглянь зміни після мого останнього рев’ю",
    own: "Розбери коментарі рев’юерів у моєму pull request {url} і запропонуй, що виправити",
  },
  de: {
    review: "Mach ein Review des Pull Requests {url}",
    rereview:
      "Mach ein erneutes Review des Pull Requests {url}: Prüfe, wie meine früheren Kommentare umgesetzt wurden, und sieh dir die Änderungen seit meinem letzten Review an",
    own: "Geh die Kommentare der Reviewer in meinem Pull Request {url} durch und schlag vor, was zu korrigieren ist",
  },
  es: {
    review: "Revisa el pull request {url}",
    rereview:
      "Revisa de nuevo el pull request {url}: comprueba cómo se atendieron mis comentarios anteriores y mira los cambios desde mi última revisión",
    own: "Repasa los comentarios de los revisores en mi pull request {url} y sugiere qué corregir",
  },
  fr: {
    review: "Fais la revue de la pull request {url}",
    rereview:
      "Refais la revue de la pull request {url} : vérifie comment mes commentaires précédents ont été pris en compte et regarde les changements depuis ma dernière revue",
    own: "Passe en revue les commentaires des relecteurs sur ma pull request {url} et propose ce qu’il faut corriger",
  },
  pt: {
    review: "Faz a revisão do pull request {url}",
    rereview:
      "Faz uma nova revisão do pull request {url}: verifica como foram tratados os meus comentários anteriores e vê as alterações desde a minha última revisão",
    own: "Analisa os comentários dos revisores no meu pull request {url} e sugere o que corrigir",
  },
  pl: {
    review: "Zrób review pull requesta {url}",
    rereview:
      "Zrób ponowne review pull requesta {url}: sprawdź, jak uwzględniono moje wcześniejsze uwagi, i przejrzyj zmiany od mojego ostatniego review",
    own: "Przejrzyj komentarze recenzentów w moim pull requeście {url} i zaproponuj, co poprawić",
  },
  "zh-CN": {
    review: "审查 Pull Request {url}",
    rereview: "再次审查 Pull Request {url}：检查我之前的意见是如何处理的，并查看我上次审查之后的更改",
    own: "梳理我的 Pull Request {url} 中审查者的评论，并建议需要修改的地方",
  },
  ja: {
    review: "プルリクエスト {url} をレビューしてください",
    rereview:
      "プルリクエスト {url} を再レビューしてください。前回の指摘への対応を確認し、前回のレビュー以降の変更を見てください",
    own: "私のプルリクエスト {url} についたレビュアーのコメントを確認し、修正すべき点を提案してください",
  },
};

/** @param {string} lang @returns {{ review: string, rereview: string, own: string }} */
export const defaultPrompts = (lang) => ({ ...(PROMPTS[lang] ?? PROMPTS.ru) });

/** True when the text is the default prompt of that kind in any language. @param {"review" | "rereview" | "own"} kind @param {string} text */
export const isDefaultPrompt = (kind, text) => Object.values(PROMPTS).some((prompts) => prompts[kind] === text);

/** "auto" follows the browser; otherwise a language code. */
export const LANGUAGE_SETTINGS = ["auto", ...SUPPORTED];

/** "auto" follows the system colour scheme. */
export const THEME_SETTINGS = ["auto", "light", "dark"];

export const DEFAULT_SETTINGS = Object.freeze({
  token: "",
  language: "auto",
  theme: "auto",
  repos: [],
  intervalMin: 2,
  ignoreBots: true,
  notify: Object.freeze({
    comments: true,
    approvals: true,
    changesRequested: true,
    ciFailure: true,
    ciSuccess: false,
  }),
  review: Object.freeze({
    repos: Object.freeze([]),
    includeTeams: false,
    showApproved: false,
    approvals: Object.freeze({}),
    notify: Object.freeze({ requested: false, rerequested: false }),
  }),
  claude: Object.freeze({
    reviewPrompt: PROMPTS.ru.review,
    rereviewPrompt: PROMPTS.ru.rereview,
    ownPrompt: PROMPTS.ru.own,
    folders: Object.freeze({}),
  }),
  /** Only the GNOME extension reads these: which counters its panel indicator shows. */
  gnome: Object.freeze({
    panel: Object.freeze({ comments: true, approvals: true, reviews: true }),
  }),
});

const isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** @typedef {ReturnType<typeof withDefaults>} Settings */

export function withDefaults(stored) {
  const s = stored ?? {};
  const review = isPlainObject(s.review) ? s.review : {};
  const claude = isPlainObject(s.claude) ? s.claude : {};
  const gnome = isPlainObject(s.gnome) ? s.gnome : {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    language: LANGUAGE_SETTINGS.includes(s.language) ? s.language : DEFAULT_SETTINGS.language,
    theme: THEME_SETTINGS.includes(s.theme) ? s.theme : DEFAULT_SETTINGS.theme,
    repos: Array.isArray(s.repos) ? s.repos : [],
    notify: { ...DEFAULT_SETTINGS.notify, ...(s.notify ?? {}) },
    review: {
      ...DEFAULT_SETTINGS.review,
      ...review,
      repos: Array.isArray(review.repos) ? review.repos : [],
      approvals: normalizeApprovals(review.approvals),
      notify: { ...DEFAULT_SETTINGS.review.notify, ...(isPlainObject(review.notify) ? review.notify : {}) },
    },
    claude: {
      ...DEFAULT_SETTINGS.claude,
      ...claude,
      folders: isPlainObject(claude.folders) ? { ...claude.folders } : {},
    },
    gnome: { ...gnome, panel: booleans(DEFAULT_SETTINGS.gnome.panel, gnome.panel) },
  };
}

/** The default flags with each one the stored object sets to a boolean; other keys are dropped. */
function booleans(defaults, stored) {
  const source = isPlainObject(stored) ? stored : {};
  return Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [key, typeof source[key] === "boolean" ? source[key] : value]),
  );
}

const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const NAME = "[A-Za-z0-9._-]+";
const REPO_RE = new RegExp(`^(${OWNER})/(${NAME}|\\*)$`);
const EXACT_REPO_RE = new RegExp(`^${OWNER}/${NAME}$`);

/** Approvals needed per repo: keeps exact "owner/name" keys with an integer from 1 to 10. */
export function normalizeApprovals(approvals) {
  const out = {};
  if (!isPlainObject(approvals)) return out;
  for (const [repo, n] of Object.entries(approvals)) {
    if (EXACT_REPO_RE.test(repo) && Number.isInteger(n) && n >= 1 && n <= 10) out[repo] = n;
  }
  return out;
}

/**
 * Accepts "owner/name", "owner/*" or a github.com URL; returns "owner/name",
 * "owner/*", or null when the text is not a repository.
 */
export function normalizeRepo(text) {
  const s = text
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "");
  const [owner, name] = s.split("/").filter(Boolean);
  if (!owner || !name) return null;
  const candidate = `${owner}/${name}`;
  return REPO_RE.test(candidate) ? candidate : null;
}

export function prMatchesRepo(prRepo, configured) {
  const a = prRepo.toLowerCase();
  const b = configured.toLowerCase();
  if (b.endsWith("/*")) return a.startsWith(b.slice(0, -1));
  return a === b;
}

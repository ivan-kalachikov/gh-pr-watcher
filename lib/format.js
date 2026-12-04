const rules = new Intl.PluralRules("ru");

/** forms: [one, few, many] — "комментарий", "комментария", "комментариев" */
export function plural(n, [one, few, many]) {
  const form = rules.select(n);
  if (form === "one") return one;
  if (form === "few") return few;
  return many;
}

function uniqueAuthors(events) {
  return [...new Set(events.map((e) => e.author))].join(", ");
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function prLabel(pr) {
  const name = pr.repo.split("/")[1];
  return `${name}#${pr.number}`;
}

/** Builds the system notification for one PR's changes in a poll. */
export function describeChange({ pr, events, ci }) {
  const approvals = events.filter((e) => e.kind === "approved");
  const changes = events.filter((e) => e.kind === "changes_requested");
  const comments = events.filter((e) => e.kind === "comment");

  const lines = [];
  if (approvals.length) lines.push(`✅ Апрув: ${uniqueAuthors(approvals)}`);
  if (changes.length) lines.push(`⛔ Просят изменения: ${uniqueAuthors(changes)}`);
  if (comments.length) {
    const n = comments.length;
    lines.push(
      `💬 ${n} ${plural(n, ["новый", "новых", "новых"])} ${plural(n, ["комментарий", "комментария", "комментариев"])}: ${uniqueAuthors(comments)}`,
    );
  }
  if (ci === "failure") lines.push("❌ CI упал");
  if (ci === "success") lines.push("🟢 CI прошёл");

  return {
    title: truncate(`${prLabel(pr)} · ${pr.title}`, 80),
    message: lines.join("\n"),
    url: events.length === 1 && !ci ? events[0].url : pr.url,
  };
}

const DAYS_PER_MONTH = 365 / 12;

/**
 * Whole months or years in a span of days, rounded down, or null below one full month.
 * The caller shows them with "+": 300 days is "9+ months".
 */
export function longSpan(days) {
  if (days >= 365) return { n: Math.floor(days / 365), unit: "year" };
  const months = Math.floor(days / DAYS_PER_MONTH);
  return months >= 1 ? { n: months, unit: "month" } : null;
}

export function timeAgo(iso, now = Date.now()) {
  if (!iso) return "никогда";
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 60) return "только что";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  const long = longSpan(d);
  if (long?.unit === "year") return `${long.n}+ ${plural(long.n, ["год", "года", "лет"])} назад`;
  if (long) return `${long.n}+ ${plural(long.n, ["месяц", "месяца", "месяцев"])} назад`;
  return `${d} ${plural(d, ["день", "дня", "дней"])} назад`;
}

/** Builds the system notification for a new or repeated review request. */
export function describeReviewRequest({ pr, kind }) {
  const text = kind === "rerequested" ? "Запрошено повторное ревью" : "Ваше ревью запрошено";
  return {
    title: truncate(`${prLabel(pr)} · ${pr.title}`, 80),
    message: `${text} · ${pr.author ?? "ghost"}`,
    url: pr.url,
  };
}

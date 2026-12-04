import { plural, t } from "./i18n.js";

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
  if (approvals.length) lines.push(`✅ ${t("prStatus.approvedBy", { authors: uniqueAuthors(approvals) })}`);
  if (changes.length) lines.push(`⛔ ${t("prStatus.changesRequestedBy", { authors: uniqueAuthors(changes) })}`);
  if (comments.length) {
    lines.push(`💬 ${plural("notification.newComments", comments.length, { authors: uniqueAuthors(comments) })}`);
  }
  if (ci === "failure") lines.push(`❌ ${t("ci.failure")}`);
  if (ci === "success") lines.push(`🟢 ${t("ci.success")}`);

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
  if (!iso) return t("time.never");
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 60) return t("time.justNow");
  const min = Math.round(sec / 60);
  if (min < 60) return t("time.minutesAgo", { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t("time.hoursAgo", { n: h });
  const d = Math.round(h / 24);
  const long = longSpan(d);
  if (long?.unit === "year") return plural("time.yearsAgo", long.n);
  if (long) return plural("time.monthsAgo", long.n);
  return plural("time.daysAgo", d);
}

/** Builds the system notification for a new or repeated review request. */
export function describeReviewRequest({ pr, kind }) {
  const text = t(kind === "rerequested" ? "notification.reviewRerequested" : "notification.reviewRequested");
  return {
    title: truncate(`${prLabel(pr)} · ${pr.title}`, 80),
    message: `${text} · ${pr.author ?? "ghost"}`,
    url: pr.url,
  };
}

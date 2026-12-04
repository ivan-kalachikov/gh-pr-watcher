import { totalUnread } from "./diff.js";
import { t } from "./i18n.js";

export const COLOR_INFO = "#0969da";
export const COLOR_ALERT = "#d1242f";

/** Badge text, colour and tooltip for the «Мои PR» state. */
export function badgeFor(state, settings) {
  // A review-only setup (no «Мои PR» repos, some review repos) is not an error worth a red "!".
  const reviewOnly =
    state.lastError?.kind === "setup" && state.lastError.step === "mine" && settings.review.repos.length > 0;
  const error = reviewOnly ? null : state.lastError;
  if (error && (error.kind === "auth" || error.kind === "setup")) {
    return { text: "!", color: COLOR_ALERT, title: `GitHub PR Watcher — ${error.message}` };
  }

  const total = totalUnread(state.prs);
  const alert = Object.values(state.prs).some((pr) => pr.unread?.changes || pr.unread?.ci === "failure");
  const suffix = error ? ` (${t("badge.error", { message: error.message })})` : total ? ` — ${t("badge.unread", { n: total })}` : "";
  return {
    text: total ? (total > 99 ? "99+" : String(total)) : "",
    color: alert ? COLOR_ALERT : COLOR_INFO,
    title: `GitHub PR Watcher${suffix}`,
  };
}

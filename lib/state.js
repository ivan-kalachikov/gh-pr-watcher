import { t } from "./i18n.js";

export const EMPTY_STATE = { prs: {}, viewer: null, lastCheck: null, lastError: null, rateLimit: null, warnings: [] };

/**
 * The lastError of a half that cannot poll yet: no token, no «Мои PR» repos or no review repos.
 * @param {"token" | "mine" | "review"} step
 */
export function setupError(step) {
  return { kind: "setup", step, message: t(`setup.${step}`) };
}

/** The lastError stored for a failed request. */
export function pollError(e) {
  return { kind: e.kind ?? "api", message: e.message };
}

/** lastError of «Мои PR» and of the review queue when the viewer could not be fetched. */
export function viewerErrors(error, settings) {
  return {
    // An auth error outranks the empty-repos hint, so the badge keeps its "!".
    mine: settings.repos.length || error.kind === "auth" ? error : setupError("mine"),
    review: settings.review.repos.length ? error : setupError("review"),
  };
}

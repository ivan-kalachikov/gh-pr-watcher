export const EMPTY_STATE = { prs: {}, viewer: null, lastCheck: null, lastError: null, rateLimit: null, warnings: [] };

export const SETUP_TOKEN = "Укажите токен в настройках";
export const SETUP_MINE = "Добавьте репозитории в настройках";
export const SETUP_REVIEW = "Выберите репозитории для ревью в настройках";

/** The lastError stored for a failed request. */
export function pollError(e) {
  return { kind: e.kind ?? "api", message: e.message };
}

/** lastError of «Мои PR» and of the review queue when the viewer could not be fetched. */
export function viewerErrors(error, settings) {
  return {
    // An auth error outranks the empty-repos hint, so the badge keeps its "!".
    mine: settings.repos.length || error.kind === "auth" ? error : { kind: "setup", message: SETUP_MINE },
    review: settings.review.repos.length ? error : { kind: "setup", message: SETUP_REVIEW },
  };
}

// What the preferences say: setup notes, keyring and save errors, the access check. Every text is
// a function, so it follows a change of language. Pure: no gi://.
import { t } from "../../../lib/i18n.js";
import { accessCheckRepos, accessResults, accessSummary, tabsToSetUp } from "../../../lib/options-view.js";

/** @typedef {import("../../../lib/options-view.js").OptionsTab} OptionsTab */

const SETUP_NOTES = { general: "gnomePrefs.setupGeneral", mine: "gnomePrefs.setupMine", review: "gnomePrefs.setupReview" };

/**
 * The note each page shows while it needs setting up (Chrome's «!» on the tab), or null.
 * @param {{ token: string, repos: string[], review: { repos: string[] } }} form
 * @param {{ tokenUnknown?: boolean }} [state] a token that could not be read is not a missing one
 * @returns {Record<OptionsTab, (() => string) | null>}
 */
export function setupNotes(form, { tokenUnknown = false } = {}) {
  const marks = tabsToSetUp(form);
  if (tokenUnknown) marks.general = false;
  return /** @type {Record<OptionsTab, (() => string) | null>} */ (
    Object.fromEntries(Object.entries(marks).map(([tab, on]) => [tab, on && SETUP_NOTES[tab] ? () => t(SETUP_NOTES[tab]) : null]))
  );
}

/**
 * The inline keyring row: what went wrong, in the user's words, and the technical detail.
 * @param {import("./form.js").KeyringProblem | null} problem
 * @returns {{ title: () => string, detail: string, canRetry: boolean } | null}
 */
export function keyringNote(problem) {
  if (!problem) return null;
  const detail = String(/** @type {any} */ (problem.error)?.message ?? problem.error ?? "");
  return problem.kind === "read"
    ? { title: () => t("errors.keyring"), detail, canRetry: true }
    : { title: () => t("gnomePrefs.keyringSave"), detail, canRetry: false };
}

/**
 * The toast after a failed Save.
 * @param {unknown} error
 * @returns {() => string}
 */
export function saveFailure(error) {
  if (/** @type {any} */ (error)?.kind === "auth") return () => t("gnomePrefs.keyringSave");
  const message = String(/** @type {any} */ (error)?.message ?? error);
  return () => t("gnomePrefs.saveFailed", { error: message });
}

/**
 * A sendToShell failure as the user reads it.
 * @param {unknown} error
 * @returns {() => string}
 */
export function shellFailure(error) {
  if (/** @type {any} */ (error)?.kind === "offline") return () => t("gnomePrefs.shellOffline");
  const message = String(/** @type {any} */ (error)?.message ?? error);
  return () => message;
}

/**
 * @typedef {{ ok: boolean, text: string }} AccessRow
 * @typedef {{ kind: "ok" | "error" | "", note: () => string, rows: () => AccessRow[] }} AccessCheck
 */

/** «Checking…» while the check runs. @type {AccessCheck} */
export const CHECKING = { kind: "", note: () => t("optionsPage.checking"), rows: () => [] };

/**
 * «Проверить доступ» (App.vue check()): the viewer behind the token, then every repo of both lists.
 * @param {ReturnType<typeof import("../../../lib/options-view.js").formSettings>} settings the form as it would be saved
 * @param {{
 *   fetchViewer: (token: string) => Promise<string>,
 *   checkRepos: (token: string, repos: string[]) => Promise<Record<string, boolean>>,
 *   tokenUnknown?: boolean,
 * }} deps
 * @returns {Promise<AccessCheck>}
 */
export async function checkAccess(settings, { fetchViewer, checkRepos, tokenUnknown = false }) {
  if (!settings.token) {
    // With an unreadable keyring there is a token, it just cannot be used here.
    return { kind: "error", note: () => t(tokenUnknown ? "errors.keyring" : "optionsPage.tokenFirst"), rows: () => [] };
  }
  try {
    const login = await fetchViewer(settings.token);
    const repos = await checkRepos(settings.token, accessCheckRepos(settings));
    return { kind: accessSummary(repos).kind, note: () => accessSummary(repos).text, rows: () => accessResults(login, repos) };
  } catch (error) {
    const message = String(/** @type {any} */ (error)?.message ?? error);
    return { kind: "error", note: () => message, rows: () => [] };
  }
}

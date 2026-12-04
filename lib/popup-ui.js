// Popup state that lives outside the extension storage: the open tab, the «Мои PR» sort and
// collapsed repos (all in localStorage), the status line and when to refresh on open.
import { isMineSort } from "./mine-sort.js";
import { timeAgo } from "./format.js";
import { t } from "./i18n.js";

/** @type {("mine" | "review")[]} */
export const TABS = ["mine", "review"];
export const AUTO_REFRESH_AFTER_MS = 60_000;

const KEYS = { tab: "popupTab", mineSort: "mineSort", collapsed: "collapsedRepos" };

function read(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Remembering UI state is a convenience; without storage the popup opens with defaults.
  }
}

/** @returns {"mine" | "review"} */
export function readTab(storage = globalThis.localStorage) {
  const tab = read(storage, KEYS.tab);
  return tab === "review" ? "review" : "mine";
}

export function saveTab(tab, storage = globalThis.localStorage) {
  write(storage, KEYS.tab, tab);
}

/** @returns {string} */
export function readMineSort(storage = globalThis.localStorage) {
  const sort = read(storage, KEYS.mineSort);
  return isMineSort(sort) ? sort : "need";
}

export function saveMineSort(sort, storage = globalThis.localStorage) {
  write(storage, KEYS.mineSort, sort);
}

/** @returns {Set<string>} */
export function readCollapsed(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(read(storage, KEYS.collapsed) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(repo, collapsed, storage = globalThis.localStorage) {
  const set = readCollapsed(storage);
  if (collapsed) set.add(repo);
  else set.delete(repo);
  write(storage, KEYS.collapsed, JSON.stringify([...set]));
}

/**
 * The line under the tabs: the error with an optional settings link, or when the last check ran.
 * source = { lastError, lastCheck, rateLimit, viewer } of the tab.
 * @returns {{ error: { message: string, settingsLink: boolean, section: string | null } | null, text: string, title: string }}
 */
export function statusLine(settings, { lastError, lastCheck, rateLimit, viewer } = {}, now = Date.now()) {
  if (lastError) {
    return {
      error: { message: lastError.message, settingsLink: lastError.kind === "setup" || lastError.kind === "auth", section: errorSection(lastError) },
      text: "",
      title: "",
    };
  }
  const checked = lastCheck ? t("statusLine.checked", { time: timeAgo(lastCheck, now) }) : t("statusLine.neverChecked");
  return {
    error: null,
    text: [checked, viewer, t("statusLine.every", { n: settings.intervalMin })].filter(Boolean).join(" · "),
    title: rateLimit ? t("statusLine.apiLeft", { n: rateLimit.remaining }) : "",
  };
}

/** True when a tab with repos was never checked or was last checked more than a minute ago. */
export function autoRefreshDue(settings, state, reviewState, now = Date.now()) {
  if (!settings.token) return false;
  const lastChecks = [
    settings.repos.length && state?.lastCheck,
    settings.review.repos.length && reviewState?.lastCheck,
  ].filter((v) => v !== 0 && v !== false);
  return lastChecks.some((iso) => !iso || now - new Date(iso).getTime() > AUTO_REFRESH_AFTER_MS);
}

/**
 * The settings tab that fixes an error: the tab of a missing setup step, General for a rejected token.
 * @param {{ kind?: string, step?: string } | null | undefined} error
 * @returns {string | null}
 */
export function errorSection(error) {
  if (error?.kind === "auth") return "general";
  if (error?.kind !== "setup") return null;
  return { token: "general", mine: "mine", review: "review" }[error.step ?? ""] ?? null;
}

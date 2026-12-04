// Popup state that lives outside the extension storage: the open tab, the «Мои PR» sort and
// collapsed repos (all in localStorage), the status line and when to refresh on open.
import { isMineSort } from "./mine-sort.js";
import { timeAgo } from "./format.js";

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
 * @returns {{ error: { message: string, settingsLink: boolean } | null, text: string, title: string }}
 */
export function statusLine(settings, { lastError, lastCheck, rateLimit, viewer } = {}, now = Date.now()) {
  if (lastError) {
    return {
      error: { message: lastError.message, settingsLink: lastError.kind === "setup" || lastError.kind === "auth" },
      text: "",
      title: "",
    };
  }
  const who = viewer ? ` · ${viewer}` : "";
  return {
    error: null,
    text: `Проверено ${timeAgo(lastCheck, now)}${who} · каждые ${settings.intervalMin} мин`,
    title: rateLimit ? `Осталось запросов к API: ${rateLimit.remaining}` : "",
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

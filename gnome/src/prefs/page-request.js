// The shell's "open settings on this page" for a preferences window that is already open: the
// shell stores the page as `optionsTab` (lib/options-view.js) and presents the window, which
// follows the ui files (stores.js, follow). Pure: no gi:// imports.
import { OPTIONS_TABS } from "../../../lib/options-view.js";

const TAB_KEY = "optionsTab"; // lib/options-view.js's key for the page

/**
 * The page to switch to for ui keys another process changed, or null.
 * @param {Record<string, string | null>} changes
 * @param {string} current the page shown now
 * @returns {string | null}
 */
export function requestedPage(changes, current) {
  if (!(TAB_KEY in changes)) return null;
  const tab = OPTIONS_TABS.find((name) => name === changes[TAB_KEY]);
  return tab && tab !== current ? tab : null;
}

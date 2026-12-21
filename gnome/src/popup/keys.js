// Keyboard decisions of the drop-down menu, apart from the St events. Pure: no gi:// imports.
import { TABS } from "../../../lib/popup-ui.js";

/**
 * A typed character that belongs in the search field: one visible character (the Chrome popup's
 * rule; GNOME also reports control characters such as Backspace or Esc as the key's text).
 * Space keeps activating buttons.
 * @param {string} char
 */
export const printable = (char) => /^[^\s\p{C}]$/u.test(char ?? "");

/**
 * What a key press outside the search field does to the search: "/" focuses it, a printable
 * character focuses it and is typed there. Shortcuts with Ctrl, Alt or Super keep their meaning.
 * @param {{ char: string, modifiers: boolean, searchShown: boolean }} key
 * @returns {"focus" | "type" | null}
 */
export function searchKey({ char, modifiers, searchShown }) {
  if (!searchShown || modifiers) return null;
  if (char === "/") return "focus";
  return printable(char) ? "type" : null;
}

/**
 * Esc closes the open sort list first, then clears the search; only then it closes the menu
 * (the menu manager does that when we let the key through).
 * @param {{ sortOpen: boolean, query: string }} state
 * @returns {"close-sort" | "clear-search" | "close-menu"}
 */
export function escapeAction({ sortOpen, query }) {
  if (sortOpen) return "close-sort";
  if (query) return "clear-search";
  return "close-menu";
}

/**
 * ←/→/Home/End on a tab (PopupTabs.vue): the tab to select, or null for other keys.
 * @param {string} key "Left" | "Right" | "Home" | "End" | …
 * @param {"mine" | "review"} tab
 * @returns {"mine" | "review" | null}
 */
export function tabKey(key, tab) {
  const at = TABS.indexOf(tab);
  const step = (by) => TABS[(at + by + TABS.length) % TABS.length];
  switch (key) {
    case "Left":
      return step(-1);
    case "Right":
      return step(1);
    case "Home":
      return TABS[0];
    case "End":
      return TABS[TABS.length - 1];
    default:
      return null;
  }
}

/**
 * Up/Down/Home/End/PageUp/PageDown in a list of `count` rows: the row to focus, -1 to go up to the
 * search field (or whatever is above the list), or null when the key does not move.
 * @param {string} key
 * @param {number} index the focused row
 * @param {number} count
 * @param {number} [page] rows per page
 * @returns {number | null}
 */
export function listMove(key, index, count, page = 8) {
  if (!count) return key === "Up" ? -1 : null;
  switch (key) {
    case "Up":
      return index - 1; // -1 leaves the list
    case "Down":
      return Math.min(index + 1, count - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "Page_Up":
      return Math.max(index - page, 0);
    case "Page_Down":
      return Math.min(index + page, count - 1);
    default:
      return null;
  }
}

/**
 * ←/→ on a repository header: → opens a closed group, ← closes an open one (a tree view's keys).
 * On an already open group → goes to its first PR; on a closed one ← does nothing.
 * @param {"Left" | "Right"} key
 * @param {boolean} open
 * @returns {"open" | "close" | "first-child" | null}
 */
export function groupArrow(key, open) {
  if (key === "Right") return open ? "first-child" : "open";
  if (key === "Left") return open ? "close" : null;
  return null;
}

/** XKB keycode of the Z key (evdev KEY_Z + 8): Ctrl+Z by position works in any layout, like `e.code`. */
export const Z_KEYCODE = 52;

/**
 * Ctrl+Z (or Super+Z) while the undo toast shows (UndoToast.vue): the key is "z" in the current
 * layout or sits where Z is. Shift+Ctrl+Z (redo) is left alone.
 * @param {{ char: string, keycode: number, ctrl: boolean, shift: boolean, visible: boolean }} key
 */
export function undoShortcut({ char, keycode, ctrl, shift, visible }) {
  if (!visible || !ctrl || shift) return false;
  return String(char).toLowerCase() === "z" || keycode === Z_KEYCODE;
}

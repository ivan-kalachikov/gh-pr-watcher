// Keeping the focused row in view while the undo toast floats over the bottom of the list. Pure:
// no gi:// imports, so Vitest covers it.

/** Room under the toast between it and the row above it. */
export const TOAST_GAP = 6;

/**
 * The bottom padding the list needs while the toast shows, so its last row can scroll above the
 * toast: the toast's height, its bottom margin and a small gap; 0 while it is hidden.
 * @param {{ visible: boolean, height: number, margin: number }} toast
 */
export const toastRoom = ({ visible, height, margin }) => (visible ? Math.ceil(height + margin + TOAST_GAP) : 0);

/**
 * Where to scroll so the row between `top` and `bottom` (in list coordinates) shows whole: below
 * the top fade, and above the bottom fade or whatever covers the bottom of the view (the toast).
 * animationUtils.ensureActorVisibleInScrollView, with `cover` added.
 * @param {{ value: number, pageSize: number, upper: number, top: number, bottom: number, fade: number, cover?: number }} view
 * @returns {number | null} the new scroll value, or null when the row already shows
 */
export function scrollToShow({ value, pageSize, upper, top, bottom, fade, cover = 0 }) {
  const below = Math.max(fade, cover);
  let next;
  if (top < value + fade) next = top - fade;
  else if (bottom > value + pageSize - below) next = bottom + below - pageSize;
  else return null;
  next = Math.max(0, Math.min(next, upper - pageSize));
  return next === value ? null : next;
}

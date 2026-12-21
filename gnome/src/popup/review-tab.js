// The «На ревью» tab body. The header counter, the search matches, the status line and the review
// sort picker already come from model.js; this body is the place for the review list (ReviewTab.vue).
// Until it lands the tab shows an empty list.
import Clutter from "gi://Clutter";
import St from "gi://St";

/**
 * A tab body of the menu (see menu.js `MenuTab`).
 * @param {import("./menu.js").TabContext} _ctx
 */
export function createReviewTab(_ctx) {
  const actor = new St.BoxLayout({ style_class: "gh-pr-watcher-rows", orientation: Clutter.Orientation.VERTICAL, x_expand: true });
  return {
    actor,
    update(_model) {
      return undefined;
    },
    items: () => [],
    destroy: () => actor.destroy(),
  };
}

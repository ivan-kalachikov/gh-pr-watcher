// «Скрыто · Отменить» (UndoToast.vue): a small pill over the bottom edge of the list, in the
// shell's own tooltip/OSD look. One undo at a time; it goes after 5 s, and the countdown stops
// while the pointer or the keyboard focus is on it. Ctrl+Z is handled by the menu (menu.js).
import Atk from "gi://Atk";
import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import St from "gi://St";
import { t } from "../../../lib/i18n.js";
import { undoToast } from "./review-actions.js";

const FADE_MS = 150;
const SLIDE_PX = 8;

/** GLib timers for the toast state (removed on destroy). */
const glibTimers = {
  set: (fn, ms) =>
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      fn();
      return GLib.SOURCE_REMOVE;
    }),
  clear: (id) => GLib.source_remove(id),
  now: () => GLib.get_monotonic_time() / 1000,
};

export class UndoToast {
  /**
   * @param {import("./widgets.js").IconSet} icons
   * @param {import("./widgets.js").Tooltips} tooltips
   * @param {{ onFocusLost: () => void, onVisible: (visible: boolean) => void }} options onFocusLost: the
   *   toast goes while its button has the focus; onVisible: it shows or goes (the list makes room)
   */
  constructor(icons, tooltips, { onFocusLost, onVisible }) {
    this._onFocusLost = onFocusLost;
    this._onVisible = onVisible;
    this._destroyed = false;
    this.state = undoToast({ timers: glibTimers, onChange: () => this._sync() });

    this._text = new St.Label({ style_class: "gh-pr-watcher-toast-text", y_align: Clutter.ActorAlign.CENTER });
    this._text.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    const sep = new St.Label({ text: "·", style_class: "gh-pr-watcher-toast-sep", y_align: Clutter.ActorAlign.CENTER });

    this._undoLabel = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
    const undoBox = new St.BoxLayout({ style_class: "gh-pr-watcher-toast-undo-box" });
    undoBox.add_child(icons.icon("undo", "gh-pr-watcher-toast-icon"));
    undoBox.add_child(this._undoLabel);
    this._undo = new St.Button({ style_class: "button flat gh-pr-watcher-toast-undo", can_focus: false, child: undoBox });
    this._undo.connect("clicked", () => this.state.undo());
    tooltips.attach(this._undo, () => "Ctrl+Z");
    this._undo.connect("key-focus-in", () => this._syncPause());
    this._undo.connect("key-focus-out", () => this._syncPause());

    this.actor = new St.BoxLayout({
      style_class: "gh-pr-watcher-toast",
      reactive: true,
      track_hover: true,
      visible: false,
      opacity: 0,
      x_align: Clutter.ActorAlign.CENTER,
      y_align: Clutter.ActorAlign.END,
      // Over the list in the menu's BinLayout, which aligns only children that expand.
      x_expand: true,
      y_expand: true,
    });
    this.actor.accessible_role = Atk.Role.STATUSBAR;
    for (const child of [this._text, sep, this._undo]) this.actor.add_child(child);
    this.actor.connect("notify::hover", () => this._syncPause());
    this.actor.connect("destroy", () => {
      this._destroyed = true;
      this.state.destroy();
    });
  }

  /** The height the toast covers at the bottom of the list (its own and its bottom margin). */
  get cover() {
    const [, height] = this.actor.get_preferred_height(-1);
    return { height, margin: this.actor.margin_bottom };
  }

  /** The undo button, for the menu's focus chain. */
  get button() {
    return this._undo;
  }

  /** The countdown stops while the pointer or the focus is on the toast. */
  _syncPause() {
    if (this._destroyed) return;
    if (this.actor.hover || this._undo.has_key_focus()) this.state.pause();
    else this.state.resume();
  }

  _sync() {
    if (this._destroyed) return;
    const { visible, text } = this.state;
    this.actor.remove_all_transitions();
    if (visible) {
      this._text.text = text;
      this._undoLabel.text = t("undoToast.undo");
      this._undo.accessible_name = `${t("undoToast.undo")} (Ctrl+Z)`;
      this._undo.can_focus = true;
      this.actor.show();
      this.actor.translation_y = this.actor.opacity === 255 ? 0 : SLIDE_PX;
      this.actor.ease({ opacity: 255, translation_y: 0, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
      this._onVisible(true);
      return;
    }
    // The faded-out «Отменить» must not stay a tab stop.
    const hadFocus = this._undo.has_key_focus();
    this._undo.can_focus = false;
    if (hadFocus) this._onFocusLost();
    this._onVisible(false);
    this.actor.ease({
      opacity: 0,
      translation_y: SLIDE_PX,
      duration: FADE_MS,
      mode: Clutter.AnimationMode.EASE_OUT_QUAD,
      onStopped: (finished) => {
        if (finished && !this._destroyed && !this.state.visible) this.actor.hide();
      },
    });
  }
}

// The line under the search (StatusLine.vue): when the open tab was checked, by whom and how often
// (the API remaining in the tooltip) with the sort picker on the right; or the error with a link
// to the settings page that fixes it.
import Clutter from "gi://Clutter";
import Pango from "gi://Pango";
import St from "gi://St";
import { t } from "../../../lib/i18n.js";

export class StatusLine {
  /**
   * @param {import("./widgets.js").IconSet} icons
   * @param {import("./widgets.js").Tooltips} tooltips
   * @param {import("./widgets.js").SortPicker} sort
   * @param {{ onSettings: (section: string | null) => void }} actions
   */
  constructor(icons, tooltips, sort, actions) {
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-status", x_expand: true, visible: false });

    this._text = new St.Label({
      style_class: "gh-pr-watcher-status-text",
      x_expand: true,
      y_align: Clutter.ActorAlign.CENTER,
      reactive: true,
      track_hover: true,
    });
    this._text.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    tooltips.attach(this._text, () => this._title);
    this._title = "";

    this._warn = icons.icon("warn", "gh-pr-watcher-status-icon");
    this._warn.y_align = Clutter.ActorAlign.START;
    this._error = new St.Label({ style_class: "gh-pr-watcher-status-error-text", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
    this._error.clutter_text.line_wrap = true;
    this._error.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    this._link = new St.Button({ style_class: "button flat gh-pr-watcher-link", can_focus: true, y_align: Clutter.ActorAlign.CENTER });
    this._section = null;
    this._link.connect("clicked", () => actions.onSettings(this._section));

    for (const child of [this._warn, this._error, this._text, this._link, sort.button]) this.actor.add_child(child);
  }

  /** @param {ReturnType<typeof import("./model.js").menuModel>} model */
  update(model) {
    this.actor.visible = Boolean(model.loaded);
    if (!model.loaded) return;
    const { error, text, title } = model.status;
    const failed = Boolean(error);
    if (failed) this.actor.add_style_class_name("gh-pr-watcher-status-failed");
    else this.actor.remove_style_class_name("gh-pr-watcher-status-failed");
    this._warn.visible = failed;
    this._error.visible = failed;
    this._text.visible = !failed;
    this._link.visible = failed && error.settingsLink;
    if (failed) {
      this._error.text = `${error.message}.`;
      this._section = error.section;
      this._link.label = t("links.openSettings");
      this._title = "";
    } else {
      this._text.text = text;
      this._title = title;
    }
  }
}

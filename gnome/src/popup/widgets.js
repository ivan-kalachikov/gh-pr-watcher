// Small St building blocks of the drop-down menu: icons, icon buttons, pills, status icons,
// hover tooltips, a label clamped to a few lines, and the sort picker.
import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import Pango from "gi://Pango";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { t } from "../../../lib/i18n.js";
import { sortLabel } from "./model.js";

const COPY_NOTE_MS = 1500;

/** Icons shipped with the extension (filled shapes: St recolours only fills of symbolic icons). */
const BUNDLED = {
  pr: "gh-pr-watcher-symbolic.svg",
  comment: "gh-pr-watcher-comment-symbolic.svg",
  check: "gh-pr-watcher-approval-symbolic.svg",
  eye: "gh-pr-watcher-review-symbolic.svg",
  x: "gh-pr-watcher-x-symbolic.svg",
  checkAll: "gh-pr-watcher-check-all-symbolic.svg",
  claude: "gh-pr-watcher-claude-symbolic.svg",
};

/** Icons from the icon theme, so they match the rest of the shell. */
const THEMED = {
  refresh: "view-refresh-symbolic",
  settings: "emblem-system-symbolic",
  search: "edit-find-symbolic",
  clear: "edit-clear-symbolic",
  link: "insert-link-symbolic",
  warn: "dialog-warning-symbolic",
  down: "pan-down-symbolic",
  up: "pan-up-symbolic",
  end: "pan-end-symbolic",
  selected: "object-select-symbolic",
  eyeOff: "view-conceal-symbolic",
  undo: "edit-undo-symbolic",
};

/** Resolves the icon names above to Gio icons; one instance per menu. */
export class IconSet {
  constructor(iconsDir) {
    this._dir = iconsDir;
    this._cache = new Map();
  }

  /** @param {keyof typeof BUNDLED | keyof typeof THEMED} name */
  gicon(name) {
    let icon = this._cache.get(name);
    if (!icon) {
      icon = BUNDLED[name]
        ? Gio.FileIcon.new(Gio.File.new_for_path(GLib.build_filenamev([this._dir, BUNDLED[name]])))
        : Gio.ThemedIcon.new(THEMED[name] ?? name);
      this._cache.set(name, icon);
    }
    return icon;
  }

  icon(name, styleClass = "gh-pr-watcher-icon") {
    return new St.Icon({ gicon: this.gicon(name), style_class: styleClass });
  }
}

const MODIFIERS =
  Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.META_MASK;

/** True when Ctrl, Alt or Super is held in the event (Shift and the locks do not count). */
export const hasModifiers = (event) => Boolean(event && event.get_state() & MODIFIERS);

/** True when Ctrl (or Super, the Mac habit) is held in the event. */
export const isCtrl = (event) =>
  Boolean(event && event.get_state() & (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.SUPER_MASK));

/**
 * One tooltip for the whole menu (St has none): shown under the hovered widget after a short
 * delay, or right away on keyboard focus for icon-only buttons.
 */
export class Tooltips {
  constructor() {
    this._label = new St.Label({ style_class: "dash-label gh-pr-watcher-tip", visible: false, reactive: false });
    this._label.clutter_text.line_wrap = true;
    this._label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    Main.uiGroup.add_child(this._label);
    this._timer = 0;
    this._owner = null;
  }

  /**
   * @param {St.Widget} actor a reactive widget with track_hover
   * @param {() => string} text read when the tooltip shows; empty means no tooltip
   * @param {{ focus?: boolean }} [options] focus: also show while the widget has keyboard focus
   */
  attach(actor, text, { focus = false } = {}) {
    actor._ghTip = text;
    actor.connect("notify::hover", () => (actor.hover ? this._schedule(actor, 500) : this._leave(actor)));
    if (focus) {
      actor.connect("key-focus-in", () => this._schedule(actor, 0));
      actor.connect("key-focus-out", () => this._leave(actor));
    }
    actor.connect("destroy", () => this._leave(actor));
  }

  /** Shows `text` for `actor` now (feedback such as "Link copied"). */
  flash(actor, text) {
    this._clearTimer();
    this._owner = actor;
    this._show(actor, text);
  }

  hide() {
    this._clearTimer();
    this._owner = null;
    this._label?.hide();
  }

  /** Widgets destroyed after this (the menu's own) only reach the guards below. */
  destroy() {
    this._clearTimer();
    this._owner = null;
    this._label.destroy();
    this._label = null;
  }

  _schedule(actor, delay) {
    if (!this._label) return;
    this._clearTimer();
    this._owner = actor;
    if (this._label.visible) delay = 0; // moving between widgets keeps the tooltip going
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
      this._timer = 0;
      if (this._owner === actor && actor.mapped) this._show(actor, actor._ghTip?.() ?? "");
      return GLib.SOURCE_REMOVE;
    });
  }

  _leave(actor) {
    if (this._owner !== actor) return;
    this.hide();
  }

  _clearTimer() {
    if (this._timer) GLib.source_remove(this._timer);
    this._timer = 0;
  }

  _show(actor, text) {
    if (!this._label || !text) {
      this._label?.hide();
      return;
    }
    this._label.text = text;
    this._label.show();
    Main.uiGroup.set_child_above_sibling(this._label, null);
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    const [, tipWidth] = this._label.get_preferred_width(-1);
    const [, tipHeight] = this._label.get_preferred_height(tipWidth);
    const monitor = Main.layoutManager.findMonitorForActor(actor) ?? { x: 0, y: 0, width: global.stage.width, height: global.stage.height };
    const left = Math.min(Math.max(monitor.x + 4, Math.round(x + width / 2 - tipWidth / 2)), monitor.x + monitor.width - tipWidth - 4);
    const below = Math.round(y + height + 6);
    const top = below + tipHeight > monitor.y + monitor.height ? Math.round(y - tipHeight - 6) : below;
    this._label.set_position(left, top);
  }
}

/** A label that wraps to at most `lines` lines and ends with "…" (the title's -webkit-line-clamp). */
export const ClampedLabel = GObject.registerClass(
  { GTypeName: "GhPrWatcherClampedLabel" },
  class ClampedLabel extends St.Label {
    _init(params = {}, lines = 2) {
      super._init(params);
      this._lines = lines;
      const text = this.clutter_text;
      text.line_wrap = true;
      text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
      text.ellipsize = Pango.EllipsizeMode.END;
    }

    vfunc_get_preferred_height(forWidth) {
      const [min, natural] = super.vfunc_get_preferred_height(forWidth);
      const [, oneLine] = super.vfunc_get_preferred_height(-1);
      const cap = oneLine * this._lines;
      return [Math.min(min, cap), Math.min(natural, cap)];
    }
  },
);

/**
 * A vertical box that asks for its natural height as its minimum. A scrolled St viewport lays its
 * content out at the content's minimum height, which squeezes rows with wrapping or ellipsized
 * labels; wrapped in this box every row gets its natural height and the list scrolls instead.
 */
export const NaturalBox = GObject.registerClass(
  { GTypeName: "GhPrWatcherNaturalBox" },
  class NaturalBox extends St.BoxLayout {
    vfunc_get_preferred_height(forWidth) {
      const [, natural] = super.vfunc_get_preferred_height(forWidth);
      return [natural, natural];
    }
  },
);

/** A round flat button with an icon; `label` is its accessible name and tooltip. */
export function iconButton(icons, name, { styleClass = "", tooltips = null, label = () => "" } = {}) {
  const button = new St.Button({
    style_class: `icon-button flat gh-pr-watcher-icon-button ${styleClass}`.trim(),
    can_focus: true,
    child: icons.icon(name),
    y_align: Clutter.ActorAlign.CENTER,
  });
  tooltips?.attach(button, label, { focus: true });
  return button;
}

/**
 * The "copy link" row action (CopyLinkButton.vue): the icon turns into a check and a tooltip says
 * "Link copied" (or "Could not copy") for a moment.
 */
export class CopyLinkButton {
  /**
   * @param {IconSet} icons
   * @param {Tooltips} tooltips
   * @param {() => Promise<boolean>} copy
   */
  constructor(icons, tooltips, copy) {
    this._icons = icons;
    this._tooltips = tooltips;
    this._copy = copy;
    this._note = "";
    this._timer = 0;
    this._destroyed = false;
    this.button = iconButton(icons, "link", { styleClass: "gh-pr-watcher-act", tooltips, label: () => this._note || t("links.copyLink") });
    this.button.connect("clicked", () => void this._onClicked());
    this.button.connect("destroy", () => {
      this._destroyed = true;
      if (this._timer) GLib.source_remove(this._timer);
      this._timer = 0;
    });
  }

  async _onClicked() {
    const ok = await this._copy();
    if (this._destroyed) return;
    this._note = ok ? t("links.linkCopied") : t("links.copyFailed");
    this.button.child.gicon = this._icons.gicon(ok ? "check" : "link");
    if (ok) this.button.add_style_class_name("gh-pr-watcher-act-done");
    this._tooltips.flash(this.button, this._note);
    if (this._timer) GLib.source_remove(this._timer);
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, COPY_NOTE_MS, () => {
      this._timer = 0;
      this._note = "";
      this.button.child.gicon = this._icons.gicon("link");
      this.button.remove_style_class_name("gh-pr-watcher-act-done");
      this._tooltips.hide();
      return GLib.SOURCE_REMOVE;
    });
  }
}

/** Unread pills (UnreadPills.vue) in `box`, rebuilt only when they change. */
const PILL_ICONS = { comment: "comment", approve: "check", changes: "x" };

export function setPills(box, icons, tooltips, pills) {
  const signature = pills.map((p) => `${p.kind}:${p.count}:${p.title}`).join("|");
  if (box._ghPills === signature) return;
  box._ghPills = signature;
  box.destroy_all_children();
  for (const pill of pills)
    box.add_child(
      pillWidget(icons, tooltips, PILL_ICONS[pill.kind] ?? "comment", `gh-pr-watcher-pill-${pill.kind}`, pill.count, pill.title),
    );
  box.visible = pills.length > 0;
}

/** A pill: icon (or a CI dot when icon is null) and a number. */
export function pillWidget(icons, tooltips, icon, styleClass, count, title) {
  const pill = new St.BoxLayout({
    style_class: `gh-pr-watcher-pill ${styleClass}`,
    reactive: true,
    track_hover: true,
    y_align: Clutter.ActorAlign.CENTER,
  });
  pill.add_child(
    icon
      ? icons.icon(icon, "gh-pr-watcher-pill-icon")
      : new St.Widget({ style_class: "gh-pr-watcher-pill-dot", y_align: Clutter.ActorAlign.CENTER }),
  );
  pill.add_child(new St.Label({ text: String(count), y_align: Clutter.ActorAlign.CENTER }));
  pill.accessible_name = `${title}: ${count}`;
  tooltips.attach(pill, () => title);
  return pill;
}

/**
 * A review or CI status icon (StatusIcon.vue): an icon in the status colour, or a dot for CI
 * with a ring while the CI result is unread.
 */
export class StatusIcon {
  constructor(icons, tooltips) {
    this._icons = icons;
    this.actor = new St.Bin({ style_class: "gh-pr-watcher-st", reactive: true, track_hover: true, y_align: Clutter.ActorAlign.START });
    this._status = null;
    tooltips.attach(this.actor, () => this._status?.title ?? "");
  }

  /** @param {{ color: string, icon: string, title: string, fresh?: boolean } | null} status */
  update(status) {
    this._status = status;
    this.actor.visible = Boolean(status);
    if (!status) return;
    const signature = `${status.icon}:${status.color}:${Boolean(status.fresh)}`;
    if (this._signature === signature) return;
    this._signature = signature;
    this.actor.style_class = `gh-pr-watcher-st gh-pr-watcher-st-${status.color}${status.fresh ? " gh-pr-watcher-st-fresh" : ""}`;
    this.actor.child =
      status.icon === "dot"
        ? new St.Widget({ style_class: "gh-pr-watcher-st-dot", x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER })
        : this._icons.icon(status.icon, "gh-pr-watcher-st-icon");
    this.actor.accessible_name = status.title;
  }
}

/**
 * The sort picker (SortPicker.vue): a compact button with the chosen sort in the status line, and
 * a list of the sorts that unfolds right under the line, like a GNOME submenu. Keyboard: Enter or
 * Space opens it, ↑/↓ move, Enter picks, Esc (in menu.js) closes it.
 */
export class SortPicker {
  /**
   * @param {IconSet} icons
   * @param {{ onPick: (id: string) => void, title: () => string }} options
   */
  constructor(icons, { onPick, title }) {
    this._icons = icons;
    this._onPick = onPick;
    this._title = title;
    this._sorts = [];
    this._current = null;

    this._label = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
    this._chevron = icons.icon("down", "gh-pr-watcher-sort-chevron");
    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-sort-box" });
    box.add_child(this._label);
    box.add_child(this._chevron);
    this.button = new St.Button({
      style_class: "button flat gh-pr-watcher-sort",
      can_focus: true,
      child: box,
      y_align: Clutter.ActorAlign.CENTER,
      x_align: Clutter.ActorAlign.END,
    });
    this.button.connect("clicked", () => this.toggle());

    this.list = new St.BoxLayout({
      style_class: "gh-pr-watcher-sort-list",
      orientation: Clutter.Orientation.VERTICAL,
      x_align: Clutter.ActorAlign.END,
      visible: false,
    });
    this.list.connect("key-press-event", (_actor, event) => this._onListKey(event));
  }

  get isOpen() {
    return this.list.visible;
  }

  /** @param {[string, string][]} sorts @param {string} current @param {boolean} shown */
  update(sorts, current, shown) {
    this.button.visible = shown;
    if (!shown) this.close(false);
    const signature = JSON.stringify([sorts, current]);
    this.button.accessible_name = `${this._title()}: ${sortLabel(sorts, current)}`;
    if (signature === this._signature) return;
    this._signature = signature;
    this._sorts = sorts;
    this._current = current;
    this._label.text = sortLabel(sorts, current);
    this.list.destroy_all_children();
    for (const [id, text] of sorts) {
      const row = new St.BoxLayout({ style_class: "gh-pr-watcher-sort-row", x_expand: true });
      const mark = this._icons.icon("selected", "gh-pr-watcher-sort-mark");
      mark.opacity = id === current ? 255 : 0;
      row.add_child(mark);
      row.add_child(new St.Label({ text, y_align: Clutter.ActorAlign.CENTER, x_expand: true }));
      const item = new St.Button({ style_class: "button flat gh-pr-watcher-sort-item", can_focus: true, child: row, x_expand: true });
      item._ghSort = id;
      item.accessible_name = text;
      item.connect("clicked", () => {
        this.close(true);
        if (id !== this._current) this._onPick(id);
      });
      this.list.add_child(item);
    }
  }

  toggle() {
    if (this.isOpen) this.close(true);
    else this.open();
  }

  open() {
    if (!this.button.visible) return;
    this.list.show();
    this._chevron.gicon = this._icons.gicon("up");
    this.button.add_style_pseudo_class("checked");
    const items = this.list.get_children();
    (items.find((item) => item._ghSort === this._current) ?? items[0])?.grab_key_focus();
  }

  /** @param {boolean} refocus give the focus back to the button when it was in the list */
  close(refocus) {
    if (!this.isOpen) return;
    const focus = global.stage.get_key_focus();
    const hadFocus = focus && this.list.contains(focus);
    this.list.hide();
    this._chevron.gicon = this._icons.gicon("down");
    this.button.remove_style_pseudo_class("checked");
    if (refocus && hadFocus) this.button.grab_key_focus();
  }

  _onListKey(event) {
    const symbol = event.get_key_symbol();
    const items = this.list.get_children();
    const at = items.indexOf(global.stage.get_key_focus());
    let next = null;
    if (symbol === Clutter.KEY_Up) next = Math.max(0, at - 1);
    else if (symbol === Clutter.KEY_Down) next = Math.min(items.length - 1, at + 1);
    else if (symbol === Clutter.KEY_Home) next = 0;
    else if (symbol === Clutter.KEY_End) next = items.length - 1;
    else if (symbol === Clutter.KEY_Tab || symbol === Clutter.KEY_ISO_Left_Tab) {
      this.close(true);
      return Clutter.EVENT_STOP;
    }
    if (next === null || next < 0) return Clutter.EVENT_PROPAGATE;
    items[next].grab_key_focus();
    return Clutter.EVENT_STOP;
  }
}

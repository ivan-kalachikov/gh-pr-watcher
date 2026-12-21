// The panel button: the extension icon, a red "!" on errors, and up to three counters.
import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import { PANEL_KINDS, panelItems } from "./counters.js";
import { t } from "../../lib/i18n.js";

const ALERT = "gh-pr-watcher-alert";
const COUNTER_ICONS = {
  comments: "gh-pr-watcher-comment-symbolic.svg",
  approvals: "gh-pr-watcher-approval-symbolic.svg",
  reviews: "gh-pr-watcher-review-symbolic.svg",
};

const fileIcon = (iconsDir, name) => Gio.FileIcon.new(Gio.File.new_for_path(GLib.build_filenamev([iconsDir, name])));

export const PrIndicator = GObject.registerClass(
  { GTypeName: "GhPrWatcherIndicator" },
  class PrIndicator extends PanelMenu.Button {
    /**
     * @param {{ iconsDir: string, gicon: Gio.Icon, onRefresh: () => void, onSettings: () => void }} options
     */
    _init({ iconsDir, gicon, onRefresh, onSettings }) {
      super._init(0.5, "GitHub PR Watcher", false);

      this._box = new St.BoxLayout({ style_class: "gh-pr-watcher-box", y_align: Clutter.ActorAlign.CENTER });
      const main = new St.BoxLayout({ style_class: "gh-pr-watcher-main", y_align: Clutter.ActorAlign.CENTER });
      this._icon = new St.Icon({ gicon, style_class: "system-status-icon gh-pr-watcher-icon" });
      this._mark = new St.Label({ text: "!", style_class: "gh-pr-watcher-mark", y_align: Clutter.ActorAlign.CENTER, visible: false });
      main.add_child(this._icon);
      main.add_child(this._mark);
      this._box.add_child(main);

      /** kind → { box, label } */
      this._counters = {};
      for (const kind of PANEL_KINDS) {
        const box = new St.BoxLayout({ style_class: "gh-pr-watcher-counter", y_align: Clutter.ActorAlign.CENTER, visible: false });
        box.add_child(new St.Icon({ gicon: fileIcon(iconsDir, COUNTER_ICONS[kind]), style_class: "gh-pr-watcher-counter-icon" }));
        const label = new St.Label({ style_class: "gh-pr-watcher-count", y_align: Clutter.ActorAlign.CENTER });
        box.add_child(label);
        this._box.add_child(box);
        this._counters[kind] = { box, label };
      }
      this.add_child(this._box);

      // Panel buttons have no tooltip of their own: a label under the button while hovered.
      this._tooltip = new St.Label({ style_class: "dash-label gh-pr-watcher-tooltip", visible: false });
      Main.uiGroup.add_child(this._tooltip);
      this.connect("notify::hover", () => this._syncTooltip());
      this.menu.connect("open-state-changed", () => this._syncTooltip());

      // Placeholder menu until the full popup lands: the status and two actions.
      this._status = new PopupMenu.PopupMenuItem("", { reactive: false });
      this.menu.addMenuItem(this._status);
      this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
      this._refreshItem = this.menu.addAction("", () => onRefresh());
      this._settingsItem = this.menu.addAction("", () => onSettings());

      this._title = "GitHub PR Watcher";
      this._syncTexts();
    }

    /**
     * @param {{ comments: number, approvals: number, reviews: number, alert: boolean }} counters
     * @param {object} settings stored settings (defaults applied inside)
     * @param {{ text: string, color: string, title: string }} badge from the core (badgeFor)
     */
    update(counters, settings, badge) {
      const error = badge.text === "!";
      this._mark.visible = error;
      if (error || counters.alert) this._box.add_style_class_name(ALERT);
      else this._box.remove_style_class_name(ALERT);

      const shown = new Map(panelItems(counters, settings).map((item) => [item.kind, item.text]));
      for (const kind of PANEL_KINDS) {
        const { box, label } = this._counters[kind];
        box.visible = shown.has(kind);
        label.text = shown.get(kind) ?? "";
      }

      this._title = badge.title || "GitHub PR Watcher";
      this.accessible_name = this._title;
      this._syncTexts();
    }

    _syncTexts() {
      this._tooltip.text = this._title;
      this._status.label.text = this._title;
      this._refreshItem.label.text = t("toolbar.refresh");
      this._settingsItem.label.text = t("toolbar.settings");
    }

    _syncTooltip() {
      if (!this._tooltip) return; // the menu closes while the button is being destroyed
      if (!this.hover || this.menu.isOpen) {
        this._tooltip.hide();
        return;
      }
      this._tooltip.show();
      const [x, y] = this.get_transformed_position();
      const [width, height] = this.get_transformed_size();
      const [, natural] = this._tooltip.get_preferred_width(-1);
      const monitor = Main.layoutManager.findMonitorForActor(this);
      const left = monitor ? monitor.x : 0;
      const right = monitor ? monitor.x + monitor.width : global.stage.width;
      const tipX = Math.min(Math.max(left, Math.round(x + width / 2 - natural / 2)), right - natural);
      this._tooltip.set_position(tipX, Math.round(y + height + 4));
    }

    _onDestroy() {
      this._tooltip?.destroy();
      this._tooltip = null;
      super._onDestroy();
    }
  },
);

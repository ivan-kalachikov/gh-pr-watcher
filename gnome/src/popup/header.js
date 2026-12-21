// The menu header (App.vue's bar and PopupTabs.vue): two tabs with counters on the left; mark all
// read, check now (a spinner while it runs) and settings on the right.
import Atk from "gi://Atk";
import Clutter from "gi://Clutter";
import St from "gi://St";
import { Spinner } from "resource:///org/gnome/shell/ui/animation.js";
import { TABS } from "../../../lib/popup-ui.js";
import { t } from "../../../lib/i18n.js";
import { iconButton } from "./widgets.js";

const TAB_LABELS = { mine: "tabs.mine", review: "tabs.review" };

export class Header {
  /**
   * @param {import("./widgets.js").IconSet} icons
   * @param {import("./widgets.js").Tooltips} tooltips
   * @param {{ onTab: (tab: string) => void, onMarkAll: () => void, onRefresh: () => void, onSettings: () => void }} actions
   */
  constructor(icons, tooltips, actions) {
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-header", x_expand: true });

    this._tabBox = new St.BoxLayout({ style_class: "gh-pr-watcher-tabs", y_align: Clutter.ActorAlign.CENTER });
    this._tabBox.accessible_role = Atk.Role.PAGE_TAB_LIST;
    this.actor.add_child(this._tabBox);
    /** @type {Record<string, { button: St.Button, label: St.Label, count: St.Label, counter: any }>} */
    this.tabs = {};
    for (const tab of TABS) {
      const label = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
      const count = new St.Label({
        style_class: "gh-pr-watcher-tab-count",
        y_align: Clutter.ActorAlign.CENTER,
        visible: false,
        reactive: true,
        track_hover: true,
      });
      const box = new St.BoxLayout({ style_class: "gh-pr-watcher-tab-box" });
      box.add_child(label);
      box.add_child(count);
      const button = new St.Button({ style_class: "button flat gh-pr-watcher-tab", can_focus: true, child: box });
      button.accessible_role = Atk.Role.PAGE_TAB;
      button._ghTab = tab;
      button.connect("clicked", () => actions.onTab(tab));
      this._tabBox.add_child(button);
      const entry = { button, label, count, counter: null };
      tooltips.attach(count, () => entry.counter?.title ?? "");
      this.tabs[tab] = entry;
    }

    this.actor.add_child(new St.Widget({ x_expand: true }));

    const buttons = new St.BoxLayout({ style_class: "gh-pr-watcher-actions", y_align: Clutter.ActorAlign.CENTER });
    this.markAll = iconButton(icons, "checkAll", { tooltips, label: () => t("toolbar.markAllRead") });
    this.markAll.connect("clicked", () => actions.onMarkAll());

    this._refreshIcon = icons.icon("refresh");
    this._spinner = new Spinner(16, { hideOnStop: true });
    const refreshBox = new St.Widget({ layout_manager: new Clutter.BinLayout() });
    refreshBox.add_child(this._refreshIcon);
    refreshBox.add_child(this._spinner);
    this.refresh = iconButton(icons, "refresh", { tooltips, label: () => t("toolbar.refresh") });
    this.refresh.child = refreshBox;
    this.refresh.connect("clicked", () => actions.onRefresh());

    this.settings = iconButton(icons, "settings", { tooltips, label: () => t("toolbar.settings") });
    this.settings.connect("clicked", () => actions.onSettings());

    for (const button of [this.markAll, this.refresh, this.settings]) buttons.add_child(button);
    this.actor.add_child(buttons);
    this._refreshing = false;
  }

  /** @param {ReturnType<typeof import("./model.js").menuModel>} model */
  update(model) {
    for (const tab of TABS) {
      const { button, label, count } = this.tabs[tab];
      const selected = model.tab === tab;
      label.text = t(TAB_LABELS[tab]);
      button.checked = selected;
      // A roving focus stop, as in a tab list: Tab reaches only the open tab, ←/→ switch.
      button.can_focus = selected;
      if (selected) button.add_accessible_state(Atk.StateType.SELECTED);
      else button.remove_accessible_state(Atk.StateType.SELECTED);
      const counter = model.loaded ? model.counters[tab] : null;
      this.tabs[tab].counter = counter;
      count.visible = Boolean(counter);
      count.text = counter?.text ?? "";
      if (counter?.accent) count.add_style_class_name("gh-pr-watcher-tab-count-accent");
      else count.remove_style_class_name("gh-pr-watcher-tab-count-accent");
      button.accessible_name = counter ? `${label.text} (${counter.text})` : label.text;
    }
    this.markAll.visible = Boolean(model.loaded && model.markAllShown);
    this.markAll.accessible_name = t("toolbar.markAllRead");
    this.refresh.accessible_name = t("toolbar.refresh");
    this.settings.accessible_name = t("toolbar.settings");
  }

  /** The refresh button turns into a spinner while a check runs and ignores clicks. */
  setRefreshing(refreshing) {
    if (this._refreshing === refreshing) return;
    this._refreshing = refreshing;
    this.refresh.reactive = !refreshing;
    this._refreshIcon.visible = !refreshing;
    if (refreshing) this._spinner.play();
    else this._spinner.stop();
  }

  /** The tab button of `tab`; null for an unknown one. */
  tabButton(tab) {
    return this.tabs[tab]?.button ?? null;
  }

  /** The tab whose button is `actor`, or null. */
  tabOf(actor) {
    return actor?._ghTab ?? null;
  }
}

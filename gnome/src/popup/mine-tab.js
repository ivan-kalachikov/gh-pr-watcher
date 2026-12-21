// The «Мои PR» list (MineTab.vue, RepoGroup.vue, MinePr.vue, EmptyState.vue) as St widgets. Rows
// are keyed (rows.js) and updated in place, so a storage change keeps focus, hover and scroll.
import Atk from "gi://Atk";
import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import St from "gi://St";
import { t } from "../../../lib/i18n.js";
import { readCollapsed, saveCollapsed } from "../../../lib/popup-ui.js";
import { ownClaudeLink } from "../../../lib/review-view.js";
import { groupArrow } from "./keys.js";
import { EmptyRow, KeyedList } from "./keyed-list.js";
import { mineRows } from "./rows.js";
import { ClampedLabel, CopyLinkButton, StatusIcon, iconButton, isCtrl, pillWidget, setPills } from "./widgets.js";

/**
 * What the rows ask the menu to do.
 * @typedef {{
 *   toggleGroup: (repo: string, open: boolean) => void,
 *   open: (pr: any, active: boolean) => void,
 *   markRead: (pr: any) => void,
 *   copy: (pr: any) => Promise<boolean>,
 *   claude: (pr: any) => void,
 *   claudeShown: () => boolean,
 *   settings: (section: string | null) => void,
 *   clearSearch: () => void,
 * }} MineActions
 */

/** The markup-safe text of `s`. */
const escape = (s) => GLib.markup_escape_text(String(s), -1);

/** A repository header: chevron, owner / name, unread pills, failing CI and the PR count. */
class GroupRow {
  constructor(ctx) {
    this._ctx = ctx;
    this._chevron = ctx.icons.icon("down", "gh-pr-watcher-chevron");
    this._name = new St.Label({ style_class: "gh-pr-watcher-repo-name", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
    this._name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    this._pills = new St.BoxLayout({ style_class: "gh-pr-watcher-pills", y_align: Clutter.ActorAlign.CENTER });
    this._failing = new St.BoxLayout({ y_align: Clutter.ActorAlign.CENTER });
    this._count = new St.Label({
      style_class: "gh-pr-watcher-repo-count",
      y_align: Clutter.ActorAlign.CENTER,
      reactive: true,
      track_hover: true,
    });
    ctx.tooltips.attach(this._count, () => this._model?.count.title ?? "");

    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-repo-box", x_expand: true });
    for (const child of [this._chevron, this._name, this._pills, this._failing, this._count]) box.add_child(child);
    this.actor = new St.Button({ style_class: "button flat gh-pr-watcher-repo", can_focus: true, x_expand: true, child: box });
    this.actor.accessible_role = Atk.Role.TOGGLE_BUTTON;
    this.actor._ghRow = this;
    this.actor.connect("clicked", () => ctx.actions.toggleGroup(this._model.repo, !this._model.open));
    this._model = null;
  }

  get focusTarget() {
    return this.actor;
  }

  get repo() {
    return this._model.repo;
  }

  /** @param {import("./rows.js").GroupRow} model */
  update(model) {
    const previous = this._model;
    this._model = model;
    this.open = model.open;
    if (previous?.owner !== model.owner || previous?.name !== model.name) {
      this._name.clutter_text.set_markup(`<span alpha="65%">${escape(model.owner)} /</span> ${escape(model.name)}`);
    }
    this._chevron.gicon = this._ctx.icons.gicon(model.open ? "down" : "end");
    if (model.open) this.actor.add_accessible_state(Atk.StateType.EXPANDED);
    else this.actor.remove_accessible_state(Atk.StateType.EXPANDED);
    setPills(this._pills, this._ctx.icons, this._ctx.tooltips, model.pills);
    const failing = model.failing ? `${model.failing.count}:${model.failing.title}` : "";
    if (this._failingSignature !== failing) {
      this._failingSignature = failing;
      this._failing.destroy_all_children();
      if (model.failing) {
        this._failing.add_child(
          pillWidget(this._ctx.icons, this._ctx.tooltips, null, "gh-pr-watcher-pill-fail", model.failing.count, model.failing.title),
        );
      }
    }
    this._failing.visible = Boolean(model.failing);
    this._count.text = model.count.text;
    this.actor.accessible_name = `${model.repo}, ${model.count.title}: ${model.count.text}`;
  }
}

/** A PR row: state icon, title, meta and pills, row actions, review and CI status. */
class PrRow {
  constructor(ctx) {
    this._ctx = ctx;
    const { icons, tooltips, actions } = ctx;

    this._bar = new St.Widget({ style_class: "gh-pr-watcher-unread-bar", y_expand: true });
    this._state = icons.icon("pr", "gh-pr-watcher-state");
    this._state.y_align = Clutter.ActorAlign.START;
    this._title = new ClampedLabel({ style_class: "gh-pr-watcher-title", x_expand: true });
    this._meta = new St.Label({ style_class: "gh-pr-watcher-meta", y_align: Clutter.ActorAlign.CENTER });
    this._meta.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    this._pills = new St.BoxLayout({ style_class: "gh-pr-watcher-pills", y_align: Clutter.ActorAlign.CENTER });

    this._read = iconButton(icons, "check", { styleClass: "gh-pr-watcher-act", tooltips, label: () => t("links.markRead") });
    this._read.connect("clicked", () => actions.markRead(this._model.pr));
    this._copyLink = new CopyLinkButton(icons, tooltips, () => actions.copy(this._model.pr));
    this._copy = this._copyLink.button;
    this._claude = iconButton(icons, "claude", { styleClass: "gh-pr-watcher-act", tooltips, label: () => t("links.openInClaude") });
    this._claude.connect("clicked", () => actions.claude(this._model.pr));
    this._actions = new St.BoxLayout({ style_class: "gh-pr-watcher-row-actions", y_align: Clutter.ActorAlign.CENTER, opacity: 0 });
    for (const button of [this._read, this._copy, this._claude]) this._actions.add_child(button);

    const foot = new St.BoxLayout({ style_class: "gh-pr-watcher-foot" });
    foot.add_child(this._meta);
    foot.add_child(this._pills);
    foot.add_child(new St.Widget({ x_expand: true }));
    foot.add_child(this._actions);

    const main = new St.BoxLayout({ orientation: Clutter.Orientation.VERTICAL, x_expand: true, style_class: "gh-pr-watcher-pr-main" });
    main.add_child(this._title);
    main.add_child(foot);

    this._review = new StatusIcon(icons, tooltips);
    this._ci = new StatusIcon(icons, tooltips);
    const status = new St.BoxLayout({ style_class: "gh-pr-watcher-status-icons", y_align: Clutter.ActorAlign.START });
    status.add_child(this._review.actor);
    status.add_child(this._ci.actor);

    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-pr-box", x_expand: true });
    for (const child of [this._bar, this._state, main, status]) box.add_child(child);

    // The middle button opens in the background too (a link's auxclick in the Chrome popup).
    this.actor = new St.Button({
      style_class: "button flat gh-pr-watcher-pr",
      can_focus: true,
      x_expand: true,
      child: box,
      button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO,
    });
    this.actor.accessible_role = Atk.Role.LINK;
    this.actor._ghRow = this;
    this.actor.connect("clicked", (_button, mouseButton) => this._onClicked(mouseButton));
    this.actor.connect("notify::hover", () => this._syncActions());
    this._focusWithin = false;
    this._destroyed = false;
    this.actor.connect("destroy", () => (this._destroyed = true));
    this._model = null;
  }

  get focusTarget() {
    return this.actor;
  }

  /** The key of the group row above. */
  get group() {
    return this._model?.group ?? null;
  }

  /** The action buttons that are shown, left to right. */
  get buttons() {
    return [this._read, this._copy, this._claude].filter((b) => b.visible);
  }

  /** @param {import("./rows.js").PrRow} model */
  update(model) {
    this._model = model;
    const { pr } = model;
    if (this._title.text !== model.title) this._title.text = model.title;
    this._meta.text = model.meta;
    setPills(this._pills, this._ctx.icons, this._ctx.tooltips, model.pills);
    this._review.update(model.review);
    this._ci.update(model.ci);
    this._read.visible = model.unread;
    for (const [flag, name] of [
      [model.unread, "gh-pr-watcher-pr-unread"],
      [model.draft, "gh-pr-watcher-pr-draft"],
    ]) {
      if (flag) this.actor.add_style_class_name(name);
      else this.actor.remove_style_class_name(name);
    }
    this._read.accessible_name = t("links.markReadNumber", { number: pr.number });
    this._copy.accessible_name = t("links.copyLinkNumber", { number: pr.number });
    this._claude.accessible_name = t("links.openNumberInClaude", { number: pr.number });
    this._claude.visible = this._ctx.actions.claudeShown();
    this.actor.accessible_name = `${model.title}, ${model.meta}`;
    this.actor.accessible_description = t("links.openOnGithub");
  }

  /** The menu tells the row when the keyboard focus enters or leaves it. */
  setFocusWithin(within) {
    if (this._destroyed) return;
    this._focusWithin = within;
    this._syncActions();
  }

  /** Row actions show while the row is hovered or has the keyboard focus (CSS :hover/:focus-within). */
  _syncActions() {
    this._actions.opacity = this.actor.hover || this._focusWithin ? 255 : 0;
  }

  _onClicked(mouseButton) {
    const event = Clutter.get_current_event();
    // A click on a row action is that action's; the row stays put (the nested buttons share the press).
    const target = event ? global.stage.get_event_actor(event) : null;
    if (target && this._actions.contains(target)) return;
    const background = mouseButton === 2 || isCtrl(event);
    this._ctx.actions.open(this._model.pr, !background);
  }
}

/** "No open PRs: owner/a, owner/b" under the groups. */
class QuietRow {
  constructor() {
    this.actor = new St.Label({ style_class: "gh-pr-watcher-quiet", x_expand: true });
    this.actor.clutter_text.line_wrap = true;
    this.actor._ghRow = this;
  }

  get focusTarget() {
    return null;
  }

  /** @param {import("./rows.js").QuietRow} model */
  update(model) {
    const repos = model.repos.map((repo) => `<b>${escape(repo)}</b>`).join(", ");
    this.actor.clutter_text.set_markup(`${escape(model.label)} ${repos}`);
  }
}

const ROWS = { group: GroupRow, pr: PrRow, empty: EmptyRow, quiet: QuietRow };

/**
 * The «Мои PR» tab body for menu.js: the rows of the filtered view, collapsed repositories kept in
 * the ui storage (collapsedRepos), and ←/→ on rows.
 * @param {import("./menu.js").TabContext} ctx
 * @returns {import("./menu.js").MenuTab}
 */
export function createMineTab(ctx) {
  const collapsed = readCollapsed(ctx.ui);
  // Groups closed during the current search; a new query opens every group with a match again.
  const searchCollapsed = new Set();
  let query = null;
  let model = null;

  /** @type {MineActions} */
  const actions = {
    toggleGroup(repo, open) {
      if (model?.searching) {
        if (open) searchCollapsed.delete(repo);
        else searchCollapsed.add(repo);
      } else {
        if (open) collapsed.delete(repo);
        else collapsed.add(repo);
        saveCollapsed(repo, !open, ctx.ui);
      }
      ctx.rerender();
    },
    open: (pr, active) => ctx.openPr(pr, active),
    markRead: (pr) => ctx.markRead(pr.key),
    copy: (pr) => ctx.copy(pr.url),
    claude: (pr) => ctx.openClaude(ownClaudeLink(model.settings, pr, model.viewer)),
    claudeShown: () => ctx.claudeShown(),
    settings: (section) => ctx.openSettings(section),
    clearSearch: () => ctx.clearSearch(),
  };
  const list = new KeyedList({ icons: ctx.icons, tooltips: ctx.tooltips, actions }, ROWS);

  return {
    actor: list.actor,
    update(next) {
      model = next;
      if (!next.loaded) return list.update([]);
      if (next.query !== query) searchCollapsed.clear();
      query = next.query;
      const rows = mineRows(next.mineFound, {
        settings: next.settings,
        collapsed,
        searching: next.searching,
        searchCollapsed,
        nothingFound: next.tab === "mine" && next.nothingFound,
      });
      return list.update(rows);
    },
    items: () => list.items(),
    rowOf: (actor) => list.rowOf(actor),
    arrow(key, focus) {
      const row = list.rowOf(focus);
      if (row instanceof GroupRow) {
        const action = groupArrow(key, row.open);
        if (action === "open" || action === "close") actions.toggleGroup(row.repo, action === "open");
        else if (action === "first-child") {
          const first = list.after(row);
          if (first instanceof PrRow) first.focusTarget.grab_key_focus();
        }
        return true;
      }
      if (row instanceof PrRow) {
        // → walks into the row actions and along them, ← walks back and then up to the repository.
        const stops = [row.actor, ...row.buttons];
        const at = stops.indexOf(focus);
        const next = key === "Right" ? stops[at + 1] : stops[at - 1];
        if (next) next.grab_key_focus();
        else if (key === "Left" && row.group) list.row(row.group)?.focusTarget.grab_key_focus();
        return true;
      }
      return false;
    },
    reloadUi() {
      collapsed.clear();
      for (const repo of readCollapsed(ctx.ui)) collapsed.add(repo);
    },
    destroy: () => list.destroy(),
  };
}

// The drop-down menu of the panel button: the Chrome popup (entrypoints/popup/App.vue) in St.
//
//   header   tabs with counters · mark all read · check now · settings
//   search   one query for both tabs
//   status   checked … · login · every N min (or the error) · sort picker
//   list     the open tab's body in its own St.ScrollView (each tab keeps its scroll position),
//            with the sort list and the undo toast floating over it
//
// Tab bodies are `MenuTab`s: «Мои PR» is mine-tab.js, «На ревью» is review-tab.js.
import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";
import { ensureActorVisibleInScrollView } from "resource:///org/gnome/shell/misc/animationUtils.js";
import { PopupAnimation } from "resource:///org/gnome/shell/ui/boxpointer.js";
import { t } from "../../../lib/i18n.js";
import { autoRefreshDue, readMineSort, readTab, saveMineSort, saveTab, TABS } from "../../../lib/popup-ui.js";
import { readReviewUi, saveReviewUi } from "../../../lib/review-view.js";
import { Header } from "./header.js";
import { escapeAction, listMove, searchKey, tabKey, undoShortcut } from "./keys.js";
import { createMineTab } from "./mine-tab.js";
import { menuModel, popupData } from "./model.js";
import { scrollToShow, toastRoom } from "./scroll.js";
import { createReviewTab } from "./review-tab.js";
import { StatusLine } from "./status.js";
import { UndoToast } from "./undo-toast.js";
import { IconSet, NaturalBox, SortPicker, Tooltips, hasModifiers, isCtrl } from "./widgets.js";

/**
 * What a tab body gets from the menu.
 * @typedef {{
 *   icons: IconSet,
 *   tooltips: Tooltips,
 *   ui: Storage,
 *   reviewUi: { sort: string, openSections: Set<string>, overrides: Map<string, boolean>, authorOverrides: Map<string, any> },
 *   toast: import("./review-actions.js").UndoToastState,
 *   send: (message: Record<string, unknown>) => Promise<any>,
 *   reload: () => Promise<void>,
 *   rerender: () => void,
 *   openPr: (pr: { url: string, key: string }, active: boolean) => void,
 *   openReview: (url: string, active: boolean) => void,
 *   markRead: (key: string) => void,
 *   copy: (url: string) => Promise<boolean>,
 *   openClaude: (url: string) => void,
 *   claudeShown: () => boolean,
 *   openSettings: (section: string | null) => void,
 *   clearSearch: () => void,
 *   close: () => void,
 * }} TabContext
 *
 * A tab body. update() re-renders from the menu model and returns undefined, or when the focused
 * row went away the actor to focus instead (null: nothing in the list, the menu focuses the search).
 * @typedef {{
 *   actor: Clutter.Actor,
 *   update: (model: any) => Clutter.Actor | null | undefined,
 *   items: () => Clutter.Actor[],
 *   arrow?: (key: "Left" | "Right", focus: Clutter.Actor) => boolean,
 *   rowOf?: (actor: Clutter.Actor) => any,
 *   reloadUi?: () => void,
 *   row?: (key: string) => any,
 *   destroy: () => void,
 * }} MenuTab
 */

/** Tab bodies by tab id; «На ревью» plugs in here. */
const TAB_BODIES = { mine: createMineTab, review: createReviewTab };

const KEY_NAMES = new Map([
  [Clutter.KEY_Up, "Up"],
  [Clutter.KEY_Down, "Down"],
  [Clutter.KEY_Left, "Left"],
  [Clutter.KEY_Right, "Right"],
  [Clutter.KEY_Home, "Home"],
  [Clutter.KEY_End, "End"],
  [Clutter.KEY_Page_Up, "Page_Up"],
  [Clutter.KEY_Page_Down, "Page_Down"],
]);

const keyChar = (event) => {
  const unicode = event.get_key_unicode();
  if (typeof unicode === "number") return unicode ? String.fromCodePoint(unicode) : "";
  return unicode ?? "";
};

/**
 * Fills the panel button's menu.
 * @param {import("resource:///org/gnome/shell/ui/panelMenu.js").Button} indicator
 * @param {{
 *   iconsDir: string,
 *   ui: Storage,
 *   handle: (message: Record<string, unknown>) => Promise<any> | undefined,
 *   copy: (text: string) => Promise<void>,
 *   load: () => Promise<{ data: Record<string, any>, secretError: string | null }>,
 *   close?: () => void,
 * }} ctx
 */
export function buildMenu(indicator, ctx) {
  return new PrMenu(indicator, ctx);
}

/** Whether some app opens claude:// links (the Claude desktop app registers the scheme). */
function claudeHandled() {
  try {
    return Gio.AppInfo.get_default_for_uri_scheme("claude") !== null;
  } catch {
    return true; // unknown: keep the buttons
  }
}

class PrMenu {
  constructor(indicator, ctx) {
    this._ctx = ctx;
    this._menu = indicator.menu;
    this._destroyed = false;
    this._icons = new IconSet(ctx.iconsDir);
    this._tooltips = new Tooltips();

    this._tab = readTab(ctx.ui);
    this._mineSort = readMineSort(ctx.ui);
    this._reviewUi = { ...readReviewUi(ctx.ui), overrides: new Map(), authorOverrides: new Map() };
    this._query = "";
    this._read = { pending: new Set(), all: false };
    this._data = null;
    this._secretError = null;
    this._claudeShown = true; // checked on every opening: is there an app for claude:// links?
    this._model = menuModel({ data: null, tab: this._tab, query: "", mineSort: this._mineSort, reviewUi: this._reviewUi });
    this._refreshing = false;
    this._loading = null;
    this._loadAgain = false;
    this._focusRow = null;
    this._toastRoom = 0;
    this._timers = new Set();

    // Reactive: Clutter bubbles events only through reactive actors.
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-popup", orientation: Clutter.Orientation.VERTICAL, reactive: true });

    this._header = new Header(this._icons, this._tooltips, {
      onTab: (tab) => this.setTab(tab),
      onMarkAll: () => this._markAllRead(),
      onRefresh: () => this._refresh(),
      onSettings: () => this._openSettings(null),
    });
    this.actor.add_child(this._header.actor);

    this._entry = new St.Entry({ style_class: "gh-pr-watcher-search", can_focus: true, x_expand: true, visible: false });
    this._entry.set_primary_icon(this._icons.icon("search", "gh-pr-watcher-search-icon"));
    this._slash = new St.Label({ text: "/", style_class: "gh-pr-watcher-kbd", y_align: Clutter.ActorAlign.CENTER });
    this._clear = new St.Icon({ gicon: this._icons.gicon("clear"), style_class: "gh-pr-watcher-search-icon" });
    this._entry.set_secondary_icon(this._slash);
    this._entry.connect("secondary-icon-clicked", () => {
      if (this._query) this.clearSearch();
    });
    this._entry.clutter_text.connect("text-changed", () => this._onQuery(this._entry.get_text()));
    this._entry.clutter_text.connect("key-press-event", (_actor, event) => this._onEntryKey(event));
    this._entry.clutter_text.connect("key-focus-in", () => this._syncSearchIcon());
    this._entry.clutter_text.connect("key-focus-out", () => this._syncSearchIcon());
    this.actor.add_child(this._entry);

    this._sort = new SortPicker(this._icons, { onPick: (id) => this._setSort(id), title: () => t("sortPicker.label") });
    this._status = new StatusLine(this._icons, this._tooltips, this._sort, { onSettings: (section) => this._openSettings(section) });
    this.actor.add_child(this._status.actor);

    // The lists, with the sort list (a popover under the sort button) and the undo toast (at the
    // bottom edge) floating over them, so neither moves the list nor grows the menu.
    this._stack = new St.Widget({ layout_manager: new Clutter.BinLayout(), x_expand: true });
    // BinLayout honours a child's alignment only when the child expands.
    Object.assign(this._sort.list, { x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.START });
    this._toast = new UndoToast(this._icons, this._tooltips, {
      onFocusLost: () => (this._tabs[this._tab].body.items()[0] ?? this._aboveList())?.grab_key_focus(),
      onVisible: (visible) => this._makeRoomForToast(visible),
    });

    /** @type {TabContext} */
    const tabContext = {
      icons: this._icons,
      tooltips: this._tooltips,
      ui: ctx.ui,
      reviewUi: this._reviewUi,
      toast: this._toast.state,
      send: (message) => this._send(message),
      reload: () => this.reload(),
      rerender: () => this._render(),
      openPr: (pr, active) => this._openPr(pr, active),
      openReview: (url, active) => {
        this._send({ type: "openReview", url, active });
        if (active) this._close();
      },
      markRead: (key) => this._markRead(key),
      copy: (url) => this._copy(url),
      openClaude: (url) => {
        this._send({ type: "openClaude", url });
        this._close();
      },
      claudeShown: () => this._claudeShown,
      openSettings: (section) => this._openSettings(section),
      clearSearch: () => this.clearSearch(),
      close: () => this._close(),
    };
    /** @type {Record<string, { body: MenuTab, scroll: St.ScrollView }>} */
    this._tabs = {};
    for (const tab of TABS) {
      const body = TAB_BODIES[tab](tabContext);
      const natural = new NaturalBox({ orientation: Clutter.Orientation.VERTICAL, x_expand: true });
      natural.add_child(body.actor);
      const content = new St.BoxLayout({
        style_class: "gh-pr-watcher-scroll-content",
        orientation: Clutter.Orientation.VERTICAL,
        x_expand: true,
      });
      content.add_child(natural);
      const scroll = new St.ScrollView({
        style_class: "gh-pr-watcher-scroll",
        hscrollbar_policy: St.PolicyType.NEVER,
        vscrollbar_policy: St.PolicyType.AUTOMATIC,
        overlay_scrollbars: true,
        x_expand: true,
        child: content,
      });
      // St.ScrollView scrolls on arrow keys itself; ours come first (handlers run before its own).
      scroll.connect("key-press-event", (_actor, event) => this._onKeyPress(event));
      this._stack.add_child(scroll);
      this._tabs[tab] = { body, scroll, content };
    }
    this._stack.add_child(this._sort.list);
    this._stack.add_child(this._toast.actor);
    this.actor.add_child(this._stack);

    this.actor.connect("key-press-event", (_actor, event) => this._onKeyPress(event));
    this._menu.box.add_child(this.actor);

    // Esc must reach us before the menu manager closes the menu on it: buildMenu runs before the
    // button is added to the panel, so this handler is connected first.
    this._capturedId = this._menu.actor.connect("captured-event", (_actor, event) => this._onCaptured(event));
    this._openId = this._menu.connect("open-state-changed", (_menu, open) => this._onOpenState(open));
    this._focusId = 0;

    this._render();
  }

  // ---- public ----

  /** Shows `data` ({ data: storage values, secretError }) at once. */
  refresh({ data, secretError = null }) {
    if (this._destroyed) return;
    this._data = popupData(data);
    this._secretError = secretError;
    this._render();
  }

  /** Reads the storage again and redraws; calls during a read coalesce. A closed menu reads on open. */
  reload() {
    if (this._destroyed) return Promise.resolve();
    if (this._loading) {
      this._loadAgain = true;
      return this._loading;
    }
    this._loading = (async () => {
      do {
        this._loadAgain = false;
        const loaded = await this._ctx.load();
        if (this._destroyed) return;
        this.refresh(loaded);
      } while (this._loadAgain && !this._destroyed);
    })()
      .catch((error) => {
        if (!this._destroyed) console.error("gh-pr-watcher: menu reload failed", error);
      })
      .finally(() => {
        this._loading = null;
      });
    return this._loading;
  }

  /** Opens tab "mine" or "review" (remembered, like the Chrome popup's popupTab). */
  setTab(tab) {
    if (!TABS.includes(tab) || tab === this._tab) return;
    const focus = global.stage.get_key_focus();
    const focusInList = Boolean(focus && this._tabs[this._tab].scroll.contains(focus));
    this._tab = tab;
    saveTab(tab, this._ctx.ui);
    this._sort.close(false);
    this._render();
    // The old list hides; the focus would drop out of the menu with it.
    if (focusInList) this._header.tabButton(tab)?.grab_key_focus();
  }

  /** Takes the tab, the sorts and the folds from the ui storage again (another process replaced them). */
  reloadUi() {
    if (this._destroyed) return;
    const ui = this._ctx.ui;
    this._mineSort = readMineSort(ui);
    const { sort, openSections } = readReviewUi(ui);
    this._reviewUi.sort = sort;
    this._reviewUi.openSections.clear();
    for (const section of openSections) this._reviewUi.openSections.add(section);
    for (const { body } of Object.values(this._tabs)) body.reloadUi?.();
    const tab = readTab(ui);
    if (tab !== this._tab) this.setTab(tab);
    else this._render();
  }

  clearSearch() {
    this._entry.set_text("");
    if (this._entry.visible) this._entry.grab_key_focus();
  }

  get isOpen() {
    return this._menu.isOpen;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const id of this._timers) GLib.source_remove(id);
    this._timers.clear();
    this._stopFocusTracking();
    this._menu.actor.disconnect(this._capturedId);
    this._menu.disconnect(this._openId);
    this._tooltips.destroy();
    // The search field's spare end icon is not parented while the other one shows.
    const spare = [this._slash, this._clear].filter((icon) => !icon.get_parent());
    for (const { body } of Object.values(this._tabs)) body.destroy();
    this.actor.destroy();
    for (const icon of spare) icon.destroy();
  }

  // ---- rendering ----

  _render() {
    if (this._destroyed) return;
    const model = menuModel({
      data: this._data,
      secretError: this._secretError,
      tab: this._tab,
      query: this._query,
      mineSort: this._mineSort,
      reviewUi: this._reviewUi,
      read: this._read,
    });
    this._model = model;

    this._header.update(model);
    const searchShown = Boolean(model.loaded && model.searchShown);
    if (!searchShown && this._entry.visible && this._entry.clutter_text.has_key_focus())
      this._header.tabButton(model.tab)?.grab_key_focus();
    this._entry.visible = searchShown;
    this._entry.hint_text = t("search.placeholder");
    this._entry.accessible_name = t("search.label");
    this._syncSearchIcon();
    this._status.update(model);
    this._sort.update(model.sort?.sorts ?? [], model.sort?.current ?? "", Boolean(model.loaded && model.sort.shown && !model.status.error));

    let refocus;
    for (const tab of TABS) {
      const { body, scroll } = this._tabs[tab];
      scroll.visible = tab === model.tab;
      const result = body.update(model);
      if (tab === model.tab && result !== undefined) refocus = result;
    }
    if (refocus !== undefined && this.isOpen) (refocus ?? this._aboveList())?.grab_key_focus();
  }

  _syncSearchIcon() {
    const focused = this._entry.clutter_text.has_key_focus();
    const icon = this._query ? this._clear : focused ? null : this._slash;
    if (this._entry.get_secondary_icon() !== icon) this._entry.set_secondary_icon(icon);
  }

  _onQuery(text) {
    if (text === this._query) return;
    this._query = text;
    // A new query starts both lists from the top.
    for (const { scroll } of Object.values(this._tabs)) scroll.vadjustment.value = 0;
    this._render();
  }

  _setSort(id) {
    if (this._tab === "mine") {
      this._mineSort = id;
      saveMineSort(id, this._ctx.ui);
    } else {
      this._reviewUi.sort = id;
      saveReviewUi(this._reviewUi, this._ctx.ui);
    }
    this._render();
  }

  // ---- actions ----

  _send(message) {
    try {
      return Promise.resolve(this._ctx.handle(message)).catch(() => undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  }

  _close() {
    if (this._ctx.close) this._ctx.close();
    else this._menu.close(PopupAnimation.FULL);
  }

  /** A plain click opens the PR and closes the menu; Ctrl or the middle button keep it open. */
  _openPr(pr, active) {
    // The background marks it read as it opens it; the row clears now.
    this._read.pending.add(pr.key);
    this._render();
    void this._send({ type: "open", url: pr.url, key: pr.key, active }).then(() => this._settleRead(pr.key));
    if (active) this._close();
  }

  _markRead(key) {
    this._read.pending.add(key);
    this._render();
    void this._send({ type: "markRead", key }).then(() => this._settleRead(key));
  }

  async _settleRead(key) {
    await this.reload();
    this._read.pending.delete(key);
    this._render();
  }

  async _markAllRead() {
    this._read.all = true;
    this._render();
    await this._send({ type: "markAllRead" });
    await this.reload();
    this._read.all = false;
    this._render();
  }

  async _copy(url) {
    try {
      await this._ctx.copy(url);
      return true;
    } catch {
      return false;
    }
  }

  _openSettings(section) {
    void this._send(section ? { type: "openSettings", section } : { type: "openSettings" });
    this._close();
  }

  async _refresh() {
    if (this._refreshing) return;
    this._refreshing = true;
    this._header.setRefreshing(true);
    try {
      await this._send({ type: "refresh" });
    } finally {
      this._refreshing = false;
      if (!this._destroyed) this._header.setRefreshing(false);
    }
  }

  // ---- open / close ----

  _onOpenState(open) {
    if (!open) {
      this._sort.close(false);
      // Like the Chrome popup closing: the hide stays, the chance to undo it goes.
      this._toast.state.dismiss();
      this._tooltips.hide();
      this._stopFocusTracking();
      return;
    }
    // Like a freshly opened popup: empty search, both lists at the top, then a check when due.
    // Without an app for claude:// links the Claude buttons would do nothing: they go.
    this._claudeShown = claudeHandled();
    this._entry.set_text("");
    for (const { scroll } of Object.values(this._tabs)) scroll.vadjustment.value = 0;
    this._render();
    this._startFocusTracking();
    void this.reload().then(() => {
      if (this._destroyed || !this._data) return;
      const { settings, state, reviewState } = this._data;
      if (autoRefreshDue(settings, state, reviewState)) void this._refresh();
    });
    // After the menu's own focus handling (keyboard opening moves to the first item).
    this._later(() => {
      if (this.isOpen) (this._entry.visible ? this._entry : this._header.tabButton(this._tab))?.grab_key_focus();
    });
  }

  _later(callback) {
    const id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._timers.delete(id);
      if (!this._destroyed) callback();
      return GLib.SOURCE_REMOVE;
    });
    this._timers.add(id);
  }

  _startFocusTracking() {
    if (!this._focusId) this._focusId = global.stage.connect("notify::key-focus", () => this._onFocus());
  }

  _stopFocusTracking() {
    if (this._focusId) global.stage.disconnect(this._focusId);
    this._focusId = 0;
    this._focusRow?.setFocusWithin?.(false);
    this._focusRow = null;
  }

  /**
   * The toast floats over the bottom of the list: while it shows, every list gets that much room
   * under its last row (inside the scrolled content, so a full-height menu keeps its size), and the
   * focused row scrolls above the toast. Both tabs: the toast stays while «Мои PR» is open.
   */
  _makeRoomForToast(visible) {
    this._toastRoom = toastRoom({ visible, ...this._toast.cover });
    for (const { content } of Object.values(this._tabs)) content.style = this._toastRoom ? `padding-bottom: ${this._toastRoom}px;` : null;
    if (!visible) return;
    // After the padding is laid out (the new upper bound lets the last row scroll above the toast).
    this._later(() => {
      const focus = global.stage.get_key_focus();
      const { body, scroll } = this._tabs[this._tab];
      if (this.isOpen && focus && scroll.contains(focus)) this._showInList(scroll, body.rowOf?.(focus)?.actor ?? focus);
    });
  }

  /** ensureActorVisibleInScrollView, keeping the actor clear of the toast while it shows. */
  _showInList(scroll, actor) {
    if (!this._toastRoom) {
      ensureActorVisibleInScrollView(scroll, actor);
      return;
    }
    let { y1: top, y2: bottom } = actor.get_allocation_box();
    for (let parent = actor.get_parent(); parent && parent !== scroll; parent = parent.get_parent()) {
      const { y1 } = parent.get_allocation_box();
      top += y1;
      bottom += y1;
    }
    const adjustment = scroll.vadjustment;
    const [value, , upper, , , pageSize] = adjustment.get_values();
    const fade = scroll.get_effect("fade")?.fade_margins.top ?? 0;
    const next = scrollToShow({ value, pageSize, upper, top, bottom, fade, cover: this._toastRoom });
    if (next === null) return;
    adjustment.remove_transition("value");
    adjustment.ease(next, { duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
  }

  /** Keeps the focused row in view, shows its actions, and folds the sort list when focus leaves it. */
  _onFocus() {
    const focus = global.stage.get_key_focus();
    const { body, scroll } = this._tabs[this._tab];
    const row = focus && body.actor.contains(focus) ? (body.rowOf?.(focus) ?? null) : null;
    if (row !== this._focusRow) {
      this._focusRow?.setFocusWithin?.(false);
      row?.setFocusWithin?.(true);
      this._focusRow = row;
    }
    if (focus && scroll.contains(focus)) this._showInList(scroll, row?.actor ?? focus);
    if (this._sort.isOpen && !(focus && (this._sort.list.contains(focus) || focus === this._sort.button))) this._sort.close(false);
  }

  // ---- keyboard ----

  /**
   * Esc: the sort list, then the search, then (let through) the menu. Ctrl+Z while the undo toast
   * shows undoes the last hide, wherever the focus is in the menu. A click outside folds the sort list.
   */
  _onCaptured(event) {
    const type = event.type();
    if (
      type === Clutter.EventType.KEY_PRESS &&
      undoShortcut({
        char: String.fromCodePoint(Clutter.keysym_to_unicode(event.get_key_symbol()) || 32),
        keycode: event.get_key_code(),
        ctrl: isCtrl(event),
        shift: Boolean(event.get_state() & Clutter.ModifierType.SHIFT_MASK),
        visible: this._toast.state.visible,
      })
    ) {
      this._toast.state.undo();
      return Clutter.EVENT_STOP;
    }
    if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
      switch (escapeAction({ sortOpen: this._sort.isOpen, query: this._query })) {
        case "close-sort":
          this._sort.close(true);
          return Clutter.EVENT_STOP;
        case "clear-search":
          this._entry.set_text("");
          return Clutter.EVENT_STOP;
        default:
          return Clutter.EVENT_PROPAGATE;
      }
    }
    if (type === Clutter.EventType.BUTTON_PRESS && this._sort.isOpen) {
      const target = global.stage.get_event_actor(event);
      // The focus goes back to the sort button rather than nowhere (a click does not move it).
      if (!(target && (this._sort.list.contains(target) || this._sort.button.contains(target)))) this._sort.close(true);
    }
    return Clutter.EVENT_PROPAGATE;
  }

  /** ↑/↓ out of the search field: to the list below, to the tabs above. */
  _onEntryKey(event) {
    const key = KEY_NAMES.get(event.get_key_symbol());
    if (hasModifiers(event)) return Clutter.EVENT_PROPAGATE;
    if (key === "Down") {
      (this._tabs[this._tab].body.items()[0] ?? null)?.grab_key_focus();
      return Clutter.EVENT_STOP;
    }
    if (key === "Up") {
      this._header.tabButton(this._tab)?.grab_key_focus();
      return Clutter.EVENT_STOP;
    }
    return Clutter.EVENT_PROPAGATE;
  }

  /** Keys that bubble up from the header, the status line and the list. */
  _onKeyPress(event) {
    const focus = global.stage.get_key_focus();
    if (!focus || focus === this._entry.clutter_text) return Clutter.EVENT_PROPAGATE;
    const key = KEY_NAMES.get(event.get_key_symbol());
    const modifiers = hasModifiers(event);
    const { body } = this._tabs[this._tab];

    if (key && !modifiers) {
      const tab = this._header.tabOf(focus);
      if (tab) {
        const next = tabKey(key, tab);
        if (next) {
          this.setTab(next);
          this._header.tabButton(next)?.grab_key_focus();
          return Clutter.EVENT_STOP;
        }
        if (key === "Down") return this._focusBelowHeader();
      }

      if (body.actor.contains(focus)) {
        if (key === "Left" || key === "Right") return body.arrow?.(key, focus) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        const items = body.items();
        const at = items.findIndex((item) => item === focus || item.contains(focus));
        const to = listMove(key, Math.max(at, 0), items.length);
        if (to === -1) this._aboveList()?.grab_key_focus();
        else if (to !== null) items[to].grab_key_focus();
        // End also shows what follows the last row (the quiet repositories line).
        if (key === "End") this._later(() => this._scrollToEnd());
        return to === null ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
      }

      if (this._header.actor.contains(focus) && key === "Down") return this._focusBelowHeader();
      if (this._status.actor.contains(focus)) {
        if (key === "Down") body.items()[0]?.grab_key_focus();
        else if (key === "Up") this._aboveList()?.grab_key_focus();
        else return Clutter.EVENT_PROPAGATE;
        return Clutter.EVENT_STOP;
      }
    }

    // "/" or a typed character anywhere goes to the search field; the character lands there.
    const char = keyChar(event);
    const action = searchKey({ char, modifiers, searchShown: this._entry.visible });
    if (!action) return Clutter.EVENT_PROPAGATE;
    const text = this._entry.clutter_text;
    this._entry.grab_key_focus();
    text.set_cursor_position(-1);
    text.set_selection_bound(-1);
    if (action === "type") text.insert_text(char, -1);
    return Clutter.EVENT_STOP;
  }

  _scrollToEnd() {
    const adjustment = this._tabs[this._tab].scroll.vadjustment;
    adjustment.ease(adjustment.upper - adjustment.page_size, { duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
  }

  _focusBelowHeader() {
    const target = this._entry.visible ? this._entry : this._tabs[this._tab].body.items()[0];
    target?.grab_key_focus();
    return Clutter.EVENT_STOP;
  }

  /** What ↑ from the first row reaches: the search field, else the open tab. */
  _aboveList() {
    return this._entry.visible ? this._entry : this._header.tabButton(this._tab);
  }
}

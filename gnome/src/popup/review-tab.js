// The «На ревью» list (ReviewTab.vue, ReviewRow.vue, ReviewSide.vue, ReviewSection.vue and
// EmptyState.vue) as St widgets. Rows are keyed (review-rows.js) and updated in place, so a storage
// change keeps focus, hover and scroll. Hides show at once (overrides, review-actions.js) and can be
// undone from the toast for a few seconds.
import Atk from "gi://Atk";
import Clutter from "gi://Clutter";
import Pango from "gi://Pango";
import St from "gi://St";
import { t } from "../../../lib/i18n.js";
import { claudeLinkFor, saveReviewUi } from "../../../lib/review-view.js";
import { groupArrow } from "./keys.js";
import { EmptyRow, KeyedList } from "./keyed-list.js";
import { reviewActions } from "./review-actions.js";
import { byOthers, hiddenAuthorKey, hiddenPrKey, nextFocusKey, reviewKey, reviewRows } from "./review-rows.js";
import { ClampedLabel, CopyLinkButton, StatusIcon, iconButton, isCtrl } from "./widgets.js";

/**
 * What the rows ask the tab to do.
 * @typedef {{
 *   open: (url: string, active: boolean) => void,
 *   copy: (url: string) => Promise<boolean>,
 *   claude: (pr: any) => void,
 *   claudeShown: () => boolean,
 *   hide: (pr: any) => void,
 *   hideAuthor: (pr: any) => void,
 *   unhide: (key: string) => void,
 *   unhideAuthor: (login: string) => void,
 *   unhideAll: () => void,
 *   toggleSection: (section: string, open: boolean) => void,
 *   settings: (section: string | null) => void,
 *   clearSearch: () => void,
 * }} ReviewRowActions
 */

/** True when the current event is a key press (Enter or Space on a button), not a pointer click. */
const viaKeyboard = () => {
  const type = Clutter.get_current_event()?.type();
  return type === Clutter.EventType.KEY_PRESS || type === Clutter.EventType.KEY_RELEASE;
};

/** The actor the current event went to, or null. */
const eventTarget = () => {
  const event = Clutter.get_current_event();
  return event ? global.stage.get_event_actor(event) : null;
};

/** Ctrl, Super or the middle button open in the background and keep the menu open. */
const inBackground = (mouseButton) => mouseButton === 2 || isCtrl(Clutter.get_current_event());

const setClass = (actor, name, on) => (on ? actor.add_style_class_name(name) : actor.remove_style_class_name(name));

/** A label that ends with "…" when it does not fit. */
const ellipsized = (params) => {
  const label = new St.Label({ y_align: Clutter.ActorAlign.CENTER, ...params });
  label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
  return label;
};

/** A label with a hover tooltip read from `title()`. */
const tipLabel = (tooltips, params, title) => {
  const label = ellipsized({ reactive: true, track_hover: true, ...params });
  tooltips.attach(label, title);
  return label;
};

/** "Unhide" / "Unhide all": a small flat button in the accent colour (.text-button). */
const textButton = () =>
  new St.Button({ style_class: "button flat gh-pr-watcher-text-button", can_focus: true, y_align: Clutter.ActorAlign.CENTER });

/** Classes of the meta parts after repo and author. */
const PART_CLASSES = {
  rerequest: "gh-pr-watcher-rv-rerequest",
  wait: "gh-pr-watcher-rv-wait",
  review: "",
  pushed: "gh-pr-watcher-rv-new",
};

/** A queue or «Ждут автора» row: title, size and statuses, repo #number · author · re-review · waiting. */
class ReviewRow {
  constructor(ctx) {
    this._ctx = ctx;
    const { icons, tooltips, actions } = ctx;

    this._title = new ClampedLabel({ style_class: "gh-pr-watcher-title gh-pr-watcher-rv-title", x_expand: true });

    // Right side (ReviewSide.vue): size, ✕ or ✓, unanswered threads, CI dot. A click there opens the PR.
    this._size = tipLabel(tooltips, { style_class: "gh-pr-watcher-rv-size" }, () => this._model?.side.size.title ?? "");
    this._review = new StatusIcon(icons, tooltips);
    this._threadsCount = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
    this._threads = new St.BoxLayout({
      style_class: "gh-pr-watcher-rv-threads",
      reactive: true,
      track_hover: true,
      y_align: Clutter.ActorAlign.CENTER,
    });
    this._threads.add_child(icons.icon("comment", "gh-pr-watcher-rv-threads-icon"));
    this._threads.add_child(this._threadsCount);
    tooltips.attach(this._threads, () => this._model?.side.threads?.title ?? "");
    this._ci = new StatusIcon(icons, tooltips);
    this._review.actor.y_align = Clutter.ActorAlign.CENTER;
    this._ci.actor.y_align = Clutter.ActorAlign.CENTER;
    const side = new St.BoxLayout({ style_class: "gh-pr-watcher-rv-side", y_align: Clutter.ActorAlign.START });
    for (const child of [this._size, this._review.actor, this._threads, this._ci.actor]) side.add_child(child);

    const head = new St.BoxLayout({ style_class: "gh-pr-watcher-rv-head", x_expand: true });
    head.add_child(this._title);
    head.add_child(side);

    // Line 2: repo #number · author (a "hide author" button) · re-review · waiting, then the row actions.
    this._ref = tipLabel(tooltips, { style_class: "gh-pr-watcher-rv-ref" }, () => this._model?.repo ?? "");
    this._authorLabel = ellipsized({});
    this._authorIcon = icons.icon("eyeOff", "gh-pr-watcher-author-icon");
    this._authorIcon.visible = false;
    const authorBox = new St.BoxLayout({ style_class: "gh-pr-watcher-author-box" });
    authorBox.add_child(this._authorLabel);
    authorBox.add_child(this._authorIcon);
    this._author = new St.Button({
      style_class: "button flat gh-pr-watcher-author",
      can_focus: true,
      child: authorBox,
      y_align: Clutter.ActorAlign.CENTER,
    });
    tooltips.attach(this._author, () => (this._model ? t("reviewTab.hideAuthor", { author: this._model.author }) : ""), { focus: true });
    this._author.connect("clicked", () => actions.hideAuthor(this._model.pr));
    const syncAuthorIcon = () => (this._authorIcon.visible = this._author.hover || this._author.has_key_focus());
    this._author.connect("notify::hover", syncAuthorIcon);
    this._author.connect("key-focus-in", syncAuthorIcon);
    this._author.connect("key-focus-out", syncAuthorIcon);
    // The author's button has its own padding; the separators next to it give that room back.
    this._authorSep = this._sep();
    this._authorSep.add_style_class_name("gh-pr-watcher-sep-before-author");
    this._parts = new St.BoxLayout({ style_class: "gh-pr-watcher-rv-meta", y_align: Clutter.ActorAlign.CENTER });
    this._extra = new St.BoxLayout({ y_align: Clutter.ActorAlign.CENTER });
    for (const child of [this._ref, this._authorSep, this._author, this._extra]) this._parts.add_child(child);

    this._copyLink = new CopyLinkButton(icons, tooltips, () => actions.copy(this._model.pr.url));
    this._copy = this._copyLink.button;
    this._claude = iconButton(icons, "claude", { styleClass: "gh-pr-watcher-act", tooltips, label: () => t("links.openInClaude") });
    this._claude.connect("clicked", () => actions.claude(this._model.pr));
    this._hide = iconButton(icons, "eyeOff", { styleClass: "gh-pr-watcher-act", tooltips, label: () => t("reviewTab.hide") });
    this._hide.connect("clicked", () => actions.hide(this._model.pr));
    this._actions = new St.BoxLayout({ style_class: "gh-pr-watcher-row-actions", y_align: Clutter.ActorAlign.CENTER, opacity: 0 });
    for (const button of [this._copy, this._claude, this._hide]) this._actions.add_child(button);

    const foot = new St.BoxLayout({ style_class: "gh-pr-watcher-foot" });
    foot.add_child(this._parts);
    foot.add_child(new St.Widget({ x_expand: true }));
    foot.add_child(this._actions);

    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-rv-box", orientation: Clutter.Orientation.VERTICAL, x_expand: true });
    box.add_child(head);
    box.add_child(foot);

    // The middle button opens in the background too (a link's auxclick in the Chrome popup).
    this.actor = new St.Button({
      style_class: "button flat gh-pr-watcher-pr gh-pr-watcher-rv",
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
    this._partsSignature = "";
  }

  _sep() {
    return new St.Label({ text: "·", style_class: "gh-pr-watcher-sep", y_align: Clutter.ActorAlign.CENTER });
  }

  get focusTarget() {
    return this.actor;
  }

  /** The author button (undoing "hide author" focuses it). */
  get authorButton() {
    return this._author.visible ? this._author : this.actor;
  }

  get list() {
    return this._model?.list ?? null;
  }

  /** Keyboard stops left to right: the row, the author, the row actions. */
  get stops() {
    return [this.actor, this._author, this._copy, this._claude, this._hide].filter((a) => a.visible);
  }

  /** @param {import("./review-rows.js").ReviewRow} model */
  update(model) {
    this._model = model;
    const { pr, side } = model;
    if (this._title.text !== model.title) this._title.text = model.title;

    this._size.text = side.size.text;
    this._review.update(side.review);
    this._threads.visible = Boolean(side.threads);
    if (side.threads) {
      this._threadsCount.text = String(side.threads.count);
      this._threads.accessible_name = side.threads.title;
    }
    this._ci.update(side.ci);

    this._ref.text = model.ref;
    this._author.visible = this._authorSep.visible = Boolean(model.author);
    this._extra.get_first_child()?.remove_style_class_name("gh-pr-watcher-sep-after-author");
    this._authorLabel.text = model.author;
    this._author.accessible_name = model.author ? t("reviewTab.hideAuthor", { author: model.author }) : "";

    const signature = JSON.stringify(model.meta);
    if (signature !== this._partsSignature) {
      this._partsSignature = signature;
      this._extra.destroy_all_children();
      for (const part of model.meta) {
        this._extra.add_child(this._sep());
        const label = part.title ? tipLabel(this._ctx.tooltips, {}, () => part.title ?? "") : ellipsized({});
        label.text = part.text;
        const name = PART_CLASSES[part.kind];
        if (name) label.add_style_class_name(name);
        if (part.kind === "wait" && part.age !== "normal") label.add_style_class_name(`gh-pr-watcher-rv-wait-${part.age}`);
        this._extra.add_child(label);
      }
    }
    if (model.author) this._extra.get_first_child()?.add_style_class_name("gh-pr-watcher-sep-after-author");

    this._copy.accessible_name = t("links.copyLinkNumber", { number: pr.number });
    this._claude.accessible_name = t("links.openNumberInClaude", { number: pr.number });
    this._claude.visible = this._ctx.actions.claudeShown();
    this._hide.accessible_name = t("reviewTab.hideNumber", { number: pr.number });
    const meta = [model.ref, model.author, ...model.meta.map((part) => part.text)].filter(Boolean).join(" · ");
    this.actor.accessible_name = `${model.title}, ${meta}`;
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
    // The row actions and the author button are buttons of their own (the nested buttons share the press).
    const target = eventTarget();
    if (target && (this._actions.contains(target) || this._author.contains(target))) return;
    this._ctx.actions.open(this._model.pr.url, !inBackground(mouseButton));
  }
}

/** A divider of «Нужнее всего»: "ENOUGH APPROVALS 2", with a hint on hover when there is one. */
class DividerRow {
  constructor(ctx) {
    this._label = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
    this._count = new St.Label({ style_class: "gh-pr-watcher-divider-count", y_align: Clutter.ActorAlign.CENTER });
    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-divider-box", reactive: true, track_hover: true });
    box.add_child(this._label);
    box.add_child(this._count);
    ctx.tooltips.attach(box, () => this._model?.title ?? "");
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-divider", x_expand: true });
    this.actor.add_child(box);
    this.actor._ghRow = this;
    this._model = null;
  }

  get focusTarget() {
    return null;
  }

  /** @param {import("./review-rows.js").DividerRow} model */
  update(model) {
    this._model = model;
    // St has no text-transform.
    this._label.text = model.label.toLocaleUpperCase();
    this._count.text = String(model.count);
    setClass(this.actor, "gh-pr-watcher-divider-first", model.first);
  }
}

/** «Ждут автора» / «Скрытые»: a header that folds the section (ReviewSection.vue). */
class SectionRow {
  constructor(ctx) {
    this._ctx = ctx;
    this._chevron = ctx.icons.icon("down", "gh-pr-watcher-chevron");
    this._name = ellipsized({ style_class: "gh-pr-watcher-repo-name", x_expand: true });
    this._count = new St.Label({ style_class: "gh-pr-watcher-repo-count", y_align: Clutter.ActorAlign.CENTER });
    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-repo-box", x_expand: true });
    for (const child of [this._chevron, this._name, this._count]) box.add_child(child);
    this.actor = new St.Button({
      style_class: "button flat gh-pr-watcher-repo gh-pr-watcher-section",
      can_focus: true,
      x_expand: true,
      child: box,
    });
    this.actor.accessible_role = Atk.Role.TOGGLE_BUTTON;
    this.actor._ghRow = this;
    this.actor.connect("clicked", () => ctx.actions.toggleSection(this._model.section, !this._model.open));
    this._model = null;
  }

  get focusTarget() {
    return this.actor;
  }

  get section() {
    return this._model.section;
  }

  get open() {
    return this._model.open;
  }

  /** @param {import("./review-rows.js").SectionRow} model */
  update(model) {
    this._model = model;
    this._name.text = model.title;
    this._count.text = String(model.count);
    this._chevron.gicon = this._ctx.icons.gicon(model.open ? "down" : "end");
    if (model.open) this.actor.add_accessible_state(Atk.StateType.EXPANDED);
    else this.actor.remove_accessible_state(Atk.StateType.EXPANDED);
    this.actor.accessible_name = `${model.title}: ${model.count}`;
  }
}

/** The note under a section header, with «Вернуть все» in «Скрытые». */
class HintRow {
  constructor(ctx) {
    this._label = new St.Label({ style_class: "gh-pr-watcher-hint-text", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
    this._label.clutter_text.line_wrap = true;
    this._label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    this._button = textButton();
    this._button.connect("clicked", () => ctx.actions.unhideAll());
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-hint", x_expand: true });
    this.actor.add_child(this._label);
    this.actor.add_child(this._button);
    this.actor._ghRow = this;
    this._model = null;
  }

  get focusTarget() {
    return this._button.visible ? this._button : null;
  }

  get list() {
    return this._model?.list ?? null;
  }

  get stops() {
    return this._button.visible ? [this._button] : [];
  }

  /** @param {import("./review-rows.js").HintRow} model */
  update(model) {
    this._model = model;
    this._label.text = model.text;
    this._button.visible = Boolean(model.unhideAll);
    if (model.unhideAll) this._button.label = model.unhideAll;
  }
}

/** «все PR автора login · 3 PR» with «Вернуть». */
class HiddenAuthorRow {
  constructor(ctx) {
    this._prefix = ellipsized({ style_class: "gh-pr-watcher-hid-ref" });
    this._login = ellipsized({ style_class: "gh-pr-watcher-hid-title" });
    this._count = ellipsized({ style_class: "gh-pr-watcher-hid-ref", x_expand: true });
    this._button = textButton();
    this._button.connect("clicked", () => ctx.actions.unhideAuthor(this._model.login));
    this.actor = new St.BoxLayout({
      style_class: "gh-pr-watcher-hid gh-pr-watcher-hid-author",
      reactive: true,
      track_hover: true,
      x_expand: true,
    });
    for (const child of [this._prefix, this._login, this._count, this._button]) this.actor.add_child(child);
    this.actor._ghRow = this;
    this._model = null;
  }

  get focusTarget() {
    return this._button;
  }

  get list() {
    return "hidden";
  }

  get stops() {
    return [this._button];
  }

  /** @param {import("./review-rows.js").HiddenAuthorRow} model */
  update(model) {
    this._model = model;
    this._prefix.text = model.label;
    this._login.text = model.login;
    this._count.text = model.count;
    this._button.label = t("reviewTab.unhide");
    this._button.accessible_name = `${t("reviewTab.unhide")}: ${model.label} ${model.login}`;
  }
}

/** A hidden PR: a link to it (repo #number, title) with «Вернуть». */
class HiddenPrRow {
  constructor(ctx) {
    this._ctx = ctx;
    this._ref = tipLabel(ctx.tooltips, { style_class: "gh-pr-watcher-hid-ref" }, () => this._model?.repo ?? "");
    this._title = ellipsized({ style_class: "gh-pr-watcher-hid-title", x_expand: true });
    this._button = textButton();
    this._button.connect("clicked", () => ctx.actions.unhide(this._model.prKey));
    const box = new St.BoxLayout({ style_class: "gh-pr-watcher-hid-box", x_expand: true });
    for (const child of [this._ref, this._title, this._button]) box.add_child(child);
    this.actor = new St.Button({
      style_class: "button flat gh-pr-watcher-hid gh-pr-watcher-hid-pr",
      can_focus: true,
      x_expand: true,
      child: box,
      button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO,
    });
    this.actor.accessible_role = Atk.Role.LINK;
    this.actor._ghRow = this;
    this.actor.connect("clicked", (_button, mouseButton) => {
      const target = eventTarget();
      if (target && this._button.contains(target)) return;
      ctx.actions.open(this._model.url, !inBackground(mouseButton));
    });
    this._model = null;
  }

  get focusTarget() {
    return this.actor;
  }

  get list() {
    return "hidden";
  }

  get stops() {
    return [this.actor, this._button];
  }

  /** @param {import("./review-rows.js").HiddenPrRow} model */
  update(model) {
    this._model = model;
    this._ref.text = model.ref;
    this._title.text = model.title;
    this._button.label = t("reviewTab.unhide");
    this._button.accessible_name = `${t("reviewTab.unhide")}: ${model.ref}`;
    this.actor.accessible_name = `${model.ref}, ${model.title}`;
    this.actor.accessible_description = t("links.openOnGithub");
  }
}

/** "No PRs are waiting for your review" with a green check. */
class DoneRow {
  constructor(ctx) {
    this._label = new St.Label({ style_class: "gh-pr-watcher-empty-text", x_align: Clutter.ActorAlign.CENTER });
    this._label.clutter_text.line_wrap = true;
    this._label.clutter_text.line_alignment = Pango.Alignment.CENTER;
    const icon = ctx.icons.icon("check", "gh-pr-watcher-done-icon");
    icon.x_align = Clutter.ActorAlign.CENTER;
    this.actor = new St.BoxLayout({
      style_class: "gh-pr-watcher-empty gh-pr-watcher-done",
      orientation: Clutter.Orientation.VERTICAL,
      x_expand: true,
    });
    this.actor.add_child(icon);
    this.actor.add_child(this._label);
    this.actor._ghRow = this;
  }

  get focusTarget() {
    return null;
  }

  /** @param {import("./review-rows.js").DoneRow} model */
  update(model) {
    this._label.text = model.text;
  }
}

const ROWS = {
  empty: EmptyRow,
  done: DoneRow,
  divider: DividerRow,
  review: ReviewRow,
  section: SectionRow,
  hint: HintRow,
  "hidden-author": HiddenAuthorRow,
  "hidden-pr": HiddenPrRow,
};

/**
 * The «На ревью» tab body for menu.js: the rows of the filtered view, the open sections kept in the
 * ui storage (reviewSections), hides with an undo, and the keyboard focus moving on after them.
 * @param {import("./menu.js").TabContext} ctx
 * @returns {import("./menu.js").MenuTab}
 */
export function createReviewTab(ctx) {
  const reviewUi = ctx.reviewUi;
  // Sections closed during the current search; a new query opens them again.
  const searchClosed = new Set();
  let query = null;
  let model = null;
  /** @type {import("./review-rows.js").ReviewListRow[]} */
  let rows = [];
  /** Where the focus goes on the next update: a row key and which of its parts. */
  let pending = null;

  const store = reviewActions({
    ui: reviewUi,
    send: (message) => ctx.send(message),
    reload: () => ctx.reload(),
    rerender: () => ctx.rerender(),
    data: () => (model?.loaded ? { ignored: model.ignored, hiddenAuthors: model.hiddenAuthors, reviewState: model.reviewState } : null),
  });

  /** After a keyboard action the focus goes to `key` (when it is still there after the update). */
  const focusNext = (key) => {
    pending = key ? { key, part: "row" } : null;
  };

  /** @type {ReviewRowActions} */
  const actions = {
    open: (url, active) => ctx.openReview(url, active),
    copy: (url) => ctx.copy(url),
    claude: (pr) => ctx.openClaude(claudeLinkFor(model.settings, pr, "review")),
    claudeShown: () => ctx.claudeShown(),
    hide(pr) {
      focusNext(viaKeyboard() ? nextFocusKey(rows, reviewKey(pr.key)) : null);
      void store.setHidden(pr.key, true);
      ctx.toast.show(t("reviewTab.hidden"), () => {
        pending = { key: reviewKey(pr.key), part: "row" };
        void store.setHidden(pr.key, false);
      });
    },
    hideAuthor(pr) {
      const login = String(pr.author);
      // The author's other rows go away too, so the focus moves to a row by someone else.
      focusNext(viaKeyboard() ? nextFocusKey(rows, reviewKey(pr.key), byOthers(login)) : null);
      void store.setAuthorHidden(login, true);
      ctx.toast.show(t("reviewTab.authorHidden", { login }), () => {
        pending = { key: reviewKey(pr.key), part: "author" };
        void store.setAuthorHidden(login, false);
      });
    },
    unhide(key) {
      focusNext(viaKeyboard() ? nextFocusKey(rows, hiddenPrKey(key)) : null);
      void store.setHidden(key, false);
    },
    unhideAuthor(login) {
      focusNext(viaKeyboard() ? nextFocusKey(rows, hiddenAuthorKey(login)) : null);
      void store.setAuthorHidden(login, false);
    },
    unhideAll: () => void store.unhideAll(),
    toggleSection(section, open) {
      // While searching the sections show open; closing one then is not remembered.
      if (model?.searching) {
        if (open) searchClosed.delete(section);
        else searchClosed.add(section);
      } else {
        if (open) reviewUi.openSections.add(section);
        else reviewUi.openSections.delete(section);
        saveReviewUi(reviewUi, ctx.ui);
      }
      ctx.rerender();
    },
    settings: (section) => ctx.openSettings(section),
    clearSearch: () => ctx.clearSearch(),
  };
  const list = new KeyedList({ icons: ctx.icons, tooltips: ctx.tooltips, actions }, ROWS);

  /** The section header of `row`'s list, or null. */
  const sectionOf = (row) => {
    const name = row?.list;
    return name && name !== "queue" ? list.row(`section:${name}`) : null;
  };

  return {
    actor: list.actor,
    update(next) {
      model = next;
      if (!next.loaded) {
        rows = [];
        return list.update(rows);
      }
      if (next.query !== query) searchClosed.clear();
      query = next.query;
      rows = reviewRows(next.reviewFound, {
        searching: next.searching,
        searchClosed,
        nothingFound: next.tab === "review" && next.nothingFound,
      });
      const fallback = list.update(rows);
      const want = pending;
      pending = null;
      // Only while the tab shows: an undo from «Мои PR» (Ctrl+Z) leaves the focus where it is.
      if (want && next.tab === "review") {
        const row = list.row(want.key);
        const target = want.part === "author" ? row?.authorButton : row?.focusTarget;
        if (target) return target;
      }
      return fallback;
    },
    items: () => list.items(),
    rowOf: (actor) => list.rowOf(actor),
    /** The row widget with `key` (review-rows.js keys), or null; the devkit screenshots use it. */
    row: (key) => list.row(key),
    arrow(key, focus) {
      const row = list.rowOf(focus);
      if (row instanceof SectionRow) {
        const action = groupArrow(key, row.open);
        if (action === "open" || action === "close") actions.toggleSection(row.section, action === "open");
        else if (action === "first-child") {
          for (let next = list.after(row); next && sectionOf(next) === row; next = list.after(next)) {
            if (next.focusTarget) {
              next.focusTarget.grab_key_focus();
              break;
            }
          }
        }
        return true;
      }
      if (row && "stops" in row) {
        // → walks along the row's buttons, ← walks back and then up to the section header.
        const stops = row.stops;
        const at = stops.indexOf(focus);
        const target = key === "Right" ? stops[at + 1] : stops[at - 1];
        if (target) target.grab_key_focus();
        else if (key === "Left") sectionOf(row)?.focusTarget.grab_key_focus();
        return true;
      }
      return false;
    },
    destroy: () => list.destroy(),
  };
}

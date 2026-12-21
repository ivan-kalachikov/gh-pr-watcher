// A list of rows updated by key (Vue's keyed v-for), shared by the two tabs, and the empty state
// row both of them show (EmptyState.vue). A storage change keeps focus, hover and scroll.
import Clutter from "gi://Clutter";
import Pango from "gi://Pango";
import St from "gi://St";
import { focusAfterUpdate } from "./rows.js";

/**
 * A row widget: `actor` (marked with `_ghRow`), `update(model)`, and `focusTarget` (the actor ↑/↓
 * focus, or null when the row takes no focus).
 * @typedef {{ actor: Clutter.Actor, update: (model: any) => void, focusTarget: Clutter.Actor | null }} ListRow
 */

/** The rows of one list, updated by key. */
export class KeyedList {
  /**
   * @param {any} ctx passed to each row's constructor
   * @param {Record<string, new (ctx: any) => ListRow>} kinds row class by model kind
   */
  constructor(ctx, kinds) {
    this._ctx = ctx;
    this._kinds = kinds;
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-rows", orientation: Clutter.Orientation.VERTICAL, x_expand: true });
    /** @type {Map<string, { kind: string, row: ListRow }>} */
    this._rows = new Map();
    this._order = [];
  }

  /**
   * @param {{ kind: string, key: string }[]} rows
   * @returns {Clutter.Actor | null | undefined} undefined, or when the focused row went away the
   *   actor to focus instead (null: nothing left, the menu focuses something above the list)
   */
  update(rows) {
    const before = this._order;
    const focused = this.focusedKey();
    const next = new Map();
    rows.forEach((model, index) => {
      let entry = this._rows.get(model.key);
      if (entry && entry.kind !== model.kind) {
        entry.row.actor.destroy();
        entry = undefined;
      }
      if (!entry) entry = { kind: model.kind, row: new this._kinds[model.kind](this._ctx) };
      entry.row.update(model);
      next.set(model.key, entry);
      const actor = entry.row.actor;
      if (actor.get_parent() !== this.actor) this.actor.insert_child_at_index(actor, index);
      else if (this.actor.get_child_at_index(index) !== actor) this.actor.set_child_at_index(actor, index);
    });
    for (const [key, entry] of this._rows) if (!next.has(key)) entry.row.actor.destroy();
    this._rows = next;
    this._order = rows.map((r) => r.key);

    if (focused !== null && !next.has(focused)) {
      const key = focusAfterUpdate(before, this._order, focused);
      const target = key === null ? null : next.get(key)?.row.focusTarget;
      return target ?? null; // the menu focuses it (or something above the list)
    }
    return undefined;
  }

  /** Focus targets of the rows, top to bottom. */
  items() {
    return this._order.map((key) => this._rows.get(key)?.row.focusTarget).filter((actor) => actor && actor.visible);
  }

  /** The row object with `key`, or null. */
  row(key) {
    return this._rows.get(key)?.row ?? null;
  }

  /** The row object owning `actor` (a row or something inside it), or null. */
  rowOf(actor) {
    for (let a = actor; a && a !== this.actor; a = a.get_parent()) if (a._ghRow) return a._ghRow;
    return null;
  }

  /** The key of `row`, or null. */
  keyOf(row) {
    for (const [key, entry] of this._rows) if (entry.row === row) return key;
    return null;
  }

  /** The row object right after `row`, or null. */
  after(row) {
    const at = this._order.findIndex((key) => this._rows.get(key)?.row === row);
    return at > -1 ? (this._rows.get(this._order[at + 1])?.row ?? null) : null;
  }

  /** The key of the row that holds the keyboard focus, or null. */
  focusedKey() {
    const focus = global.stage.get_key_focus();
    const row = focus && this.actor.contains(focus) ? this.rowOf(focus) : null;
    return row ? this.keyOf(row) : null;
  }

  destroy() {
    this.actor.destroy();
    this._rows.clear();
  }
}

/** A centred note with an optional button (EmptyState.vue). */
export class EmptyRow {
  /** @param {{ actions: { settings: (section: string | null) => void, clearSearch: () => void } }} ctx */
  constructor(ctx) {
    this._label = new St.Label({ style_class: "gh-pr-watcher-empty-text", x_align: Clutter.ActorAlign.CENTER });
    this._label.clutter_text.line_wrap = true;
    this._label.clutter_text.line_alignment = Pango.Alignment.CENTER;
    this._button = new St.Button({ style_class: "button gh-pr-watcher-empty-button", can_focus: true, x_align: Clutter.ActorAlign.CENTER });
    this._button.connect("clicked", () => {
      const button = this._model?.button;
      if (button?.action === "settings") ctx.actions.settings(button.section ?? null);
      else if (button?.action === "clear-search") ctx.actions.clearSearch();
    });
    this.actor = new St.BoxLayout({ style_class: "gh-pr-watcher-empty", orientation: Clutter.Orientation.VERTICAL, x_expand: true });
    this.actor.add_child(this._label);
    this.actor.add_child(this._button);
    this.actor._ghRow = this;
    this._model = null;
  }

  get focusTarget() {
    return this._button.visible ? this._button : null;
  }

  /** @param {import("./rows.js").EmptyRow} model */
  update(model) {
    this._model = model;
    this._label.text = model.text;
    this._button.visible = Boolean(model.button);
    if (model.button) {
      this._button.label = model.button.label;
      if (model.button.action === "settings") this._button.add_style_class_name("default");
      else this._button.remove_style_class_name("default");
    }
  }
}

// Per-repository rows (components/options/RepoRows.vue): one row for every repo of `sources`
// (these cannot be removed), then the others that have a value; an «owner/name» entry adds one
// (exact names only). Used for the approvals (Review) and the folders (Claude). The row widget
// itself comes from the page: a spin row, an entry row.
import Adw from "gi://Adw";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";
import { addRepoRow, removeRepoValue, repoRows, setRepoValue } from "../../../lib/options-view.js";
import { rowKeys } from "./repo-values.js";
import { escape, rowButton, setLabel } from "./widgets.js";

/**
 * @typedef {{ repo: string, owner: string, name: string, value: string, removable: boolean }} RepoRow
 * @typedef {{ row: Gtk.ListBoxRow, show: (value: string) => void, focus: () => void, dispose?: () => void }} RowHandle
 *   show: the form's value (the widget is set only when it differs); focus: where typing goes
 */

/**
 * @param {import("./window.js").PageContext} ctx
 * @param {{
 *   sources: () => string[],
 *   values: (form: import("./form.js").SettingsForm) => Record<string, string>,
 *   setValues: (form: import("./form.js").SettingsForm, values: Record<string, string>) => void,
 *   createRow: (row: RepoRow, edit: (value: string) => void) => RowHandle,
 *   emptyText?: string,
 * }} options emptyText: a dictionary key, shown while there is no row
 * @returns {{ list: Gtk.ListBox, sync: () => void, dispose: () => void }}
 */
export function buildRepoRows(ctx, options) {
  const { model, texts } = ctx;
  const values = () => options.values(model.form);
  let syncing = false; // set while widgets are filled from the form: their signals are not edits

  const list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ["boxed-list"] });

  const emptyRow = options.emptyText ? new Adw.ActionRow({ css_classes: ["dim-label"], visible: false }) : null;
  if (emptyRow && options.emptyText) {
    const key = options.emptyText;
    texts.bind(() => (emptyRow.title = escape(t(key))));
  }

  // «Add a repository manually»: owner/name, Enter or Add.
  const addRow = new Adw.EntryRow();
  const addButton = new Gtk.Button({ valign: Gtk.Align.CENTER, css_classes: ["flat"] });
  addRow.add_suffix(addButton);
  texts.bind(() => {
    addRow.title = escape(t("repoEdit.addLabel"));
    addButton.label = t("repoEdit.add");
  });

  const errorRow = new Adw.ActionRow({ visible: false, use_markup: false, css_classes: ["error"] });
  errorRow.add_prefix(new Gtk.Image({ icon_name: "dialog-error-symbolic", valign: Gtk.Align.CENTER }));
  /** @type {(() => string) | null} */
  let error = null;
  const showError = (next) => {
    error = next;
    errorRow.visible = Boolean(error);
    errorRow.title = error?.() ?? "";
    if (error) addRow.add_css_class("error");
    else addRow.remove_css_class("error");
  };
  texts.bind(() => (errorRow.title = error?.() ?? ""));

  /** @type {Map<string, RowHandle>} */
  let handles = new Map();
  /** @type {string[]} */
  let shown = [];

  const edit = (repo, value) => {
    if (!syncing) model.update((form) => options.setValues(form, setRepoValue(options.values(form), repo, value)));
  };

  const remove = (repo) => {
    const at = shown.findIndex((key) => key === repo.toLowerCase());
    model.update((form) => options.setValues(form, removeRepoValue(options.values(form), repo)));
    const next = [...handles.values()];
    (next[Math.min(at, next.length - 1)]?.focus ?? (() => addRow.grab_focus()))();
  };

  /** @param {RepoRow} row */
  const make = (row) => {
    const handle = options.createRow(row, (value) => edit(row.repo, value));
    if (row.removable) {
      const button = rowButton("window-close-symbolic", () => remove(row.repo));
      const unbind = texts.bind(() => setLabel(button, t("repoEdit.remove", { repo: row.repo })));
      /** @type {any} */ (handle.row).add_suffix(button);
      const dispose = handle.dispose;
      handle.dispose = () => {
        unbind();
        dispose?.();
      };
    }
    return handle;
  };

  /** Rows for what the form holds now; widgets of rows that stay are kept. */
  const sync = () => {
    const rows = repoRows(options.sources(), values());
    const keys = rowKeys(rows);
    if (keys.join("\n") !== shown.join("\n")) {
      /** @type {Map<string, RowHandle>} */
      const next = new Map();
      list.remove_all();
      rows.forEach((row, i) => {
        const handle = handles.get(keys[i]) ?? make(row);
        next.set(keys[i], handle);
        list.append(handle.row);
      });
      for (const [key, handle] of handles) if (!next.has(key)) handle.dispose?.();
      handles = next;
      shown = keys;
      if (emptyRow) {
        emptyRow.visible = rows.length === 0;
        list.append(emptyRow);
      }
      list.append(addRow);
      list.append(errorRow);
    }
    syncing = true;
    try {
      rows.forEach((row, i) => handles.get(keys[i])?.show(row.value));
    } finally {
      syncing = false;
    }
  };

  const addTyped = () => {
    const typed = addRow.text;
    const result = addRepoRow(values(), options.sources(), typed);
    if (!result) return;
    if ("error" in result) {
      // The text follows the language: ask again with what was typed.
      showError(() => {
        const again = addRepoRow(values(), options.sources(), typed);
        return again && "error" in again ? again.error : "";
      });
      return;
    }
    showError(null);
    if (result.values !== values()) model.update((form) => options.setValues(form, result.values));
    addRow.text = "";
    sync();
    const key = result.repo.toLowerCase();
    [...handles.entries()].find(([k]) => k === key || k === `${key} fixed`)?.[1].focus();
  };
  addRow.connect("entry-activated", addTyped);
  addButton.connect("clicked", addTyped);
  addRow.connect("changed", () => {
    if (error) showError(null);
  });

  sync();
  const unsubscribe = model.onChange((event) => {
    if (event === "load" || event === "change") sync();
  });

  return {
    list,
    sync,
    dispose: () => {
      unsubscribe();
      for (const handle of handles.values()) handle.dispose?.();
    },
  };
}

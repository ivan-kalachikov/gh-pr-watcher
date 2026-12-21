// The repository picker (components/options/RepoPicker.vue) in libadwaita: the selected repos as a
// list with remove buttons, a search field, the suggestions in a scrolled card (tags, an add
// button, «GitHub search» above the search results) and a status line. The My PRs and Review
// pages each make one; the state of each lives in its own picker-model.js.
//
// Keyboard: Enter in the search adds the first row; ↓ goes to the rows, ↑ from the first row back
// to the search; Enter or Space on a row adds it and the focus stays where the row was.
import Adw from "gi://Adw";
import Gdk from "gi://Gdk?version=4.0";
import Gtk from "gi://Gtk?version=4.0";
import { getLanguage, t } from "../../../lib/i18n.js";
import { searchRepositories } from "../../../lib/github.js";
import { toggleRepo } from "../../../lib/repos.js";
import { createPickerModel } from "./picker-model.js";
import { escape, repoMarkup, rowButton, setLabel } from "./widgets.js";

/** The tallest the suggestion card gets before it scrolls (about six rows). */
const LIST_HEIGHT = 340;
/** Rows kept for reuse while typing; past this, the ones not on screen are dropped. */
const CACHE_LIMIT = 400;

/**
 * @param {import("./window.js").PageContext} ctx
 * @param {{
 *   title: string,
 *   hint: string,
 *   counts: "mine" | "review",
 *   loadSuggestions: (token: string) => Promise<any>,
 *   noToken: string,
 *   loading: string,
 *   get: (form: import("./form.js").SettingsForm) => string[],
 *   set: (form: import("./form.js").SettingsForm, repos: string[]) => void,
 * }} options title, hint, noToken and loading are dictionary keys
 * @returns {{ group: Adw.PreferencesGroup, dispose: () => void }}
 */
export function buildRepoPicker(ctx, options) {
  const { model, texts } = ctx;
  const picker = createPickerModel({
    counts: options.counts,
    loadSuggestions: (token) => options.loadSuggestions(token),
    searchRepositories: (token, search) => searchRepositories(token, search),
    texts: { noToken: () => t(options.noToken), loading: () => t(options.loading) },
  });
  const selected = () => options.get(model.form);

  const group = new Adw.PreferencesGroup();
  texts.bind(() => {
    group.title = t(options.title);
    group.description = t(options.hint);
  });
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 });
  group.add(box);

  // ── Selected ─────────────────────────────────────────────────────────────────────────────
  const chosenList = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ["boxed-list"] });
  box.append(chosenList);
  /** @type {Gtk.Button[]} */
  let removeButtons = [];

  const remove = (id, at) => {
    model.update((form) => options.set(form, toggleRepo(options.get(form), id)));
    // The focus goes to the next remove button, or to the search when the list runs out.
    (removeButtons[Math.min(at, removeButtons.length - 1)] ?? search).grab_focus();
  };

  const drawSelected = () => {
    chosenList.remove_all();
    const ids = selected();
    if (!ids.length) {
      const empty = new Adw.ActionRow({ title: escape(t("picker.nothingSelected")), css_classes: ["dim-label"] });
      chosenList.append(empty);
    }
    removeButtons = ids.map((id, at) => {
      const all = id.endsWith("/*");
      const row = new Adw.ActionRow({ title: repoMarkup(id), subtitle: all ? escape(t("repoTag.allRepos")) : "" });
      const button = rowButton("window-close-symbolic", () => remove(id, at));
      setLabel(button, t("repoEdit.remove", { repo: id }));
      row.add_suffix(button);
      chosenList.append(row);
      return button;
    });
  };

  // ── Search ───────────────────────────────────────────────────────────────────────────────
  const search = new Gtk.SearchEntry({ hexpand: true });
  texts.bind(() => {
    search.placeholder_text = t("picker.searchPlaceholder");
    search.update_property([Gtk.AccessibleProperty.LABEL], [t(options.title)]);
  });
  box.append(search);

  // ── Suggestions ──────────────────────────────────────────────────────────────────────────
  const list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ["boxed-list"] });
  const scroller = new Gtk.ScrolledWindow({
    hscrollbar_policy: Gtk.PolicyType.NEVER,
    propagate_natural_height: true,
    max_content_height: LIST_HEIGHT,
    css_classes: ["card", "ghw-suggestions"],
    overflow: Gtk.Overflow.HIDDEN,
    child: new Gtk.Viewport({ scroll_to_focus: true, child: list }),
  });
  box.append(scroller);

  // «GitHub search» above the first search result.
  /** @type {Gtk.ListBoxRow | null} */
  let firstRemote = null;
  list.set_header_func((row) => {
    if (row !== firstRemote) {
      if (row.get_header()) row.set_header(null);
      return;
    }
    const header = new Gtk.Label({
      label: t("picker.githubResults"),
      xalign: 0,
      margin_top: 10,
      margin_bottom: 6,
      margin_start: 12,
      css_classes: ["heading", "dim-label"],
    });
    row.set_header(header);
  });

  // ── Status ───────────────────────────────────────────────────────────────────────────────
  const statusBox = new Gtk.Box({ spacing: 8, css_classes: ["ghw-status"], visible: false });
  const spinner = new Adw.Spinner({ valign: Gtk.Align.CENTER });
  const statusIcon = new Gtk.Image({ icon_name: "dialog-warning-symbolic", valign: Gtk.Align.START, css_classes: ["warning"] });
  const statusLabel = new Gtk.Label({ xalign: 0, wrap: true, hexpand: true, selectable: true, css_classes: ["dim-label"] });
  statusBox.append(spinner);
  statusBox.append(statusIcon);
  statusBox.append(statusLabel);
  box.append(statusBox);

  /** @type {Map<string, { row: Adw.ActionRow, sig: string }>} */
  const cache = new Map();
  /** @type {Adw.ActionRow[]} */
  let rows = [];

  /** Adds a suggested repo; with `focusNext`, the focus stays where the row was. */
  const add = (id, focusNext) => {
    const at = rows.findIndex((row) => row._ghwRepo === id);
    model.update((form) => options.set(form, toggleRepo(options.get(form), id)));
    if (!focusNext) return;
    (rows[Math.min(at, rows.length - 1)] ?? search).grab_focus();
  };

  const tagWidget = (tag) => {
    if (tag.icon) {
      const lock = new Gtk.Image({ icon_name: "changes-prevent-symbolic", valign: Gtk.Align.CENTER, css_classes: ["dim-label"] });
      setLabel(lock, tag.title ?? "");
      return lock;
    }
    return new Gtk.Label({ label: tag.text, valign: Gtk.Align.CENTER, css_classes: tag.accent ? ["ghw-tag", "accent"] : ["ghw-tag"] });
  };

  /** @param {import("./picker-model.js").PickerRow} item */
  const suggestionRow = (item) => {
    const sig = JSON.stringify([getLanguage(), item.description, item.tags]);
    const cached = cache.get(item.id);
    if (cached?.sig === sig) return cached.row;
    const row = new Adw.ActionRow({
      title: repoMarkup(item.id),
      subtitle: item.description ? escape(item.description) : "",
      title_lines: 1,
      subtitle_lines: 1,
    });
    row._ghwRepo = item.id;
    for (const tag of item.tags) row.add_suffix(tagWidget(tag));
    const button = rowButton("list-add-symbolic", () => add(item.id, true));
    setLabel(button, t("repoEdit.add"));
    row.add_suffix(button);
    row.activatable_widget = button;
    cache.set(item.id, { row, sig });
    return row;
  };

  const drawStatus = (status) => {
    statusBox.visible = Boolean(status);
    if (!status) return;
    spinner.visible = status.kind === "busy";
    statusIcon.visible = status.kind === "error";
    statusLabel.label = status.text();
  };

  let drawn = { version: -1, selected: "\0" };
  /** Draws what changed: the selected list, the suggestion rows, the status. */
  const draw = (force = false) => {
    const ids = selected();
    const selectedKey = ids.join("\n");
    if (!force && drawn.version === picker.version && drawn.selected === selectedKey) return;
    if (force || drawn.selected !== selectedKey) drawSelected();
    drawn = { version: picker.version, selected: selectedKey };

    const view = picker.view(ids);
    const next = view.rows.map(suggestionRow);
    const focused = rows.find((row) => row.has_focus || row.get_focus_child());
    if (force || next.length !== rows.length || next.some((row, i) => row !== rows[i])) {
      list.remove_all();
      for (const row of next) list.append(row);
    }
    rows = next;
    firstRemote = view.firstRemote >= 0 ? rows[view.firstRemote] : null;
    list.invalidate_headers();
    scroller.visible = rows.length > 0;
    // A page taller than the window gives its rows their minimum height (the page's viewport
    // scrolls by minimum): ask for the rows' whole height as the minimum, up to the cap.
    const [, natural] = list.measure(Gtk.Orientation.VERTICAL, -1);
    scroller.min_content_height = Math.min(LIST_HEIGHT, natural);
    if (focused && rows.includes(focused)) focused.grab_focus();
    drawStatus(view.status);

    if (cache.size > CACHE_LIMIT) {
      for (const [id, { row }] of cache) if (!rows.includes(row)) cache.delete(id);
    }
  };

  // ── Input ────────────────────────────────────────────────────────────────────────────────
  // Chrome searches with the token as typed (unsaved); the suggestions use the committed one.
  search.connect("changed", () => picker.setQuery(search.text, model.form.token.trim()));
  search.connect("activate", () => {
    if (rows[0]) add(rows[0]._ghwRepo, false);
  });
  search.connect("stop-search", () => {
    if (search.text) search.text = "";
  });
  const keys = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  keys.connect("key-pressed", (_controller, keyval) => {
    if (keyval !== Gdk.KEY_Down || !rows[0]) return false;
    rows[0].grab_focus();
    return true;
  });
  search.add_controller(keys);
  list.connect("keynav-failed", (_list, direction) => {
    if (direction !== Gtk.DirectionType.UP) return false;
    search.grab_focus();
    return true;
  });

  // ── Wiring ───────────────────────────────────────────────────────────────────────────────
  const reload = () => {
    picker
      .reload(model.appliedToken, { tokenUnknown: model.tokenUnknown() })
      .catch((error) => console.error("gh-pr-watcher: cannot load repository suggestions", error));
  };
  const unsubscribePicker = picker.onChange(() => {
    if (!ctx.closed()) draw();
  });
  const unsubscribeModel = model.onChange((event) => {
    if (event === "token" || event === "load" || event === "keyring") reload();
    if (event === "load" || event === "change") draw();
  });
  const unbindTexts = texts.bind(() => draw(true));
  reload();

  return {
    group,
    dispose: () => {
      // A JS header function left on the list would be called while GJS shuts down.
      list.set_header_func(null);
      unsubscribePicker();
      unsubscribeModel();
      unbindTexts();
      picker.dispose();
      cache.clear();
    },
  };
}

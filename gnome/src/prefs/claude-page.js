// The Claude page (Chrome's Claude tab): the three prompts «Open in Claude» uses (an empty one is
// the language's default, shown dimmed in its place), and a folder per repository.
import Adw from "gi://Adw";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import Pango from "gi://Pango";
import { getLanguage, t } from "../../../lib/i18n.js";
import { defaultPrompts } from "../../../lib/settings.js";
import { buildRepoRows } from "./repo-rows.js";
import { folderPath, folderSources, isFolderPath } from "./repo-values.js";
import { code, hintLabel, markupMessage, repoMarkup, rowButton, setLabel } from "./widgets.js";

Gio._promisify(Gtk.FileDialog.prototype, "select_folder", "select_folder_finish");

const PROMPT_PLACEHOLDERS = ["url", "title", "repo", "number", "author"];

/** @type {["reviewPrompt" | "rereviewPrompt" | "ownPrompt", "review" | "rereview" | "own", string | null][]} */
const PROMPTS = [
  ["reviewPrompt", "review", null],
  ["rereviewPrompt", "rereview", "claudeSettings.rereviewHint"],
  ["ownPrompt", "own", null],
];

const dismissed = (error) => error instanceof GLib.Error && error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED);

/**
 * @param {Adw.PreferencesPage} page
 * @param {import("./window.js").PageContext} ctx
 * @returns {import("./window.js").PageHandle}
 */
export function buildClaudePage(page, ctx) {
  const { model, texts } = ctx;
  let syncing = false;

  // ── Prompts ──────────────────────────────────────────────────────────────────────────────
  const promptsGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    promptsGroup.title = t("claudeSettings.promptsTitle");
    promptsGroup.description = t("claudeSettings.promptsHint");
  });
  const promptList = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ["boxed-list"] });
  promptsGroup.add(promptList);

  const editors = PROMPTS.map(([field, kind, hintKey]) => {
    const row = new Adw.PreferencesRow({ activatable: false, focusable: false, css_classes: ["ghw-prompt"] });
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 4,
      margin_top: 8,
      margin_bottom: 10,
      margin_start: 12,
      margin_end: 12,
    });
    const title = new Gtk.Label({ xalign: 0, css_classes: ["caption", "dim-label"] });
    const view = new Gtk.TextView({ wrap_mode: Gtk.WrapMode.WORD_CHAR, accepts_tab: false, hexpand: true, height_request: 44 });
    // The default prompt, dimmed where the text would be, while the prompt is empty.
    const fallback = new Gtk.Label({
      xalign: 0,
      yalign: 0,
      wrap: true,
      wrap_mode: Pango.WrapMode.WORD_CHAR, // as the text view wraps
      can_target: false,
      css_classes: ["ghw-prompt-default"],
    });
    const overlay = new Gtk.Overlay({ child: view });
    overlay.add_overlay(fallback);
    box.append(title);
    box.append(overlay);
    /** @type {Gtk.Label | null} */
    let hint = null;
    if (hintKey) {
      hint = new Gtk.Label({ xalign: 0, wrap: true, css_classes: ["caption", "dim-label"] });
      box.append(hint);
    }
    row.child = box;
    // A click anywhere in the row starts typing.
    const click = new Gtk.GestureClick();
    click.connect("released", () => view.grab_focus());
    row.add_controller(click);
    promptList.append(row);

    texts.bind(() => {
      title.label = t(`claudeSettings.${field}`);
      fallback.label = defaultPrompts(getLanguage())[kind];
      view.update_property([Gtk.AccessibleProperty.LABEL], [t(`claudeSettings.${field}`)]);
      if (hint && hintKey) hint.label = t(hintKey);
    });
    const buffer = view.buffer;
    buffer.connect("changed", () => {
      fallback.visible = !buffer.text;
      if (!syncing) model.update((form) => (form.claude[field] = buffer.text));
    });
    return {
      show: () => {
        const text = model.form.claude[field];
        if (buffer.text !== text) buffer.text = text;
        fallback.visible = !text;
      },
    };
  });

  const placeholders = hintLabel({ markup: true });
  texts.bind(() =>
    placeholders.set_markup(markupMessage("claudeSettings.placeholders", Object.fromEntries(PROMPT_PLACEHOLDERS.map((name) => [name, code(`{${name}}`)])))),
  );
  promptsGroup.add(placeholders);
  page.add(promptsGroup);

  // ── Folders ──────────────────────────────────────────────────────────────────────────────
  const foldersGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    foldersGroup.title = t("claudeSettings.foldersTitle");
    foldersGroup.description = markupMessage("claudeSettings.foldersHint", { example: code("/home/me/src/vc-frontend") });
  });
  const folders = buildRepoRows(ctx, {
    sources: () => folderSources(model.form),
    values: (form) => form.claude.folders,
    setValues: (form, values) => (form.claude.folders = values),
    emptyText: "claudeSettings.foldersEmpty",
    createRow: ({ repo }, edit) => {
      const row = new Adw.EntryRow({ title: repoMarkup(repo) });
      let live = true; // false once the row is gone (removed here or by the picker)
      /** Marks a path Claude Desktop cannot use (not absolute), with the hint as the tooltip. */
      const mark = (ok) => {
        if (ok) row.remove_css_class("error");
        else row.add_css_class("error");
        row.tooltip_text = ok ? null : t("claudeSettings.foldersHint", { example: "/home/me/src/vc-frontend" });
      };
      row.connect("changed", () => {
        edit(row.text);
        if (row.has_css_class("error") && isFolderPath(row.text)) mark(true);
      });
      // On commit (Enter, leaving the row): ~ becomes the home folder, anything else relative is marked.
      const commit = () => {
        if (!live) return;
        const { path, ok } = folderPath(row.text, GLib.get_home_dir());
        if (path !== row.text) row.text = path;
        mark(ok);
      };
      row.connect("entry-activated", commit);
      const focus = new Gtk.EventControllerFocus();
      const leaveId = focus.connect("leave", commit); // disconnected on dispose, as in general-page.js
      row.add_controller(focus);
      const choose = rowButton("folder-open-symbolic", () => void chooseFolder(ctx, row, () => live));
      const unbind = texts.bind(() => {
        setLabel(choose, `${t("claudeSettings.folderLabel")} ${repo}`);
        if (row.has_css_class("error")) mark(false);
      });
      row.add_suffix(choose);
      return {
        row,
        show: (value) => {
          if (row.text !== value) row.text = value;
          mark(isFolderPath(value));
        },
        focus: () => row.grab_focus(),
        dispose: () => {
          live = false;
          focus.disconnect(leaveId);
          unbind();
        },
      };
    },
  });
  foldersGroup.add(folders.list);
  const noFolder = hintLabel();
  texts.bind(() => (noFolder.label = t("claudeSettings.noFolder")));
  foldersGroup.add(noFolder);
  page.add(foldersGroup);

  const sync = () => {
    syncing = true;
    try {
      for (const editor of editors) editor.show();
    } finally {
      syncing = false;
    }
  };
  sync();
  const unsubscribe = model.onChange((event) => {
    // "change" too: the default prompts follow a new language (followLanguage) through it.
    if (event === "load" || event === "change") sync();
  });

  return {
    dispose: () => {
      unsubscribe();
      folders.dispose();
    },
  };
}

/**
 * The folder chooser for a repo's row: starts in the folder typed there, if any. A row removed
 * while the dialog was open stays removed (setting its text would add the repo back).
 * @param {import("./window.js").PageContext} ctx
 * @param {Adw.EntryRow} row
 * @param {() => boolean} live
 */
async function chooseFolder(ctx, row, live) {
  const dialog = new Gtk.FileDialog({ modal: true });
  const typed = folderPath(row.text, GLib.get_home_dir()).path.trim();
  if (typed && GLib.path_is_absolute(typed) && GLib.file_test(typed, GLib.FileTest.IS_DIR)) {
    dialog.initial_folder = Gio.File.new_for_path(typed);
  }
  try {
    const folder = await dialog.select_folder(ctx.window, null);
    const path = folder?.get_path();
    if (path && !ctx.closed() && live() && row.get_root()) {
      row.text = path;
      row.grab_focus();
    }
  } catch (error) {
    if (!dismissed(error)) console.error("gh-pr-watcher: cannot choose a folder", error);
  }
}

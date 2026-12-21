// The backup group of the General page (Chrome's «Move settings» card): export the settings to a
// file, import one (also a file the Chrome extension made). The format and the import rules are in
// backup-io.js; this is the GTK side: file dialogs, the confirmation, the result line.
import Adw from "gi://Adw";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";
import { backupFileName, parseBackup } from "../../../lib/backup.js";
import { exportBackup, importBackup } from "../backup-io.js";
import { isKeyringError } from "./form.js";

Gio._promisify(Gtk.FileDialog.prototype, "save", "save_finish");
Gio._promisify(Gtk.FileDialog.prototype, "open", "open_finish");
Gio._promisify(Adw.AlertDialog.prototype, "choose", "choose_finish");
Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async", "replace_contents_finish");

// Devkit builds only (__GH_PR_WATCHER_DEV__, see gnome/vite.config.ts; release builds drop this
// code): GH_PR_WATCHER_DEV_BACKUP_FILE is a path that stands in for the file chooser, so the devkit
// can drive an export and an import without a portal.
const devFile = () => (__GH_PR_WATCHER_DEV__ ? GLib.getenv("GH_PR_WATCHER_DEV_BACKUP_FILE") : null);

const message = (error) => String(/** @type {any} */ (error)?.message ?? error);
const dismissed = (error) => error instanceof GLib.Error && error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED);
const cancelled = (error) => dismissed(error) || (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED));

/** @returns {Gtk.FileDialog} */
function fileDialog(title, initialName) {
  const filter = new Gtk.FileFilter({ name: "JSON" });
  filter.add_mime_type("application/json");
  filter.add_suffix("json");
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter });
  filters.append(filter);
  const dialog = new Gtk.FileDialog({ title, modal: true, filters, default_filter: filter });
  if (initialName) dialog.initial_name = initialName;
  return dialog;
}

/**
 * @param {import("./window.js").PageContext} ctx
 * @returns {Adw.PreferencesGroup}
 */
export function buildBackupGroup(ctx) {
  const { texts, window } = ctx;
  const group = new Adw.PreferencesGroup();
  texts.bind(() => {
    group.title = t("backup.title");
    group.description = t("backup.hint");
  });

  const withToken = new Adw.SwitchRow();
  texts.bind(() => {
    withToken.title = t("backup.withToken");
    withToken.subtitle = t("backup.tokenHint");
  });
  group.add(withToken);

  const exportRow = new Adw.ButtonRow({ start_icon_name: "document-save-symbolic" });
  texts.bind(() => (exportRow.title = t("backup.export")));
  group.add(exportRow);
  const importRow = new Adw.ButtonRow({ start_icon_name: "document-open-symbolic" });
  texts.bind(() => (importRow.title = t("backup.import")));
  group.add(importRow);

  // The result of the last action (Chrome's #backup-msg line).
  const resultRow = new Adw.ActionRow({ visible: false, use_markup: false, title_selectable: true });
  const resultIcon = new Gtk.Image({ valign: Gtk.Align.CENTER });
  resultRow.add_prefix(resultIcon);
  group.add(resultRow);
  /** @type {(() => string) | null} */
  let result = null;
  const show = (kind, text) => {
    result = text;
    resultRow.visible = Boolean(text);
    resultIcon.icon_name = kind === "ok" ? "object-select-symbolic" : "dialog-error-symbolic";
    resultIcon.css_classes = [kind === "ok" ? "success" : "error"];
    resultRow.title = text?.() ?? "";
  };
  texts.bind(() => (resultRow.title = result?.() ?? ""));

  let busy = false;
  const setBusy = (value) => {
    busy = value;
    exportRow.sensitive = !value;
    importRow.sensitive = !value;
  };
  const alive = () => !ctx.closed();

  /** The file to write: the chooser's, or the development stand-in. @returns {Promise<Gio.File | null>} */
  async function chooseSave() {
    const dev = devFile();
    if (dev) return Gio.File.new_for_path(dev);
    try {
      return await fileDialog(t("backup.export"), backupFileName()).save(window, null);
    } catch (error) {
      if (cancelled(error)) return null;
      throw error;
    }
  }
  async function chooseOpen() {
    const dev = devFile();
    if (dev) return Gio.File.new_for_path(dev);
    try {
      return await fileDialog(t("backup.import")).open(window, null);
    } catch (error) {
      if (cancelled(error)) return null;
      throw error;
    }
  }

  exportRow.connect("activated", async () => {
    if (busy) return;
    setBusy(true);
    try {
      const file = await chooseSave();
      if (!file || !alive()) return;
      let text;
      try {
        text = await exportBackup({ store: ctx.local, ui: ctx.ui, withToken: withToken.active });
      } catch (error) {
        console.error("gh-pr-watcher: cannot build the backup", error);
        show("error", () => t("gnomePrefs.backupWriteFailed", { error: message(error) }));
        return;
      }
      try {
        // PRIVATE: the file may hold the token, so only its owner reads it.
        await file.replace_contents_async(
          new TextEncoder().encode(text),
          null,
          false,
          Gio.FileCreateFlags.REPLACE_DESTINATION | Gio.FileCreateFlags.PRIVATE,
          null,
        );
      } catch (error) {
        if (alive()) show("error", () => t("gnomePrefs.backupWriteFailed", { error: message(error) }));
        return;
      }
      if (alive()) show("ok", () => t(JSON.parse(text).storage.settings?.token ? "backup.savedWithToken" : "backup.savedWithoutToken"));
    } finally {
      if (alive()) setBusy(false);
    }
  });

  importRow.connect("activated", async () => {
    if (busy) return;
    setBusy(true);
    try {
      const file = await chooseOpen();
      if (!file || !alive()) return;
      let text;
      try {
        const [bytes] = await file.load_contents_async(null);
        text = new TextDecoder().decode(bytes);
      } catch (error) {
        if (alive()) show("error", () => t("gnomePrefs.backupReadFailed", { error: message(error) }));
        return;
      }
      if (!alive()) return;
      // Look at the file before asking: a wrong file is said so at once (Chrome: parseBackup first).
      try {
        parseBackup(text);
      } catch (error) {
        // parseBackup words its error in the current language; asked again, it follows a change.
        show("error", () => {
          try {
            parseBackup(text);
          } catch (again) {
            return message(again);
          }
          return message(error);
        });
        return;
      }
      const dialog = new Adw.AlertDialog();
      dialog.heading = t("backup.title");
      dialog.body = t("backup.confirmImport");
      dialog.add_response("cancel", t("gnomePrefs.backupCancel"));
      dialog.add_response("import", t("gnomePrefs.backupImportButton"));
      dialog.set_response_appearance("import", Adw.ResponseAppearance.DESTRUCTIVE);
      dialog.default_response = "cancel";
      dialog.close_response = "cancel";
      if ((await dialog.choose(window, null)) !== "import" || !alive()) return;

      let keyringFailure = null;
      try {
        await importBackup(text, { store: ctx.local, ui: ctx.ui });
      } catch (error) {
        if (!isKeyringError(error)) {
          console.error("gh-pr-watcher: import failed", error);
          if (alive()) show("error", () => t("gnomePrefs.saveFailed", { error: message(error) }));
          return;
        }
        keyringFailure = error; // everything but the token came in
      }
      if (!alive()) return;
      try {
        await ctx.reload();
      } catch (error) {
        console.error("gh-pr-watcher: cannot reload after the import", error);
      }
      if (!alive()) return;
      if (keyringFailure) show("error", () => t("gnomePrefs.keyringSave"));
      else show("ok", () => t("gnomePrefs.backupImported"));
    } finally {
      if (alive()) setBusy(false);
    }
  });

  return group;
}

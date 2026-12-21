// Chrome's save bar for GTK: «You have unsaved changes» with Save, as a banner on top of every page
// while the form is dirty; the result of saving as a toast; Ctrl+S saves from anywhere.
import Adw from "gi://Adw";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";

/**
 * @param {{
 *   window: Adw.PreferencesWindow,
 *   pages: Adw.PreferencesPage[],
 *   texts: import("./texts.js").Texts,
 *   dirty: () => boolean,
 *   save: () => Promise<void>,
 * }} options
 * @returns {{ update(): void, saving(): boolean }}
 */
export function attachSaveBar({ window, pages, texts, dirty, save }) {
  let saving = false;

  const action = new Gio.SimpleAction({ name: "save", enabled: false });
  action.connect("activate", async () => {
    if (saving || !dirty()) return;
    saving = true;
    update();
    try {
      await save();
    } finally {
      saving = false;
      update();
    }
  });
  const group = new Gio.SimpleActionGroup();
  group.add_action(action);
  window.insert_action_group("prefs", group);

  const shortcuts = new Gtk.ShortcutController({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  shortcuts.add_shortcut(
    new Gtk.Shortcut({ trigger: Gtk.ShortcutTrigger.parse_string("<Control>s"), action: Gtk.NamedAction.new("prefs.save") }),
  );
  window.add_controller(shortcuts);

  // One banner per page (a widget has one parent); they all show the same state.
  const banners = pages.map((page) => {
    const banner = new Adw.Banner({ action_name: "prefs.save", button_style: Adw.BannerButtonStyle.SUGGESTED });
    texts.bind(() => {
      banner.title = t("optionsPage.unsaved");
      banner.button_label = t("optionsPage.save");
    });
    page.banner = banner;
    return banner;
  });

  function update() {
    const show = dirty();
    action.enabled = show && !saving;
    for (const banner of banners) banner.revealed = show;
  }
  update();

  return { update, saving: () => saving };
}

/** The toast each window shows now (and its handler): a new one replaces it instead of stacking up. */
const current = new WeakMap();

/**
 * Shows a toast over the window (the one before it, if still there, goes first).
 * @param {Adw.PreferencesWindow} window
 * @param {string} title
 * @param {number} [timeout] seconds
 */
export function toast(window, title, timeout = 5) {
  // A plain toast title is one ellipsized line; Chrome's notes are sentences, so they wrap.
  const label = new Gtk.Label({ label: title, wrap: true, max_width_chars: 64, justify: Gtk.Justification.CENTER });
  current.get(window)?.toast.dismiss();
  const next = new Adw.Toast({ custom_title: label, timeout });
  const handler = next.connect("dismissed", () => {
    if (current.get(window)?.toast === next) current.delete(window);
  });
  current.set(window, { toast: next, handler });
  window.add_toast(next);
}

/**
 * Dismisses the window's toast for good when the window closes: its JS handler must not run
 * while the garbage collector sweeps the toast later.
 * @param {Adw.PreferencesWindow} window
 */
export function clearToast(window) {
  const shown = current.get(window);
  if (!shown) return;
  current.delete(window);
  shown.toast.disconnect(shown.handler);
  shown.toast.dismiss();
}

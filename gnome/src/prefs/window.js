// The preferences window: one Adw.PreferencesPage per Chrome tab (OPTIONS_TABS order), the page
// from `optionsTab` first, setup marks, the save bar, and the language followed after a Save.
//
// Pages are built by PAGE_BUILDERS[tab](page, ctx); the backup group is added to General after it
// (see fillPreferences). A builder adds its groups to the page, edits settings through
// ctx.model.update(), registers its texts with ctx.texts.bind(), and returns { sync?, dispose? }.
import Adw from "gi://Adw";
import Gdk from "gi://Gdk?version=4.0";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import { getLanguage, resolveLanguage, setLanguage, t } from "../../../lib/i18n.js";
import { OPTIONS_TABS, openingTab, readOptionsTab, saveOptionsTab } from "../../../lib/options-view.js";
import { requestedPage } from "./page-request.js";
import { localeTag } from "../language.js";
import { createSoupFetch } from "../soup-fetch.js";
import { hasFetch, setFetch } from "../fetch.js";
import { dataDirs, openLocalStore, openUiStorage } from "../stores.js";
import { sendToShell } from "./dbus-client.js";
import { devFetch } from "./dev-fetch.js";
import { createSettingsForm, isKeyringError } from "./form.js";
import { buildBackupGroup } from "./backup.js";
import { buildClaudePage } from "./claude-page.js";
import { buildGeneralPage } from "./general-page.js";
import { buildMinePage } from "./mine-page.js";
import { buildReviewPage } from "./review-page.js";
import { saveFailure, setupNotes } from "./messages.js";
import { expandFolders } from "./repo-values.js";
import { attachSaveBar, clearToast, toast } from "./save-bar.js";
import { installStyle } from "./style.js";
import { createTexts } from "./texts.js";

/**
 * @typedef {{
 *   window: Adw.PreferencesWindow,
 *   model: ReturnType<typeof createSettingsForm>,
 *   texts: import("./texts.js").Texts,
 *   ui: Storage,
 *   files: ReturnType<typeof openLocalStore>["files"],
 *   local: ReturnType<typeof openLocalStore>["local"],
 *   sendToShell: typeof sendToShell,
 *   launch: (uri: string) => void,
 *   toast: (title: string) => void,
 *   reload: () => Promise<void>,
 *   closed: () => boolean,
 * }} PageContext
 * @typedef {{ sync?: () => void, dispose?: () => void, [more: string]: unknown }} PageHandle
 */

/** Page icons: the extension's own (icons/, added to the icon theme) where Adwaita has none. */
const PAGE_ICONS = {
  general: "preferences-system-symbolic",
  mine: "gh-pr-watcher-symbolic",
  review: "gh-pr-watcher-review-symbolic",
  claude: "gh-pr-watcher-claude-symbolic",
};

const PAGE_BUILDERS = {
  general: buildGeneralPage,
  mine: buildMinePage,
  review: buildReviewPage,
  claude: buildClaudePage,
};

const systemLanguage = () => localeTag(GLib.get_language_names()[0]);

/** The Adw.ViewStack the window keeps its pages in (for the needs-attention dot), or null. */
function pageStack(widget) {
  if (widget instanceof Adw.ViewStack) return widget;
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = pageStack(child);
    if (found) return found;
  }
  return null;
}

/**
 * Fills the window the Extensions app made for us (ExtensionPreferences.fillPreferencesWindow).
 * Resolves once the settings are read and every page is in place, so the window opens complete.
 * @param {Adw.PreferencesWindow} window
 * @param {{ path: string }} extension
 */
export async function fillPreferences(window, { path }) {
  // lib/github.js calls `fetch`, which the build binds to fetch.js (GJS has none, and nothing goes
  // on the process's globalThis). The process outlives a window: keep one.
  // (A devkit build may answer from a fixture file instead; release builds drop that code.)
  if (!hasFetch()) setFetch((__GH_PR_WATCHER_DEV__ ? devFetch() : null) ?? createSoupFetch());
  const display = Gdk.Display.get_default();
  if (display) {
    const theme = Gtk.IconTheme.get_for_display(display);
    const icons = GLib.build_filenamev([path, "icons"]);
    if (!theme.get_search_path().includes(icons)) theme.add_search_path(icons);
  }
  installStyle();
  window.set_default_size(720, 820);
  window.search_enabled = false;

  const { storeDir, uiDir } = dataDirs();
  const { files, local } = openLocalStore(storeDir, { unlock: true });
  let uiFiles;
  try {
    uiFiles = await openUiStorage(uiDir, { follow: true }); // the shell asks for pages through it
  } catch (error) {
    files.dispose();
    throw error;
  }
  const { ui } = uiFiles;
  const model = createSettingsForm(local);
  try {
    await model.load();
  } catch (error) {
    // The window shows the Extensions app's error page; nothing of ours stays behind.
    files.dispose();
    uiFiles.dispose();
    throw error;
  }

  const texts = createTexts();
  const showLanguage = (setting) => {
    const lang = resolveLanguage(setting, systemLanguage());
    if (lang === getLanguage()) return false;
    setLanguage(lang);
    model.followLanguage(); // default prompts in the shown language, without counting as a change
    return true;
  };
  showLanguage(model.form.language);

  let closed = false;
  /** @type {PageContext} */
  const ctx = {
    window,
    model,
    texts,
    ui,
    files,
    local,
    sendToShell,
    launch: (uri) => {
      new Gtk.UriLauncher({ uri }).launch(window, null, (launcher, result) => {
        try {
          launcher.launch_finish(result);
        } catch (error) {
          console.error(`gh-pr-watcher: cannot open ${uri}`, error);
        }
      });
    },
    toast: (title) => toast(window, title),
    /**
     * Reads the settings again and shows them (Chrome reloads the page after an import): every
     * page syncs on the model's "load" event, and the window follows a new language.
     */
    reload: async () => {
      await model.load();
      if (showLanguage(model.form.language)) texts.refresh();
    },
    closed: () => closed,
  };

  /** @type {Record<string, Adw.PreferencesPage>} */
  const pages = {};
  /** @type {Record<string, PageHandle>} */
  const handles = {};
  for (const tab of OPTIONS_TABS) {
    const page = new Adw.PreferencesPage({ name: tab, icon_name: PAGE_ICONS[tab] });
    texts.bind(() => (page.title = t(`optionsTabs.${tab}`)));
    pages[tab] = page;
    handles[tab] = PAGE_BUILDERS[tab](page, ctx) ?? {};
    window.add(page);
  }
  pages.general.add(buildBackupGroup(ctx));

  // Setup marks (Chrome's «!» on a tab): the page's description says what is missing, and the
  // view switcher shows its needs-attention dot.
  const stack = pageStack(window);
  /** @type {Record<string, (() => string) | null>} */
  let notes = {};
  const showSetup = () => {
    notes = setupNotes(model.form, { tokenUnknown: model.tokenUnknown() });
    for (const tab of OPTIONS_TABS) {
      pages[tab].description = notes[tab]?.() ?? "";
      const stackPage = stack?.get_page(pages[tab]);
      if (stackPage) stackPage.needs_attention = Boolean(notes[tab]);
    }
  };
  texts.bind(() => {
    for (const tab of OPTIONS_TABS) pages[tab].description = notes[tab]?.() ?? "";
  });

  const saveBar = attachSaveBar({
    window,
    pages: OPTIONS_TABS.map((tab) => pages[tab]),
    texts,
    dirty: () => model.dirty(),
    save: async () => {
      // Saving commits the token field like Enter does (Ctrl+S inside it): suggestions follow.
      model.applyToken();
      // Folders are stored absolute: ~ expanded here too, wherever the focus is (Ctrl+S in a row).
      const folders = expandFolders(model.form.claude.folders, GLib.get_home_dir());
      if (folders !== model.form.claude.folders) model.update((form) => (form.claude.folders = folders));
      try {
        const settings = await model.save();
        if (showLanguage(settings.language)) texts.refresh();
        toast(window, t("optionsPage.saved"), 8);
      } catch (error) {
        // A keyring failure still stored everything but the token (the language too).
        if (isKeyringError(error) && showLanguage(model.settings().language)) texts.refresh();
        if (!isKeyringError(error)) console.error("gh-pr-watcher: cannot save the settings", error);
        toast(window, saveFailure(error)(), 8);
      }
    },
  });

  const unsubscribe = model.onChange((event) => {
    if (event !== "token") saveBar.update();
    if (event !== "token" && event !== "save") showSetup();
  });
  showSetup();

  window.visible_page_name = openingTab({ hash: "", stored: readOptionsTab(ui), token: model.form.token.trim() });
  // The stored page is the one shown (General without a token), so a request for another page
  // from the shell always changes it.
  saveOptionsTab(window.visible_page_name, ui);
  // «Open settings» in the menu while this window is open: the shell stores the page and presents
  // the window, which switches to it here.
  const unfollow = uiFiles.onExternalChange((changes) => {
    const tab = requestedPage(changes, window.visible_page_name);
    if (tab && !closed) window.visible_page_name = tab;
  });
  window.connect("notify::visible-page-name", () => {
    const tab = OPTIONS_TABS.find((name) => name === window.visible_page_name);
    if (tab) saveOptionsTab(tab, ui);
    // GTK hands the focus to the new page's first focusable widget: the «Save» of the unsaved
    // changes banner, where Space would save. Nothing focused is the calmer start.
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (!closed && window.get_focus()?.get_ancestor(Adw.Banner.$gtype)) window.set_focus(null);
      return GLib.SOURCE_REMOVE;
    });
  });
  // GTK focuses the first entry, the token field, and selects its text. Right while there is no
  // token (the cursor waits there), but with one, a keystroke would replace it.
  const mapped = window.connect("map", () => {
    window.disconnect(mapped);
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (closed) return GLib.SOURCE_REMOVE;
      if (window.visible_page_name !== "general") return GLib.SOURCE_REMOVE;
      if (!model.form.token && !model.tokenUnknown()) handles.general.focusToken?.();
      else handles.general.leaveToken?.();
      return GLib.SOURCE_REMOVE;
    });
  });

  window.connect("close-request", () => {
    if (closed) return false;
    closed = true;
    clearToast(window);
    unsubscribe();
    unfollow();
    for (const handle of Object.values(handles)) handle.dispose?.();
    texts.clear();
    files.dispose();
    uiFiles
      .flush()
      .catch((error) => console.error("gh-pr-watcher: ui flush failed", error))
      .finally(() => uiFiles.dispose());
    return false; // the window closes; unsaved edits are dropped, as on the Chrome page
  });
}

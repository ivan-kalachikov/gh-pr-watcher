// The Platform of platform/index.ts for the GNOME Shell process.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { createStore } from "./store-core.js";
import { openLocalStore, openUiStorage } from "./stores.js";
import { createNotifications } from "./notifications.js";
import { keyringMessage } from "./panel-badge.js";
import { saveOptionsTab } from "../../lib/options-view.js";

Gio._promisify(Gio.AppInfo, "launch_default_for_uri_async", "launch_default_for_uri_finish");

const NAME = "GitHub PR Watcher";

/** A listener set whose emit never lets one failing listener stop the rest. */
function emitter(label) {
  const listeners = new Set();
  return {
    on(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit(...args) {
      for (const listener of [...listeners]) {
        try {
          const result = listener(...args);
          if (result && typeof result.catch === "function") {
            result.catch((error) => console.error(`gh-pr-watcher: ${label} listener failed`, error));
          }
        } catch (error) {
          console.error(`gh-pr-watcher: ${label} listener failed`, error);
        }
      }
    },
    list: () => [...listeners],
    clear: () => listeners.clear(),
  };
}

/** store-core backend in memory: storage.session lives as long as the extension is enabled. */
function memoryBackend() {
  const texts = new Map();
  return {
    read: async (key) => texts.get(key) ?? null,
    write: async (key, text) => void texts.set(key, text),
    remove: async (key) => void texts.delete(key),
    list: async () => [...texts.keys()],
    watch: () => () => {},
  };
}

/** The extension's preferences window (the Extensions service's dialog, titled by the name), or null. */
function prefsWindow(extension) {
  const name = extension.metadata?.name;
  if (!name) return null;
  return (
    global.display
      .list_all_windows()
      .find(
        (window) =>
          window.get_title() === name &&
          [window.get_gtk_application_id?.(), window.get_wm_class()].includes("org.gnome.Shell.Extensions"),
      ) ?? null
  );
}

const WEB = /^https?:\/\//i;
const APP_LINK = /^claude:\/\//i;

/**
 * @param {{ extension: { uuid: string, path: string, metadata?: Record<string, any>, openPreferences(): void }, storeDir: string, uiDir: string }} options
 */
export async function createGnomePlatform({ extension, storeDir, uiDir }) {
  const { files, local } = openLocalStore(storeDir);
  const session = createStore(memoryBackend());
  let uiFiles;
  try {
    uiFiles = await openUiStorage(uiDir, { follow: true }); // an import in the preferences replaces it
  } catch (error) {
    files.dispose();
    session.dispose();
    throw error;
  }
  const { ui } = uiFiles;

  let disposed = false;
  const gicon = Gio.FileIcon.new(Gio.File.new_for_path(GLib.build_filenamev([extension.path, "icons", "gh-pr-watcher-symbolic.svg"])));
  const notifications = createNotifications({ title: NAME, gicon });

  // timer: GLib sources by name; a running one with the same period is kept, like chrome.alarms.
  const fired = emitter("timer");
  const timers = new Map(); // name → { id, periodMin }
  const stopTimer = (name) => {
    const timer = timers.get(name);
    if (timer) GLib.source_remove(timer.id);
    timers.delete(name);
  };

  const installed = emitter("onInstalled");
  const startup = emitter("onStartup");
  const messages = emitter("onMessage");

  // indicator: the core's badge and title, read by the panel indicator.
  const badge = { text: "", color: "", title: NAME };
  const badgeChanged = emitter("badge");

  const launch = async (uri) => {
    if (disposed) return;
    const context = global.create_app_launch_context(0, -1);
    await Gio.AppInfo.launch_default_for_uri_async(uri, context, null);
  };

  // A poll still running when the extension is disabled (a screen lock does that) must not store
  // what it gets afterwards: once fetch.js has no implementation that is a "fetch is not available" error,
  // which the menu would show after the next enable. Writes after dispose are dropped; the next
  // enable polls again from the state on disk.
  /** @param {import("../../platform/index").KeyValueStore} store */
  const untilDisposed = (store) => ({
    get: (keys) => store.get(keys),
    set: (items) => (disposed ? Promise.resolve() : store.set(items)),
    remove: (keys) => (disposed ? Promise.resolve() : store.remove(keys)),
    onChanged: (listener) => store.onChanged(listener),
  });

  /** @type {import("../../platform/index").Platform} */
  const platform = {
    storage: { local: untilDisposed(local), session: untilDisposed(session) },

    timer: {
      async ensure(name, periodMin) {
        if (disposed) return;
        if (timers.get(name)?.periodMin === periodMin) return;
        stopTimer(name);
        const seconds = Math.max(1, Math.round(periodMin * 60));
        const id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
          fired.emit(name);
          return GLib.SOURCE_CONTINUE;
        });
        timers.set(name, { id, periodMin });
      },
      async clear(name) {
        stopTimer(name);
      },
      onFire: fired.on,
    },

    notifications,

    open: {
      async url(url) {
        // `active: false` is up to the browser; only web pages open here.
        if (!WEB.test(String(url))) throw new Error(`Not a web link: ${url}`);
        await launch(String(url));
      },
      async appLink(url) {
        if (!APP_LINK.test(String(url))) throw new Error(`Not an app link: ${url}`);
        await launch(String(url));
      },
      async settings(section) {
        if (disposed) return;
        if (section) {
          saveOptionsTab(section, ui);
          await uiFiles.flush(); // the preferences read optionsTab when they start, or follow it when open
        }
        if (disposed) return;
        // GNOME Shell 50 refuses a second prefs window ("Already showing a prefs dialog") and
        // leaves the open one where it is: bring that one forward instead.
        const open = prefsWindow(extension);
        if (open) Main.activateWindow(open);
        else extension.openPreferences();
      },
    },

    indicator: {
      async setBadge({ text, color }) {
        badge.text = text;
        badge.color = color;
        if (!disposed) badgeChanged.emit({ ...badge });
      },
      async setTitle(title) {
        badge.title = title;
        if (!disposed) badgeChanged.emit({ ...badge });
      },
    },

    lifecycle: { onInstalled: installed.on, onStartup: startup.on },

    messaging: {
      async send(message) {
        for (const handler of messages.list()) {
          const reply = handler(message);
          if (reply !== undefined) return await reply;
        }
        throw new Error("no listener answered");
      },
      onMessage: messages.on,
    },

    clipboard: {
      async writeText(text) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, String(text));
      },
    },
  };

  return {
    platform,
    ui,
    /** storage.local without the keyring layer: for reads that do not need the token. */
    files,
    /** The last keyring failure, or null (see token-settings.js). */
    lastSecretError: () => local.lastSecretError(),
    /** The localized keyring error for the menu's status line, or null when the keyring works. */
    secretError: () => keyringMessage(local.lastSecretError()),
    gicon,
    /** Fires with { text, color, title } whenever the core sets the badge or the title. */
    onBadge: badgeChanged.on,
    /** Fires with { key: value | null } when another process changed ui keys (an import). */
    onUiChange: (listener) => uiFiles.onExternalChange(listener),
    /** Fires the lifecycle event for this enable(). */
    start(kind) {
      (kind === "installed" ? installed : startup).emit();
    },
    /** Undoes everything synchronously; the promise settles once pending ui writes are on disk. */
    dispose() {
      if (disposed) return Promise.resolve();
      disposed = true;
      for (const name of [...timers.keys()]) stopTimer(name);
      for (const e of [fired, installed, startup, messages, badgeChanged]) e.clear();
      notifications.dispose();
      files.dispose();
      session.dispose();
      const flushed = uiFiles.flush();
      uiFiles.dispose();
      return flushed.then(
        () => {},
        (error) => console.error("gh-pr-watcher: ui flush failed", error),
      );
    },
  };
}

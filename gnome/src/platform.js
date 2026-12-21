// The Platform of platform/index.ts for the GNOME Shell process.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";
import { createGioBackend } from "./gio-files.js";
import { createStore } from "./store-core.js";
import { createSecretStore } from "./secret-store.js";
import { withTokenStore } from "./token-settings.js";
import { createUiStorage } from "./ui-storage.js";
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

/**
 * localStorage substitute over ui/<key>.json (each file holds the value as a JSON string). Loaded
 * once, asynchronously; saves are queued per store and never block the caller.
 */
async function openUiStorage(dir) {
  // No file monitor: this process only needs what it writes itself after the initial load.
  const store = createStore({ ...createGioBackend(dir), watch: () => () => {} });
  const initial = Object.fromEntries(Object.entries(await store.get(null)).filter(([, v]) => typeof v === "string"));
  const ui = createUiStorage({
    load: () => initial,
    save: (key, value) => {
      const write = value === null ? store.remove(key) : store.set({ [key]: value });
      write.catch((error) => console.error(`gh-pr-watcher: cannot save ui key ${key}`, error));
    },
  });
  // A read queues behind every write already made, so awaiting it means they are on disk.
  return { ui, flush: () => store.get([]), dispose: () => store.dispose() };
}

const WEB = /^https?:\/\//i;
const APP_LINK = /^claude:\/\//i;

/**
 * @param {{ extension: { uuid: string, path: string, openPreferences(): void }, storeDir: string, uiDir: string }} options
 */
export async function createGnomePlatform({ extension, storeDir, uiDir }) {
  const files = createStore(createGioBackend(storeDir));
  const local = withTokenStore(files, createSecretStore());
  const session = createStore(memoryBackend());
  let uiFiles;
  try {
    uiFiles = await openUiStorage(uiDir);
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

  /** @type {import("../../platform/index").Platform} */
  const platform = {
    storage: { local, session },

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
          await uiFiles.flush(); // the preferences process reads optionsTab when it starts
        }
        extension.openPreferences();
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

// GNOME Shell entry point: the shared background core on the GNOME platform, a panel indicator
// with counters, and the D-Bus service for the preferences process.
import "./prelude.js";
import GLib from "gi://GLib";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import { startBackground } from "../../core/background.ts";
import { badgeFor } from "../../lib/badge.js";
import { resolveLanguage, setLanguage } from "../../lib/i18n.js";
import { withDefaults } from "../../lib/settings.js";
import { EMPTY_STATE } from "../../lib/state.js";
import { panelCounters } from "./counters.js";
import { panelBadge } from "./panel-badge.js";
import { exportService } from "./dbus.js";
import { PrIndicator } from "./indicator.js";
import { localeTag } from "./language.js";
import { createGnomePlatform } from "./platform.js";
import { remoteHandler } from "./remote.js";
import { createSoupFetch } from "./soup-fetch.js";

/** The ui key holding the version-name that last ran; a different one means install or update. */
const INSTALLED_KEY = "gnomeInstalledVersion";
/** Storage keys the counters and the badge depend on. */
const WATCHED = ["settings", "state", "reviewState", "reviewIgnored", "reviewHiddenAuthors"];

const browserLanguage = () => localeTag(GLib.get_language_names()[0]);

/** Everything one enable() creates; stop() undoes all of it, also while start() is still running. */
class Session {
  constructor(extension) {
    this.extension = extension;
    this.stopped = false;
    this.cleanups = [];
    this.indicator = null;
    this.parts = null;
    this.badge = null;
    this.counters = null;
    this.settings = null;
    this.refreshing = null;
    this.refreshAgain = false;
  }

  start() {
    // lib/github.js calls the global fetch; GJS has none.
    const fetch = createSoupFetch();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    globalThis.fetch = fetch;
    this.cleanups.push(() => {
      if (globalThis.fetch !== fetch) return;
      if (previous) Object.defineProperty(globalThis, "fetch", previous);
      else delete globalThis.fetch;
    });

    this.init().catch((error) => console.error(`${this.extension.uuid}: enable failed`, error));
  }

  async init() {
    const base = GLib.build_filenamev([GLib.get_user_data_dir(), "gh-pr-watcher-gnome"]);
    const parts = await createGnomePlatform({
      extension: this.extension,
      storeDir: GLib.build_filenamev([base, "storage"]),
      uiDir: GLib.build_filenamev([base, "ui"]),
    });
    if (this.stopped) {
      await parts.dispose();
      return;
    }
    this.parts = parts;
    const { platform, ui } = parts;

    this.indicator = new PrIndicator({
      iconsDir: GLib.build_filenamev([this.extension.path, "icons"]),
      gicon: parts.gicon,
      onRefresh: () => this.send({ type: "refresh" }),
      onSettings: () => platform.open.settings().catch((error) => console.error(`${this.extension.uuid}: settings`, error)),
    });
    Main.panel.addToStatusArea(this.extension.uuid, this.indicator);

    this.cleanups.push(
      parts.files.onChanged((changes) => {
        if (WATCHED.some((key) => key in changes)) this.refresh();
      }),
    );
    this.cleanups.push(
      parts.onBadge((badge) => {
        this.badge = badge;
        this.render();
      }),
    );

    const background = startBackground(platform, { browserLanguage });
    this.cleanups.push(exportService(remoteHandler(background.handle)));

    await this.refresh();
    if (this.stopped) return;

    const version = String(this.extension.metadata["version-name"] ?? this.extension.metadata.version);
    if (ui.getItem(INSTALLED_KEY) !== version) {
      ui.setItem(INSTALLED_KEY, version);
      parts.start("installed");
    } else {
      parts.start("startup");
    }
  }

  send(message) {
    this.parts?.platform.messaging.send(message).catch((error) => console.error(`${this.extension.uuid}: ${message.type}`, error));
  }

  /** Re-reads the watched keys and redraws; calls during a read coalesce into one more read. */
  refresh() {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        await this.readCounters();
      } while (this.refreshAgain && !this.stopped);
    })()
      .catch((error) => console.error(`${this.extension.uuid}: refresh failed`, error))
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  async readCounters() {
    if (this.stopped || !this.parts) return;
    const data = await this.parts.files.get(WATCHED);
    if (this.stopped) return;
    this.settings = withDefaults(data.settings);
    this.counters = panelCounters({
      settings: this.settings,
      state: data.state,
      reviewState: data.reviewState,
      ignored: data.reviewIgnored,
      hiddenAuthors: data.reviewHiddenAuthors,
    });
    if (!this.badge) {
      // Until the core's first poll reports, the badge follows what is stored.
      setLanguage(resolveLanguage(this.settings.language, browserLanguage()));
      this.badge = badgeFor({ ...EMPTY_STATE, ...data.state }, this.settings);
    }
    this.render();
  }

  render() {
    if (this.stopped || !this.indicator || !this.counters) return;
    // Rechecked on every core badge update: each poll reads the token from the keyring first.
    this.indicator.update(this.counters, this.settings, panelBadge(this.badge, this.parts?.lastSecretError()));
  }

  stop() {
    this.stopped = true;
    for (const cleanup of this.cleanups.reverse()) {
      try {
        cleanup();
      } catch (error) {
        console.error(`${this.extension.uuid}: disable step failed`, error);
      }
    }
    this.cleanups = [];
    this.indicator?.destroy();
    this.indicator = null;
    this.parts?.dispose();
    this.parts = null;
  }
}

export default class GhPrWatcherExtension extends Extension {
  enable() {
    this._session = new Session(this);
    this._session.start();
  }

  disable() {
    this._session?.stop();
    this._session = null;
  }
}

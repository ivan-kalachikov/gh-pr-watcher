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
import { buildMenu } from "./popup/menu.js";
import { localeTag } from "./language.js";
import { createGnomePlatform } from "./platform.js";
import { remoteHandler } from "./remote.js";
import { createSoupFetch } from "./soup-fetch.js";
import { dataDirs } from "./stores.js";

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
    this.popup = null;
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
    const parts = await createGnomePlatform({ extension: this.extension, ...dataDirs() });
    if (this.stopped) {
      await parts.dispose();
      return;
    }
    this.parts = parts;
    const { platform, ui } = parts;

    const iconsDir = GLib.build_filenamev([this.extension.path, "icons"]);
    this.indicator = new PrIndicator({ iconsDir, gicon: parts.gicon });
    const background = startBackground(platform, { browserLanguage });
    // Before the button joins the panel: the menu has to see Esc before the panel's menu manager.
    this.popup = buildMenu(this.indicator, {
      iconsDir,
      ui,
      handle: (message) => background.handle(message),
      copy: (text) => platform.clipboard.writeText(text),
      load: () => this.readMenuData(),
    });
    Main.panel.addToStatusArea(this.extension.uuid, this.indicator);

    this.cleanups.push(
      parts.files.onChanged((changes) => {
        if (!WATCHED.some((key) => key in changes)) return;
        this.refresh();
        if (this.popup?.isOpen) void this.popup.reload();
      }),
    );
    this.cleanups.push(
      parts.onBadge((badge) => {
        this.badge = badge;
        this.render();
      }),
    );

    this.cleanups.push(exportService(remoteHandler(background.handle)));

    await this.refresh();
    if (this.stopped) return;
    void this.popup.reload(); // the first opening then shows the lists at once

    const version = String(this.extension.metadata["version-name"] ?? this.extension.metadata.version);
    if (ui.getItem(INSTALLED_KEY) !== version) {
      ui.setItem(INSTALLED_KEY, version);
      parts.start("installed");
    } else {
      parts.start("startup");
    }
  }

  /** What the menu shows: the stored values with the token (from the keyring) and the keyring error. */
  async readMenuData() {
    const parts = this.parts; // a disable during the read clears this.parts; the menu drops the result
    const data = await parts.platform.storage.local.get(WATCHED);
    setLanguage(resolveLanguage(withDefaults(data.settings).language, browserLanguage()));
    return { data, secretError: parts.secretError() };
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
    // Close first: the menu's grab goes before its contents and its box pointer are destroyed.
    if (this.indicator?.menu.isOpen) this.indicator.menu.close();
    this.popup?.destroy();
    this.popup = null;
    // GNOME Shell 50: a menu box pointer destroyed while a relayout of it is still queued (the
    // menu was opened a moment ago) is allocated anyway by the next forced layout, e.g.
    // LayoutManager._updateRegions after a window closes, and its vfuncs then throw "this.bin is
    // undefined" (a stock PanelMenu.Button does the same). Running the layout now, while the box
    // pointer is alive, leaves nothing queued for it.
    this.indicator?.menu.actor.get_allocation_box();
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

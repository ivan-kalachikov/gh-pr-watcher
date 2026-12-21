// Preferences window entry point (a separate GJS process). The pages arrive in later tasks; for now
// one page so the build has both entry points and "Settings" opens something.
import "./prelude.js";
import Adw from "gi://Adw";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { createSoupFetch } from "./soup-fetch.js";

export default class GhPrWatcherPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    // lib/github.js calls the global fetch; GJS has none. The process ends with the window.
    if (typeof globalThis.fetch !== "function") globalThis.fetch = createSoupFetch();

    const page = new Adw.PreferencesPage({ title: "GitHub PR Watcher", icon_name: "preferences-system-symbolic" });
    const group = new Adw.PreferencesGroup({
      title: "GitHub PR Watcher",
      description: `${this.metadata["version-name"] ?? this.metadata.version}`,
    });
    page.add(group);
    window.add(page);
  }
}

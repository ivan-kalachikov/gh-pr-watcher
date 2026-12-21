// Preferences window entry point (a separate GJS process, GTK 4 + libadwaita): see prefs/window.js.
import "./prelude.js";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { fillPreferences } from "./prefs/window.js";

export default class GhPrWatcherPreferences extends ExtensionPreferences {
  async fillPreferencesWindow(window) {
    await fillPreferences(window, { path: this.path });
  }
}

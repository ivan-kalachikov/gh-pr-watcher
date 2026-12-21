// A little CSS for what libadwaita has no style for: the picker's tags, the rows inside its
// scrolled suggestion card (the card style is on the scrolled window), and the multi-line prompt
// editors. Colours come from libadwaita's variables, so the light and dark styles both follow.
import Gdk from "gi://Gdk?version=4.0";
import Gtk from "gi://Gtk?version=4.0";

const CSS = `
.ghw-tag {
  padding: 1px 8px;
  border-radius: 99px;
  font-size: 0.8em;
  background-color: alpha(currentColor, 0.1);
}
.ghw-tag.accent {
  color: var(--accent-color);
  background-color: color-mix(in srgb, var(--accent-bg-color) 16%, transparent);
}
.ghw-suggestions > viewport > list.boxed-list {
  box-shadow: none;
  background: none;
}
.ghw-status { margin: 0 6px; }
.ghw-prompt textview,
.ghw-prompt textview > text {
  background-color: transparent;
}
.ghw-prompt .ghw-prompt-default {
  opacity: 0.55;
}
`;

let installed = false;

/** Adds the CSS to the display once per process (the Extensions app may open the window again). */
export function installStyle() {
  if (installed) return;
  const display = Gdk.Display.get_default();
  if (!display) return;
  const provider = new Gtk.CssProvider();
  provider.load_from_string(CSS);
  Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
  installed = true;
}

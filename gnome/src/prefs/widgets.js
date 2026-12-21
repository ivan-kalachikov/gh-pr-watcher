// Small widget helpers shared by the preferences pages.
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";

export const escape = (text) => GLib.markup_escape_text(String(text), -1);

/** Pango markup of a repository: the owner dimmed, as RepoName.vue shows it. */
export function repoMarkup(repo) {
  const [owner = "", name = ""] = String(repo).split("/");
  return `<span alpha="70%">${escape(owner)}/</span>${escape(name)}`;
}

/** Inline code in Pango markup. */
export const code = (text) => `<tt>${escape(text)}</tt>`;

/**
 * A dictionary message as Pango markup with some placeholders filled by markup (links, code).
 * The message text itself is escaped; the slots are not.
 * @param {string} key
 * @param {Record<string, string>} slots placeholder → markup
 */
export function markupMessage(key, slots) {
  const names = Object.keys(slots);
  const mark = (i) => `\uE000${i}\uE001`; // private-use characters: markup_escape_text keeps them
  let markup = escape(t(key, Object.fromEntries(names.map((name, i) => [name, mark(i)]))));
  names.forEach((name, i) => (markup = markup.replaceAll(mark(i), slots[name])));
  return markup;
}

/**
 * A flat round icon button for a row's end (remove, add, choose a folder).
 * @param {string} icon
 * @param {() => void} onClick
 */
export function rowButton(icon, onClick) {
  const button = new Gtk.Button({ icon_name: icon, valign: Gtk.Align.CENTER, css_classes: ["flat", "circular"] });
  button.connect("clicked", onClick);
  return button;
}

/**
 * Sets a widget's tooltip and accessible label (icon buttons have no text of their own).
 * @param {Gtk.Widget} widget
 * @param {string} text
 */
export function setLabel(widget, text) {
  widget.tooltip_text = text;
  widget.update_property([Gtk.AccessibleProperty.LABEL], [text]);
}

/**
 * A hint under a list, like the group description above it.
 * @param {{ markup?: boolean }} [options]
 */
export function hintLabel({ markup = false } = {}) {
  return new Gtk.Label({
    xalign: 0,
    wrap: true,
    use_markup: markup,
    margin_top: 12,
    css_classes: ["dim-label"],
  });
}

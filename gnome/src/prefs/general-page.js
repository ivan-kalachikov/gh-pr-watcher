// The General page (Chrome's General tab): the token with «Check access» and how to create one,
// language, check interval, and the GNOME-only top bar counters. The backup group (Task 10) is
// added after these by window.js (backup.js).
import Adw from "gi://Adw";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";
import { checkRepos, fetchViewer } from "../../../lib/github.js";
import { INTERVALS, TOKEN_URL } from "../../../lib/options-view.js";
import { LANGUAGE_SETTINGS } from "../../../lib/settings.js";
import { LANGUAGE_NAMES } from "../../../locales/index.js";
import { CHECKING, checkAccess, keyringNote } from "./messages.js";

const GITHUB_HOST = "api.github.com";
const PANEL_SWITCHES = [
  ["comments", "gnomePrefs.panelComments", "gh-pr-watcher-comment-symbolic"],
  ["approvals", "gnomePrefs.panelApprovals", "gh-pr-watcher-approval-symbolic"],
  ["reviews", "gnomePrefs.panelReviews", "gh-pr-watcher-review-symbolic"],
];

const escape = (text) => GLib.markup_escape_text(String(text), -1);

/**
 * A dictionary message as Pango markup with some placeholders filled by markup (links, code).
 * The message text itself is escaped; the slots are not.
 * @param {string} key
 * @param {Record<string, string>} slots placeholder → markup
 */
function markupMessage(key, slots) {
  const names = Object.keys(slots);
  const mark = (i) => `\uE000${i}\uE001`; // private-use characters: markup_escape_text keeps them
  let markup = escape(t(key, Object.fromEntries(names.map((name, i) => [name, mark(i)]))));
  names.forEach((name, i) => (markup = markup.replaceAll(mark(i), slots[name])));
  return markup;
}

const code = (text) => `<tt>${escape(text)}</tt>`;

/**
 * @param {Adw.PreferencesPage} page
 * @param {import("./window.js").PageContext} ctx
 * @returns {import("./window.js").PageHandle}
 */
export function buildGeneralPage(page, ctx) {
  const { model, texts } = ctx;
  let syncing = false; // set while widgets are filled from the form: their signals are not edits
  const edit = (change) => {
    if (!syncing) model.update(change);
  };

  // ── Token ────────────────────────────────────────────────────────────────────────────────
  const tokenGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    tokenGroup.title = t("tokenCard.title");
    tokenGroup.description = t("gnomePrefs.tokenStorage", { host: GITHUB_HOST });
  });

  const tokenRow = new Adw.PasswordEntryRow();
  texts.bind(() => (tokenRow.title = t("gnomePrefs.tokenRow")));
  tokenRow.connect("changed", () => edit((form) => (form.token = tokenRow.text)));
  // Chrome commits the field on change (Enter or leaving it): the repo suggestions follow then.
  tokenRow.connect("entry-activated", () => model.applyToken());
  const focus = new Gtk.EventControllerFocus();
  focus.connect("leave", () => model.applyToken());
  tokenRow.add_controller(focus);
  tokenGroup.add(tokenRow);

  // The keyring could not be read or written: said inline, the window keeps working.
  const keyringRow = new Adw.ActionRow({ visible: false, use_markup: false, subtitle_selectable: true });
  const keyringIcon = new Gtk.Image({ icon_name: "dialog-warning-symbolic", valign: Gtk.Align.CENTER });
  keyringIcon.add_css_class("warning");
  keyringRow.add_prefix(keyringIcon);
  const retry = new Gtk.Button({ valign: Gtk.Align.CENTER });
  texts.bind(() => (retry.label = t("gnomePrefs.keyringRetry")));
  retry.connect("clicked", async () => {
    retry.sensitive = false;
    try {
      await model.retryKeyring();
    } catch (error) {
      console.error("gh-pr-watcher: keyring retry failed", error);
    } finally {
      retry.sensitive = true;
    }
  });
  keyringRow.add_suffix(retry);
  tokenGroup.add(keyringRow);
  let keyringTitle = () => "";
  texts.bind(() => (keyringRow.title = keyringTitle()));
  const showKeyring = () => {
    const note = keyringNote(model.keyring);
    keyringRow.visible = Boolean(note);
    keyringTitle = note?.title ?? (() => "");
    keyringRow.title = keyringTitle();
    keyringRow.subtitle = note?.detail ?? "";
    retry.visible = Boolean(note?.canRetry);
  };

  const createRow = new Adw.ActionRow({ activatable: true });
  texts.bind(() => (createRow.title = t("tokenCard.create")));
  createRow.add_suffix(new Gtk.Image({ icon_name: "adw-external-link-symbolic", valign: Gtk.Align.CENTER }));
  createRow.connect("activated", () => ctx.launch(TOKEN_URL));
  tokenGroup.add(createRow);

  const howTo = new Adw.ExpanderRow();
  texts.bind(() => (howTo.title = t("tokenCard.howTo")));
  const hint = new Gtk.Label({
    use_markup: true,
    wrap: true,
    xalign: 0,
    selectable: false,
    margin_top: 12,
    margin_bottom: 12,
    margin_start: 12,
    margin_end: 12,
  });
  texts.bind(() =>
    hint.set_markup(
      markupMessage("tokenCard.hint", {
        link: `<a href="${escape(TOKEN_URL)}">${escape(t("tokenCard.create"))}</a>`,
        public: "<b>Public repositories</b>",
        pullRequests: code("Pull requests"),
        commitStatuses: code("Commit statuses"),
        repo: code("repo"),
      }),
    ),
  );
  hint.connect("activate-link", (_label, uri) => {
    ctx.launch(uri);
    return true;
  });
  howTo.add_row(new Adw.PreferencesRow({ activatable: false, child: hint }));
  tokenGroup.add(howTo);
  page.add(tokenGroup);

  // ── Check access ─────────────────────────────────────────────────────────────────────────
  const accessGroup = new Adw.PreferencesGroup();
  const checkRow = new Adw.ButtonRow({ start_icon_name: "network-transmit-receive-symbolic" });
  texts.bind(() => (checkRow.title = t("optionsPage.check")));
  accessGroup.add(checkRow);

  const noteRow = new Adw.ActionRow({ visible: false, use_markup: false, title_selectable: true });
  const spinner = new Adw.Spinner({ valign: Gtk.Align.CENTER });
  const noteIcon = new Gtk.Image({ valign: Gtk.Align.CENTER });
  noteRow.add_prefix(spinner);
  noteRow.add_prefix(noteIcon);
  accessGroup.add(noteRow);
  /** @type {Adw.ActionRow[]} */
  let resultRows = [];
  /** @type {import("./messages.js").AccessCheck | null} */
  let check = null;

  const resultRow = ({ ok, text }) => {
    const row = new Adw.ActionRow({ title: text, use_markup: false, title_selectable: true });
    const icon = new Gtk.Image({ icon_name: ok ? "object-select-symbolic" : "window-close-symbolic", valign: Gtk.Align.CENTER });
    icon.add_css_class(ok ? "success" : "error");
    row.add_prefix(icon);
    return row;
  };
  const showCheck = () => {
    noteRow.visible = Boolean(check);
    if (!check) return;
    const running = check === CHECKING;
    spinner.visible = running;
    noteIcon.visible = !running;
    noteIcon.icon_name = check.kind === "ok" ? "object-select-symbolic" : "dialog-error-symbolic";
    noteIcon.css_classes = [check.kind === "ok" ? "success" : "error"];
    noteRow.title = check.note();
    for (const row of resultRows) accessGroup.remove(row);
    resultRows = check.rows().map(resultRow);
    for (const row of resultRows) accessGroup.add(row);
  };
  texts.bind(showCheck);

  let checkRun = 0;
  checkRow.connect("activated", async () => {
    const run = ++checkRun;
    model.applyToken();
    check = CHECKING;
    checkRow.sensitive = false;
    showCheck();
    // The token from the field, unsaved, like Chrome; lib/github.js uses the Soup global fetch.
    const result = await checkAccess(model.settings(), { fetchViewer, checkRepos, tokenUnknown: model.tokenUnknown() });
    if (run !== checkRun || ctx.closed()) return;
    check = result;
    checkRow.sensitive = true;
    showCheck();
  });
  page.add(accessGroup);

  // ── Language and interval ────────────────────────────────────────────────────────────────
  const languageGroup = new Adw.PreferencesGroup();
  const languageLabels = () => LANGUAGE_SETTINGS.map((code) => (code === "auto" ? t("gnomePrefs.languageAuto") : LANGUAGE_NAMES[code]));
  // The value as the subtitle: "Как в системе / System default" does not fit beside the title.
  // The list starts empty: the row computes its subtitle only when the selection changes, which
  // the first fill (in texts.bind below) does.
  const languageList = new Gtk.StringList();
  const languageRow = new Adw.ComboRow({ model: languageList, use_subtitle: true });
  // The hints go above the rows: in a subtitle they would squeeze the chosen value.
  texts.bind(() => {
    languageGroup.description = t("gnomePrefs.languageHint");
    languageRow.title = t("languageSetting.label");
    relabel(languageRow, languageList, languageLabels());
  });
  languageRow.connect("notify::selected", () => {
    const code = LANGUAGE_SETTINGS[languageRow.selected];
    if (code) edit((form) => (form.language = code));
  });
  languageGroup.add(languageRow);
  page.add(languageGroup);

  const intervalGroup = new Adw.PreferencesGroup();
  /** The offered intervals, plus a stored one that is not among them (kept as it is, like Chrome). */
  let intervals = [];
  const intervalList = new Gtk.StringList();
  const intervalRow = new Adw.ComboRow({ model: intervalList });
  const intervalLabels = () => intervals.map((n) => t("notifySettings.minutes", { n }));
  const fillIntervals = () => {
    const current = Number(model.form.intervalMin);
    intervals = [...INTERVALS];
    if (Number.isFinite(current) && current > 0 && !intervals.includes(current)) intervals = [...intervals, current].sort((a, b) => a - b);
    relabel(intervalRow, intervalList, intervalLabels());
    intervalRow.selected = Math.max(0, intervals.indexOf(current));
  };
  texts.bind(() => {
    intervalGroup.title = t("intervalSetting.title");
    intervalGroup.description = t("intervalSetting.hint");
    intervalRow.title = t("notifySettings.interval");
    relabel(intervalRow, intervalList, intervalLabels());
  });
  intervalRow.connect("notify::selected", () => {
    const n = intervals[intervalRow.selected];
    if (n !== undefined) edit((form) => (form.intervalMin = String(n)));
  });
  intervalGroup.add(intervalRow);
  page.add(intervalGroup);

  // ── Top bar counters (GNOME only) ────────────────────────────────────────────────────────
  const panelGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    panelGroup.title = t("gnomePrefs.panelTitle");
    panelGroup.description = t("gnomePrefs.panelHint");
  });
  const switches = PANEL_SWITCHES.map(([kind, key, icon]) => {
    const row = new Adw.SwitchRow();
    row.add_prefix(new Gtk.Image({ icon_name: icon, valign: Gtk.Align.CENTER }));
    texts.bind(() => (row.title = t(key)));
    row.connect("notify::active", () => edit((form) => (form.gnome.panel[kind] = row.active)));
    panelGroup.add(row);
    return [kind, row];
  });
  page.add(panelGroup);

  /** Fills every widget from the form (on load, and after the keyring gave the token back). */
  const sync = () => {
    syncing = true;
    try {
      const { form } = model;
      if (tokenRow.text !== form.token) tokenRow.text = form.token;
      languageRow.selected = Math.max(0, LANGUAGE_SETTINGS.indexOf(form.language));
      fillIntervals();
      for (const [kind, row] of switches) row.active = Boolean(form.gnome.panel[kind]);
    } finally {
      syncing = false;
    }
  };
  sync();
  showKeyring();
  const unsubscribe = model.onChange((event) => {
    if (event === "load") sync();
    if (event === "load" || event === "keyring") showKeyring();
  });

  return {
    /** Puts the cursor in the token field (the first thing to do while there is none). */
    focusToken: () => tokenRow.grab_focus(),
    /** Takes the focus (and GTK's select-all) off a filled token field. */
    leaveToken: () => {
      if (tokenRow.get_root()?.get_focus()?.is_ancestor?.(tokenRow)) tokenRow.get_root().set_focus(null);
      tokenRow.select_region(0, 0);
    },
    dispose: unsubscribe,
  };
}

/**
 * Replaces a combo row's labels in place, keeping its selection (a splice would reset it).
 * @param {Adw.ComboRow} row
 * @param {Gtk.StringList} list
 * @param {string[]} labels
 */
function relabel(row, list, labels) {
  const selected = row.selected;
  const same = list.get_n_items() === labels.length && labels.every((label, i) => list.get_string(i) === label);
  if (same) return;
  row.freeze_notify();
  try {
    list.splice(0, list.get_n_items(), labels);
    if (selected !== Gtk.INVALID_LIST_POSITION && selected < labels.length) row.selected = selected;
  } finally {
    row.thaw_notify();
  }
}

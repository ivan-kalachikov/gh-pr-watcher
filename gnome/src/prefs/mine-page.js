// The My PRs page (Chrome's «Мои PR» tab): the repositories to watch your pull requests in, and
// which changes in them to notify about.
import Adw from "gi://Adw";
import { t } from "../../../lib/i18n.js";
import { fetchRepoSuggestions } from "../../../lib/github.js";
import { NOTIFY_KEYS } from "../../../lib/options-view.js";
import { buildRepoPicker } from "./repo-picker.js";
import { escape } from "./widgets.js";

/**
 * Switch rows bound to booleans of the form: each one follows the form on "load" and edits it.
 * @param {import("./window.js").PageContext} ctx
 * @param {Adw.PreferencesGroup} group
 * @param {[label: string, get: (form: any) => boolean, set: (form: any, on: boolean) => void][]} switches
 * @returns {{ sync: () => void }}
 */
export function addSwitches(ctx, group, switches) {
  let syncing = false;
  const rows = switches.map(([label, get, set]) => {
    const row = new Adw.SwitchRow();
    ctx.texts.bind(() => (row.title = escape(t(label))));
    row.connect("notify::active", () => {
      if (!syncing) ctx.model.update((form) => set(form, row.active));
    });
    group.add(row);
    return { row, get };
  });
  const sync = () => {
    syncing = true;
    try {
      for (const { row, get } of rows) row.active = Boolean(get(ctx.model.form));
    } finally {
      syncing = false;
    }
  };
  sync();
  return { sync };
}

/**
 * @param {Adw.PreferencesPage} page
 * @param {import("./window.js").PageContext} ctx
 * @returns {import("./window.js").PageHandle}
 */
export function buildMinePage(page, ctx) {
  const picker = buildRepoPicker(ctx, {
    title: "repos.title",
    hint: "repos.hint",
    counts: "mine",
    loadSuggestions: (token) => fetchRepoSuggestions(token),
    noToken: "picker.noToken",
    loading: "picker.loading",
    get: (form) => form.repos,
    set: (form, repos) => (form.repos = repos),
  });
  page.add(picker.group);

  const notifyGroup = new Adw.PreferencesGroup();
  ctx.texts.bind(() => {
    notifyGroup.title = t("notifySettings.title");
    notifyGroup.description = t("notifySettings.hint");
  });
  const switches = addSwitches(ctx, notifyGroup, [
    ...NOTIFY_KEYS.map((key) => /** @type {const} */ ([`notifySettings.${key}`, (form) => form.notify[key], (form, on) => (form.notify[key] = on)])),
    ["notifySettings.ignoreBots", (form) => form.ignoreBots, (form, on) => (form.ignoreBots = on)],
  ]);
  page.add(notifyGroup);

  const unsubscribe = ctx.model.onChange((event) => {
    if (event === "load") switches.sync();
  });
  return {
    dispose: () => {
      unsubscribe();
      picker.dispose();
    },
  };
}

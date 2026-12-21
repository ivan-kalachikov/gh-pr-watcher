// The Review page (Chrome's «На ревью» tab): the repositories to look for review requests in,
// what the list shows, approvals needed per repository, review notifications, and the PRs hidden
// from the list (Unhide goes to the shell over D-Bus, where the review state lives).
import Adw from "gi://Adw";
import Gtk from "gi://Gtk?version=4.0";
import { t } from "../../../lib/i18n.js";
import { fetchReviewRepoSuggestions } from "../../../lib/github.js";
import { hiddenPrRows } from "../../../lib/options-view.js";
import { shellFailure } from "./messages.js";
import { addSwitches } from "./mine-page.js";
import { buildRepoPicker } from "./repo-picker.js";
import { buildRepoRows } from "./repo-rows.js";
import { APPROVALS_MAX, approvalSources, approvalsText, approvalsValue, parseApprovals } from "./repo-values.js";
import { escape, repoMarkup } from "./widgets.js";

/**
 * @param {Adw.PreferencesPage} page
 * @param {import("./window.js").PageContext} ctx
 * @returns {import("./window.js").PageHandle}
 */
export function buildReviewPage(page, ctx) {
  const { model, texts } = ctx;

  // ── Repositories ─────────────────────────────────────────────────────────────────────────
  const picker = buildRepoPicker(ctx, {
    title: "repos.reviewTitle",
    hint: "repos.reviewHint",
    counts: "review",
    loadSuggestions: (token) => fetchReviewRepoSuggestions(token),
    noToken: "picker.reviewNoToken",
    loading: "picker.reviewLoading",
    get: (form) => form.review.repos,
    set: (form, repos) => (form.review.repos = repos),
  });
  page.add(picker.group);

  // ── In the list ──────────────────────────────────────────────────────────────────────────
  const listGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    listGroup.title = t("reviewList.title");
    listGroup.description = t("reviewList.hint");
  });
  const listSwitches = addSwitches(ctx, listGroup, [
    ["repos.includeTeams", (form) => form.review.includeTeams, (form, on) => (form.review.includeTeams = on)],
    ["repos.showApproved", (form) => form.review.showApproved, (form, on) => (form.review.showApproved = on)],
  ]);
  page.add(listGroup);

  // ── Approvals needed ─────────────────────────────────────────────────────────────────────
  const approvalsGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    approvalsGroup.title = t("approvalsSetting.title");
    approvalsGroup.description = t("approvalsSetting.hint");
  });
  const approvals = buildRepoRows(ctx, {
    sources: () => approvalSources(model.form, model.queueRepos),
    values: (form) => form.review.approvals,
    setValues: (form, values) => (form.review.approvals = values),
    createRow: ({ repo }, edit) => {
      // 0 is «as on GitHub»: no value, the repository's own rules decide.
      const row = Adw.SpinRow.new_with_range(0, APPROVALS_MAX, 1);
      row.title = repoMarkup(repo);
      row.numeric = false; // the 0 shows as words
      row.connect("output", () => {
        if (row.value >= 1) return false;
        row.text = t("approvalsSetting.placeholder");
        return true;
      });
      row.connect("input", () => [1, parseApprovals(row.text)]);
      row.connect("notify::value", () => edit(approvalsText(row.value)));
      const unbind = texts.bind(() => {
        row.update_property([Gtk.AccessibleProperty.LABEL], [`${t("approvalsSetting.inputLabel")} ${repo}`]);
        if (row.value < 1) row.text = t("approvalsSetting.placeholder");
      });
      return {
        row,
        show: (value) => {
          const n = approvalsValue(value);
          if (row.value !== n) row.value = n;
        },
        focus: () => row.grab_focus(),
        dispose: unbind,
      };
    },
  });
  approvalsGroup.add(approvals.list);
  page.add(approvalsGroup);

  // ── Notifications ────────────────────────────────────────────────────────────────────────
  const notifyGroup = new Adw.PreferencesGroup();
  texts.bind(() => {
    notifyGroup.title = t("reviewNotify.title");
    notifyGroup.description = t("reviewNotify.hint");
  });
  const notifySwitches = addSwitches(ctx, notifyGroup, [
    ["reviewNotify.requested", (form) => form.review.notify.requested, (form, on) => (form.review.notify.requested = on)],
    ["reviewNotify.rerequested", (form) => form.review.notify.rerequested, (form, on) => (form.review.notify.rerequested = on)],
  ]);
  page.add(notifyGroup);

  // ── Hidden PRs ───────────────────────────────────────────────────────────────────────────
  const hidden = buildHiddenGroup(ctx);
  page.add(hidden.group);

  const unsubscribe = model.onChange((event) => {
    if (event !== "load") return;
    listSwitches.sync();
    notifySwitches.sync();
  });
  return {
    dispose: () => {
      unsubscribe();
      picker.dispose();
      approvals.dispose();
      hidden.dispose();
    },
  };
}

/**
 * Hidden PRs (HiddenPrsCard.vue): what the shell stored in `reviewIgnored`, live; hidden while
 * empty. Unhide and Unhide all are core messages: the shell writes the state, the list follows.
 * @param {import("./window.js").PageContext} ctx
 */
function buildHiddenGroup(ctx) {
  const { texts } = ctx;
  const group = new Adw.PreferencesGroup({ visible: false });
  const unhideAll = new Gtk.Button({ valign: Gtk.Align.CENTER, css_classes: ["flat"] });
  group.header_suffix = unhideAll;
  texts.bind(() => {
    group.title = t("hiddenPrs.title");
    group.description = t("hiddenPrs.hint");
    unhideAll.label = t("hiddenPrs.unhideAll");
  });

  const list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ["boxed-list"] });
  group.add(list);

  // A failed Unhide, said inline (the shell is off: «not running»).
  const errorRow = new Adw.ActionRow({ visible: false, use_markup: false, title_selectable: true });
  const errorIcon = new Gtk.Image({ icon_name: "dialog-error-symbolic", valign: Gtk.Align.CENTER, css_classes: ["error"] });
  errorRow.add_prefix(errorIcon);
  /** @type {(() => string) | null} */
  let failure = null;
  const showFailure = (next) => {
    failure = next;
    errorRow.visible = Boolean(failure);
    errorRow.title = failure?.() ?? "";
  };
  texts.bind(() => (errorRow.title = failure?.() ?? ""));

  /** @type {Record<string, any>} */
  let ignored = {};
  /** «Unhide all» is waiting for the shell (the list may be drawn again meanwhile). */
  let unhidingAll = false;

  const send = async (message, button) => {
    button.sensitive = false;
    try {
      await ctx.sendToShell(message);
      if (!ctx.closed()) showFailure(null);
    } catch (error) {
      if (!ctx.closed()) showFailure(shellFailure(error));
    } finally {
      if (!ctx.closed()) button.sensitive = true;
    }
  };
  unhideAll.connect("clicked", async () => {
    unhidingAll = true;
    await send({ type: "unignoreAll" }, unhideAll);
    unhidingAll = false;
  });

  const draw = () => {
    const rows = hiddenPrRows(ignored);
    group.visible = rows.length > 0;
    list.remove_all();
    for (const pr of rows) {
      const row = new Adw.ActionRow({
        title: escape(pr.title),
        subtitle: repoMarkup(`${pr.repo}#${pr.number}`),
        title_lines: 2,
        activatable: Boolean(pr.url),
      });
      if (pr.url) {
        const url = pr.url;
        row.tooltip_text = url;
        row.connect("activated", () => ctx.launch(url));
      }
      const unhide = new Gtk.Button({ label: t("hiddenPrs.unhide"), valign: Gtk.Align.CENTER });
      unhide.connect("clicked", () => void send({ type: "unignore", key: pr.key }, unhide));
      row.add_suffix(unhide);
      list.append(row);
    }
    list.append(errorRow);
    unhideAll.sensitive = !unhidingAll;
  };
  texts.bind(draw);

  const show = (value) => {
    ignored = value && typeof value === "object" ? value : {};
    draw();
  };
  ctx.files
    .get(["reviewIgnored"])
    .then(({ reviewIgnored }) => {
      if (!ctx.closed()) show(reviewIgnored);
    })
    .catch((error) => console.error("gh-pr-watcher: cannot read the hidden PRs", error));
  const unsubscribe = ctx.files.onChanged((changes) => {
    if ("reviewIgnored" in changes && !ctx.closed()) show(changes.reviewIgnored.newValue);
  });

  return { group, dispose: unsubscribe };
}

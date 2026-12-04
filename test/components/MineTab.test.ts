import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { mount, type VueWrapper } from "@vue/test-utils";
import MineTab from "../../components/popup/MineTab.vue";
import { withDefaults } from "../../lib/settings.js";
import { mineView } from "../../lib/mine-view.js";
import { platformStub } from "./platform-stub";
import { setLanguage } from "../../lib/i18n.js";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3600 * 1000).toISOString();
const noUnread = { comments: 0, approvals: 0, changes: 0, ci: null };
const mine = (repo: string, number: number, o: Record<string, unknown> = {}) => ({
  key: `${repo}#${number}`,
  repo,
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  isDraft: false,
  updatedAt: hoursAgo(number),
  reviewDecision: null,
  approvedBy: [],
  changesRequestedBy: [],
  ci: { state: "SUCCESS" },
  unread: noUnread,
  ...o,
});
const byKey = (...prs: ReturnType<typeof mine>[]) => Object.fromEntries(prs.map((p) => [p.key, p]));

let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

function mountTab({ repos = ["acme/app"], prs = {}, token = "t", lastCheck = hoursAgo(0), lastError = null as unknown } = {}) {
  const settings = withDefaults({ token, repos });
  const view = mineView({ settings, state: { prs, lastCheck, lastError }, sort: "need" });
  wrapper = mount(MineTab, { props: { view, settings, viewer: "ivan" }, global: { provide: platformStub().provide } });
  return wrapper;
}

test("repo groups follow the settings, with the owner muted and the open PR count", () => {
  const w = mountTab({ repos: ["acme/zeta", "acme/app"], prs: byKey(mine("acme/app", 1), mine("acme/zeta", 2), mine("acme/zeta", 3)) });
  assert.deepEqual(
    w.findAll(".repo__name").map((n) => n.text()),
    ["acme / zeta", "acme / app"],
  );
  assert.equal(w.find(".repo__owner").text(), "acme /");
  const count = w.find(".repo__n");
  assert.equal(count.attributes("title"), "Открытых PR");
  assert.equal(count.text(), "2");
});

test("drafts go last and say so", () => {
  const w = mountTab({ prs: byKey(mine("acme/app", 1, { isDraft: true }), mine("acme/app", 2)) });
  const rows = w.findAll(".pr");
  assert.deepEqual(
    rows.map((r) => r.find(".pr__meta").text()),
    ["#2 · обновлён 2 ч назад", "#1 · черновик · обновлён 1 ч назад"],
  );
  assert.ok(rows[1]!.classes("pr--draft"));
  assert.equal(rows[0]!.classes("pr--draft"), false);
});

test("a row marks unread changes with pills and shows review and CI state", () => {
  const w = mountTab({
    prs: byKey(
      mine("acme/app", 1, {
        unread: { ...noUnread, comments: 2, ci: "failure" },
        reviewDecision: "CHANGES_REQUESTED",
        changesRequestedBy: ["bob"],
        ci: { state: "FAILURE" },
      }),
    ),
  });
  const row = w.find(".pr");
  assert.ok(row.classes("pr--unread"));
  const link = row.find("a.pr__link");
  assert.equal(link.attributes("href"), "https://github.com/acme/app/pull/1");
  assert.equal(link.attributes("title"), "Открыть на GitHub");
  assert.deepEqual(
    row.findAll(".pr__status .st").map((s) => [s.classes().join(" "), s.attributes("title")]),
    [
      ["st st--red", "Просят изменения: bob"],
      ["st st--red st--fresh", "CI упал"],
    ],
  );
  const pill = row.find(".pr__pills .pill");
  assert.ok(pill.classes("pill--comment"));
  assert.equal(pill.attributes("title"), "Новые комментарии");
  assert.equal(pill.text(), "2");
  const fail = w.find(".repo__summary .pill--fail");
  assert.equal(fail.attributes("title"), "Упал CI в 1 PR");
  assert.equal(fail.text(), "1");
  assert.equal(w.find(".repo__summary .pill--comment").text(), "2");
  assert.equal(row.find(".row-actions--mine .act:not(.act--copy)").attributes("aria-label"), "Открыть #1 в Claude");

  const calm = mountTab({ prs: byKey(mine("acme/app", 3)) });
  assert.equal(calm.find(".pr__pills").exists(), false);
  assert.equal(calm.find(".pr--unread").exists(), false);
});

test("repos without open PRs are listed on one quiet line", () => {
  const w = mountTab({ repos: ["acme/app", "acme/old", "acme/older"], prs: byKey(mine("acme/app", 1)) });
  const quiet = w.find(".quiet");
  assert.equal(quiet.text(), "Нет открытых PR: acme/old, acme/older");
  assert.deepEqual(
    quiet.findAll("strong").map((s) => s.text()),
    ["acme/old", "acme/older"],
  );

  const none = mountTab({ repos: ["acme/old"] });
  assert.equal(none.find(".empty p").text(), "Нет ваших открытых PR в отслеживаемых репозиториях.");
  assert.equal(none.find(".quiet").text(), "Нет открытых PR: acme/old");
});

test("setup, loading and error states", () => {
  const setup = mountTab({ token: "" });
  assert.equal(setup.find(".empty p").text(), "Добавьте токен GitHub и репозитории, за которыми следить.");
  assert.equal(setup.find(".empty button").text(), "Открыть настройки");
  assert.equal(mountTab({ lastCheck: null as unknown as string }).find(".empty").text(), "Загружаю…");
  assert.equal(mountTab({ lastCheck: null as unknown as string, lastError: { kind: "api", message: "x" } }).text(), "");
});

test("a group collapsed before stays collapsed", () => {
  localStorage.setItem("collapsedRepos", JSON.stringify(["acme/app"]));
  const w = mountTab({ repos: ["acme/app", "acme/web"], prs: byKey(mine("acme/app", 1), mine("acme/web", 2)) });
  assert.deepEqual(
    w.findAll("details.repo").map((d) => (d.element as HTMLDetailsElement).open),
    [false, true],
  );
});

test("in English, empty states and the quiet line read in English", () => {
  setLanguage("en");
  const setup = mountTab({ token: "" });
  assert.equal(setup.find(".empty p").text(), "Add a GitHub token and the repositories to watch.");
  assert.equal(setup.find(".empty button").text(), "Open settings");
  const none = mountTab({ repos: ["acme/old"] });
  assert.equal(none.find(".empty p").text(), "You have no open PRs in the watched repositories.");
  assert.equal(none.find(".quiet").text(), "No open PRs: acme/old");
  assert.equal(mountTab({ lastCheck: null as unknown as string }).find(".empty").text(), "Loading…");
});

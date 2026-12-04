import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import App from "../../entrypoints/options/App.vue";
import { DEFAULT_SETTINGS, withDefaults } from "../../lib/settings.js";
import { TOKEN_URL } from "../../lib/options-view.js";
import { checkRepos, fetchRepoSuggestions, fetchReviewRepoSuggestions, fetchViewer } from "../../lib/github.js";
import { platformStub } from "./platform-stub";

vi.mock(import("../../lib/github.js"), async (original) => ({
  ...(await original()),
  fetchRepoSuggestions: vi.fn(),
  fetchReviewRepoSuggestions: vi.fn(),
  fetchViewer: vi.fn(),
  checkRepos: vi.fn(),
  searchRepositories: vi.fn(async () => []),
}));

const empty = { viewer: "ivan", openRepos: [], recentRepos: [] };
let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.mocked(fetchRepoSuggestions).mockReset().mockResolvedValue(empty);
  vi.mocked(fetchReviewRepoSuggestions).mockReset().mockResolvedValue(empty);
  vi.mocked(fetchViewer).mockReset();
  vi.mocked(checkRepos).mockReset();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

const settings = {
  token: "t",
  repos: ["o/mine", "o/*"],
  intervalMin: 5,
  ignoreBots: false,
  notify: { comments: true, approvals: false, changesRequested: true, ciFailure: true, ciSuccess: false },
  review: {
    repos: ["o/rev"],
    includeTeams: true,
    showApproved: false,
    approvals: { "o/rev": 2, "x/manual": 3 },
    notify: { requested: true, rerequested: false },
  },
  claude: { reviewPrompt: "r {url}", rereviewPrompt: "rr {url}", ownPrompt: "own {url}", folders: { "o/mine": "/src/mine" } },
};

async function mountPage(data: Record<string, any> = { settings }) {
  const stub = platformStub(data);
  wrapper = mount(App, { attachTo: document.body, global: { provide: stub.provide } });
  await flushPromises();
  return { w: wrapper, stub };
}

const checked = (w: VueWrapper, selector: string) => (w.find(selector).element as HTMLInputElement).checked;
const value = (w: VueWrapper, selector: string) => (w.find(selector).element as HTMLInputElement).value;
const rowRepos = (w: VueWrapper, list: string) => w.findAll(`#${list} .folders__repo`).map((r) => r.attributes("title"));

test("the page fills every field from the stored settings", async () => {
  const { w } = await mountPage();
  assert.equal(value(w, "#token"), "t");
  assert.equal(value(w, "#interval"), "5");
  assert.equal(checked(w, "#ignore-bots"), false);
  assert.deepEqual(
    ["comments", "approvals", "changesRequested", "ciFailure", "ciSuccess"].map((k) => checked(w, `input[name=${k}]`)),
    [true, false, true, true, false],
  );
  assert.equal(checked(w, "#review-teams"), true);
  assert.equal(checked(w, "#review-approved"), false);
  assert.equal(checked(w, "#review-notify-requested"), true);
  assert.equal(checked(w, "#review-notify-rerequested"), false);
  assert.equal(value(w, "#prompt-review"), "r {url}");
  assert.equal(value(w, "#prompt-rereview"), "rr {url}");
  assert.equal(value(w, "#prompt-own"), "own {url}");
  assert.deepEqual(w.findAll("#chips .chip").map((c) => c.text()), ["o/mine", "o/все"]);
  assert.deepEqual(w.findAll("#review-chips .chip").map((c) => c.text()), ["o/rev"]);
  assert.deepEqual(vi.mocked(fetchRepoSuggestions).mock.calls.map(([t]) => t), ["t"]);
  assert.deepEqual(vi.mocked(fetchReviewRepoSuggestions).mock.calls.map(([t]) => t), ["t"]);
  assert.equal(w.find("#msg").text(), "");
});

test("a first install shows the defaults and asks for a token", async () => {
  const { w } = await mountPage({});
  assert.equal(value(w, "#token"), "");
  assert.equal(value(w, "#interval"), "2");
  assert.equal(value(w, "#prompt-review"), DEFAULT_SETTINGS.claude.reviewPrompt);
  assert.match(w.find("#picker-status").text(), /^Вставьте токен, чтобы увидеть репозитории, где у вас есть PR/);
  assert.match(w.find("#review-status").text(), /^Вставьте токен, чтобы увидеть репозитории, где у вас просили ревью/);
  assert.equal(w.find("#hidden-card").attributes("hidden"), "");
  assert.equal(w.find("#folders-empty").attributes("hidden"), undefined);
  assert.equal(vi.mocked(fetchRepoSuggestions).mock.calls.length, 0);
});

test("saving stores the settings in the shape the service worker reads", async () => {
  const { w, stub } = await mountPage();
  await w.find("#token").setValue("  t2 ");
  await w.find("#interval").setValue("10");
  await w.find("input[name=ciSuccess]").setValue(true);
  await w.find("#prompt-own").setValue("   ");
  await w.find('input[aria-label="Папка для o/mine"]').setValue(" /src/m ");
  await w.find('input[aria-label="Сколько апрувов нужно для o/rev"]').setValue("");
  await w.find("#form").trigger("submit");
  await flushPromises();
  assert.deepEqual(stub.data.settings, {
    token: "t2",
    repos: ["o/mine", "o/*"],
    intervalMin: 10,
    ignoreBots: false,
    notify: { comments: true, approvals: false, changesRequested: true, ciFailure: true, ciSuccess: true },
    review: {
      repos: ["o/rev"],
      includeTeams: true,
      showApproved: false,
      approvals: { "x/manual": 3 },
      notify: { requested: true, rerequested: false },
    },
    claude: { reviewPrompt: "r {url}", rereviewPrompt: "rr {url}", ownPrompt: DEFAULT_SETTINGS.claude.ownPrompt, folders: { "o/mine": "/src/m" } },
  });
  assert.deepEqual(withDefaults(stub.data.settings), stub.data.settings);
  assert.equal(w.find("#msg").text(), "Сохранено. Первая проверка запомнит текущее состояние, уведомления придут о том, что появится после.");
  assert.ok(w.find("#msg").classes("msg--ok"));
});

test("an unsaved change is announced, and goes when the change is undone or saved", async () => {
  const { w } = await mountPage();
  await w.find("#review-teams").setValue(false);
  assert.equal(w.find("#msg").text(), "Есть несохранённые изменения");
  assert.deepEqual(w.find("#msg").classes(), ["msg"]);
  await w.find("#review-teams").setValue(true);
  assert.equal(w.find("#msg").text(), "");

  await w.find('#repo-list input[value="o/mine"]').setValue(false);
  assert.equal(w.find("#msg").text(), "Есть несохранённые изменения");
  await w.find("#form").trigger("submit");
  await flushPromises();
  assert.match(w.find("#msg").text(), /^Сохранено/);

  await w.find("#prompt-review").setValue("r {url}  ");
  assert.match(w.find("#msg").text(), /^Сохранено/, "a change that saves the same is not a change");
});

test("approval rows: review repos and the queue's repos are fixed, stored numbers show, manual ones can go", async () => {
  const { w } = await mountPage({
    settings,
    reviewState: { queue: { a: { repo: "q/queued" } }, waiting: { b: { repo: "q/waiting" } } },
  });
  assert.deepEqual(rowRepos(w, "approvals"), ["o/rev", "q/queued", "q/waiting", "x/manual"]);
  assert.equal(value(w, 'input[aria-label="Сколько апрувов нужно для o/rev"]'), "2");
  assert.equal(value(w, 'input[aria-label="Сколько апрувов нужно для q/queued"]'), "");
  assert.deepEqual(w.findAll("#approvals .chip__remove").map((b) => b.attributes("aria-label")), ["Убрать x/manual"]);

  await w.find('#review-list input[value="o/rev"]').setValue(false);
  assert.deepEqual(rowRepos(w, "approvals"), ["q/queued", "q/waiting", "o/rev", "x/manual"], "a stored number keeps its row");

  await w.find('#approvals .chip__remove[aria-label="Убрать x/manual"]').trigger("click");
  await w.find("#approvals-repo").setValue("n/new");
  await w.find("#approvals-add").trigger("click");
  await flushPromises();
  assert.deepEqual(rowRepos(w, "approvals"), ["q/queued", "q/waiting", "o/rev", "n/new"]);
});

test("folder rows come from both pickers' exact repos", async () => {
  const { w } = await mountPage();
  assert.deepEqual(rowRepos(w, "folders"), ["o/rev", "o/mine"]);
  assert.equal(value(w, 'input[aria-label="Папка для o/mine"]'), "/src/mine");
  await w.find("#chips .chip__remove").trigger("click");
  assert.deepEqual(rowRepos(w, "folders"), ["o/rev", "o/mine"], "a stored folder keeps its row");
  assert.equal(w.findAll("#folders .chip__remove").length, 1);
});

test("the token field hides the token by default, links to token creation, and reloads suggestions when changed", async () => {
  const { w } = await mountPage();
  const token = w.find("#token");
  assert.equal(token.attributes("type"), "password");
  assert.equal(w.find("#toggle-token").attributes("title"), "Показать токен");
  await w.find("#toggle-token").trigger("click");
  assert.equal(token.attributes("type"), "text");
  assert.equal(w.find("#toggle-token").attributes("title"), "Скрыть токен");
  assert.equal(w.find("#create-token").attributes("href"), TOKEN_URL);

  (token.element as HTMLInputElement).value = "t9";
  await token.trigger("input");
  assert.equal(vi.mocked(fetchRepoSuggestions).mock.calls.length, 1, "typing alone does not reload");
  await token.trigger("change");
  await flushPromises();
  assert.deepEqual(vi.mocked(fetchRepoSuggestions).mock.calls.map(([t]) => t), ["t", "t9"]);
  assert.deepEqual(vi.mocked(fetchReviewRepoSuggestions).mock.calls.map(([t]) => t), ["t", "t9"]);
});

test("«Проверить доступ» checks the token and every repo once, and lists the results", async () => {
  vi.mocked(fetchViewer).mockResolvedValue("ivan");
  vi.mocked(checkRepos).mockResolvedValue({ "o/mine": true, "o/*": true, "o/rev": false });
  const { w } = await mountPage();
  await w.find("#check").trigger("click");
  await flushPromises();
  assert.deepEqual(vi.mocked(checkRepos).mock.calls[0], ["t", ["o/mine", "o/*", "o/rev"]]);
  assert.deepEqual(
    w.findAll("#results li").map((li) => `${li.classes().join()} ${li.text()}`),
    ["ok токен принят, пользователь ivan", "ok o/mine", "ok o/*", "bad o/rev — не найден или нет доступа"],
  );
  assert.equal(w.find("#results").attributes("hidden"), undefined);
  assert.equal(w.find("#msg").text(), "Недоступно репозиториев: 1");
  assert.ok(w.find("#msg").classes("msg--error"));

  vi.mocked(fetchViewer).mockRejectedValue(new Error("Неверный токен"));
  await w.find("#check").trigger("click");
  await flushPromises();
  assert.equal(w.find("#msg").text(), "Неверный токен");
  assert.equal(w.find("#results").attributes("hidden"), "");
  assert.equal(w.find("#check").attributes("disabled"), undefined);

  await w.find("#token").setValue("");
  await w.find("#check").trigger("click");
  assert.equal(w.find("#msg").text(), "Сначала вставьте токен");
});

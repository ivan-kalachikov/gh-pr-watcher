import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import App from "../../entrypoints/options/App.vue";
import { DEFAULT_SETTINGS, defaultPrompts, withDefaults } from "../../lib/settings.js";
import { TOKEN_URL } from "../../lib/options-view.js";
import { checkRepos, fetchRepoSuggestions, fetchReviewRepoSuggestions, fetchViewer } from "../../lib/github.js";
import { platformStub } from "./platform-stub";
import { followLanguage } from "../../lib/i18n.js";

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
  localStorage.clear();
  history.replaceState(null, "", "/");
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
  await followLanguage(stub.store, "ru-RU");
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
  await w.find("#theme").setValue("light");
  await w.find("#interval").setValue("10");
  await w.find("input[name=ciSuccess]").setValue(true);
  await w.find("#prompt-own").setValue("   ");
  await w.find('input[aria-label="Папка для o/mine"]').setValue(" /src/m ");
  await w.find('input[aria-label="Сколько апрувов нужно для o/rev"]').setValue("");
  await w.find("#form").trigger("submit");
  await flushPromises();
  assert.deepEqual(stub.data.settings, {
    token: "t2",
    language: "auto",
    theme: "light",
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
    gnome: { panel: { comments: true, approvals: true, reviews: true } },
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

  await w.find('#chips .chip__remove[aria-label="Убрать o/mine"]').trigger("click");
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

  await w.find('#review-chips .chip__remove[aria-label="Убрать o/rev"]').trigger("click");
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
  assert.equal(w.find("#check-msg").text(), "Недоступно репозиториев: 1");
  assert.ok(w.find("#check-msg").classes("msg--error"));
  assert.equal(w.find("#msg").text(), "", "the save bar is not about the check");
  assert.ok(w.find("#panel-general #check").exists(), "«Проверить доступ» sits by the token");

  vi.mocked(fetchViewer).mockRejectedValue(new Error("Неверный токен"));
  await w.find("#check").trigger("click");
  await flushPromises();
  assert.equal(w.find("#check-msg").text(), "Неверный токен");
  assert.equal(w.find("#results").attributes("hidden"), "");
  assert.equal(w.find("#check").attributes("disabled"), undefined);

  await w.find("#token").setValue("");
  await w.find("#check").trigger("click");
  assert.equal(w.find("#check-msg").text(), "Сначала вставьте токен");
});

const options = (w: VueWrapper, selector: string) => w.findAll(`${selector} option`).map((o) => [o.attributes("value"), o.text()]);

test("the language select opens the page: browser default, then each language by its own name", async () => {
  const { w } = await mountPage({ settings: { ...settings, language: "en" } });
  const language = w.find("#language").element.closest(".section")!;
  assert.equal(language.querySelector("h2")!.textContent, "Язык / Language");
  assert.equal(language.querySelector("h2 label")!.getAttribute("for"), "language");
  assert.ok(language.closest("#panel-general"));
  assert.deepEqual(options(w, "#language"), [
    ["auto", "Как в браузере / Browser default"],
    ["ru", "Русский"],
    ["en", "English"],
    ["uk", "Українська"],
    ["de", "Deutsch"],
    ["es", "Español"],
    ["fr", "Français"],
    ["pt", "Português (Portugal)"],
    ["pl", "Polski"],
    ["zh-CN", "中文(简体)"],
    ["ja", "日本語"],
  ]);
  assert.equal(value(w, "#language"), "en");
  assert.equal(w.find("#repo-search").attributes("placeholder"), "Find a repository: vc-frontend, VirtoCommerce/…");
  assert.equal(w.find("#toggle-token").attributes("title"), "Show token");
  assert.equal(options(w, "#interval")[0]![1], "1 min");
  assert.equal(w.find("#check").text(), "Check access");
});

test("a saved language switches the page, and default prompts switch with it without counting as a change", async () => {
  const { w, stub } = await mountPage({ settings: { ...settings, claude: { ...settings.claude, reviewPrompt: DEFAULT_SETTINGS.claude.reviewPrompt } } });
  assert.equal(w.find("#save").text(), "Сохранить");
  await w.find("#language").setValue("en");
  assert.equal(w.find("#msg").text(), "Есть несохранённые изменения");
  await w.find("#form").trigger("submit");
  await flushPromises();
  assert.equal(stub.data.settings.language, "en");
  assert.equal(stub.data.settings.claude.reviewPrompt, DEFAULT_SETTINGS.claude.reviewPrompt, "a default prompt is stored as it was");
  assert.equal(w.find("#save").text(), "Save");
  assert.equal(w.find("#msg").text(), "Saved. The first check remembers the current state; you will be notified about what comes after it.");
  assert.equal(value(w, "#prompt-review"), defaultPrompts("en").review);
  assert.equal(value(w, "#prompt-rereview"), "rr {url}", "an edited prompt stays");

  await w.find("#language").setValue("ru");
  await w.find("#form").trigger("submit");
  await flushPromises();
  assert.equal(w.find("#save").text(), "Сохранить");
  assert.equal(value(w, "#prompt-review"), DEFAULT_SETTINGS.claude.reviewPrompt);
  assert.match(w.find("#msg").text(), /^Сохранено/);
});

test("in English, a stored Russian default prompt shows in English, and placeholders in hints render literally", async () => {
  const { w } = await mountPage({ settings: { ...withDefaults({ token: "" }), language: "en" } });
  assert.equal(value(w, "#prompt-review"), defaultPrompts("en").review);
  assert.equal(value(w, "#prompt-own"), defaultPrompts("en").own);
  assert.equal(w.find("#msg").text(), "", "showing a default in another language is no change");
  const hints = w.findAll(".hint").map((h) => h.text());
  assert.ok(hints.includes("Placeholders: {url}, {title}, {repo}, {number}, {author}."));
  assert.match(w.find("#create-token").element.parentElement!.textContent!, /^The token only needs read access\. Create a fine-grained token\. For public/);
  assert.match(w.find("#picker-status").text(), /^Paste a token to see repositories where you have PRs/);
  assert.match(w.find("#review-status").text(), /^Paste a token to see repositories where your review was requested/);
  assert.equal(w.find("#folders-empty").text(), "Choose repositories on the My PRs or Review tab, or add a repository manually.");
});

const tabNames = (w: VueWrapper) => w.findAll('[role="tab"]').map((tab) => tab.text());
const selectedTab = (w: VueWrapper) => w.find('[role="tab"][aria-selected="true"]').attributes("id");
const shownPanels = (w: VueWrapper) => w.findAll('[role="tabpanel"]').filter((p) => p.attributes("hidden") === undefined).map((p) => p.attributes("id"));

test("tabs go General, My PRs, Review, Claude, and each shows only its own panel", async () => {
  const { w } = await mountPage();
  assert.deepEqual(tabNames(w), ["Общие", "Мои PR", "Ревью", "Claude"]);
  assert.equal(selectedTab(w), "tab-general");
  assert.deepEqual(shownPanels(w), ["panel-general"]);
  assert.equal(w.find("#tab-review").attributes("aria-controls"), "panel-review");
  assert.equal(w.find("#panel-review").attributes("aria-labelledby"), "tab-review");
  const panelOf = (selector: string) => w.find(selector).element.closest('[role="tabpanel"]')!.id;
  assert.deepEqual(
    ["#token", "#language", "#interval", "#export", "#repo-search", "#ignore-bots", "#review-search", "#review-teams", "#approvals", "#review-notify-requested", "#hidden-card", "#prompt-own", "#folders"].map(panelOf),
    ["panel-general", "panel-general", "panel-general", "panel-general", "panel-mine", "panel-mine", "panel-review", "panel-review", "panel-review", "panel-review", "panel-review", "panel-claude", "panel-claude"],
  );

  await w.find("#tab-claude").trigger("click");
  assert.equal(selectedTab(w), "tab-claude");
  assert.deepEqual(shownPanels(w), ["panel-claude"]);
  assert.equal(w.find("#tab-claude").attributes("tabindex"), "0");
  assert.equal(w.find("#tab-general").attributes("tabindex"), "-1");
});

test("the tab bar moves with the arrows, Home and End, wrapping around, and keeps focus on the tab", async () => {
  const { w } = await mountPage();
  const press = async (key: string) => {
    await w.find('[role="tablist"]').trigger("keydown", { key });
    await flushPromises();
    return [selectedTab(w), document.activeElement?.id];
  };
  assert.deepEqual(await press("ArrowRight"), ["tab-mine", "tab-mine"]);
  assert.deepEqual(await press("End"), ["tab-claude", "tab-claude"]);
  assert.deepEqual(await press("ArrowRight"), ["tab-general", "tab-general"]);
  assert.deepEqual(await press("ArrowLeft"), ["tab-claude", "tab-claude"]);
  assert.deepEqual(await press("Home"), ["tab-general", "tab-general"]);
});

test("the tab in use goes to the URL hash and localStorage, and the page opens on it next time", async () => {
  const { w } = await mountPage();
  assert.equal(location.hash, "#general");
  await w.find("#tab-review").trigger("click");
  assert.equal(location.hash, "#review");
  assert.equal(localStorage.getItem("optionsTab"), "review");
  wrapper!.unmount();

  history.replaceState(null, "", "/");
  const again = await mountPage();
  assert.equal(selectedTab(again.w), "tab-review");
  assert.equal(location.hash, "#review");
});

test("a hash in the URL opens its tab, and a new hash switches to it", async () => {
  localStorage.setItem("optionsTab", "mine");
  history.replaceState(null, "", "#claude");
  const { w } = await mountPage();
  assert.equal(selectedTab(w), "tab-claude");

  history.replaceState(null, "", "#review");
  window.dispatchEvent(new Event("hashchange"));
  await flushPromises();
  assert.equal(selectedTab(w), "tab-review");
  assert.equal(localStorage.getItem("optionsTab"), "review");

  history.replaceState(null, "", "#nonsense");
  window.dispatchEvent(new Event("hashchange"));
  await flushPromises();
  assert.equal(selectedTab(w), "tab-review", "an unknown hash changes nothing");
});

test("without a token the page opens on General whatever tab was used last", async () => {
  localStorage.setItem("optionsTab", "claude");
  const { w } = await mountPage({ settings: { ...settings, token: "" } });
  assert.equal(selectedTab(w), "tab-general");
});

const marked = (w: VueWrapper) => w.findAll('[role="tab"]').filter((tab) => tab.find(".tab__mark").exists()).map((tab) => tab.attributes("id"));

test("«!» marks a tab with something to set up, and goes once it is set", async () => {
  const first = await mountPage({});
  assert.deepEqual(marked(first.w), ["tab-general", "tab-mine", "tab-review"]);
  const mark = first.w.find("#tab-general .tab__mark");
  assert.equal(mark.attributes("title"), "Нужно настроить");
  assert.equal(mark.find(".visually-hidden").text(), "Нужно настроить");

  await first.w.find("#token").setValue("t");
  assert.deepEqual(marked(first.w), ["tab-mine", "tab-review"]);
  await first.w.find("#review-search").setValue("o/rev");
  await first.w.find("#review-search").trigger("keydown", { key: "Enter" });
  assert.deepEqual(marked(first.w), ["tab-mine"]);
  wrapper!.unmount();

  const set = await mountPage();
  assert.deepEqual(marked(set.w), []);
});

test("one save bar serves every tab: «Save» and the unsaved-changes note stay outside the panels", async () => {
  const { w, stub } = await mountPage();
  const bar = w.find(".savebar");
  assert.equal(bar.element.closest('[role="tabpanel"]'), null);
  assert.ok(bar.find("#save").exists());
  assert.ok(bar.find("#msg").exists());

  await w.find("#tab-claude").trigger("click");
  await w.find("#prompt-own").setValue("mine {url}");
  assert.equal(w.find("#msg").text(), "Есть несохранённые изменения");
  assert.ok(bar.classes("savebar--dirty"));
  await w.find("#tab-mine").trigger("click");
  await w.find("input[name=ciSuccess]").setValue(true);
  await w.find("#save").trigger("click");
  await flushPromises();
  assert.equal(stub.data.settings.claude.ownPrompt, "mine {url}");
  assert.equal(stub.data.settings.notify.ciSuccess, true);
  assert.match(w.find("#msg").text(), /^Сохранено/);
  assert.ok(!bar.classes("savebar--dirty"));
});

test("the token hint is folded under «Как создать токен»", async () => {
  const { w } = await mountPage();
  const howto = w.find("#token-howto");
  assert.equal(howto.element.tagName, "DETAILS");
  assert.equal((howto.element as HTMLDetailsElement).open, false);
  assert.equal(howto.find("summary").text(), "Как создать токен");
  assert.ok(howto.find("#create-token").exists());
});

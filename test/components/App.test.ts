import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import App from "../../entrypoints/popup/App.vue";
import { withDefaults } from "../../lib/settings.js";
import { claudeLinkFor, ownClaudeLink } from "../../lib/review-view.js";
import { NOW, byKey, hoursAgo, ignoredEntry, pr } from "../fixtures/review.js";
import { platformStub } from "./platform-stub";

let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  vi.spyOn(window, "close").mockImplementation(() => {});
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const noUnread = { comments: 0, approvals: 0, changes: 0, ci: null };
const mine = (number: number, o: Record<string, unknown> = {}) => ({
  key: `o/r#${number}`,
  repo: "o/r",
  number,
  title: `Mine ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  isDraft: false,
  updatedAt: hoursAgo(number),
  reviewDecision: null,
  approvedBy: [],
  changesRequestedBy: [],
  ci: { state: "SUCCESS" },
  unread: noUnread,
  ...o,
});

// Three review PRs ranked a, b, c by how long they wait.
const a = pr({ number: 101, requestedAt: hoursAgo(30), author: "bob" });
const b = pr({ number: 102, requestedAt: hoursAgo(20), author: "bob" });
const c = pr({ number: 103, requestedAt: hoursAgo(10), author: "carol" });

function stored(o: Record<string, any> = {}): Record<string, any> {
  return {
    settings: { token: "t", repos: ["o/r"], review: { repos: ["o/r"] } },
    state: {
      prs: byKey(mine(1), mine(2)),
      viewer: "ivan",
      lastCheck: hoursAgo(0),
      lastError: null,
      rateLimit: { remaining: 4999 },
    },
    reviewState: { queue: byKey(a, b, c), waiting: {}, lastCheck: hoursAgo(0), lastError: null },
    ...o,
  };
}

async function mountPopup(data = stored(), { tab = "mine" } = {}) {
  localStorage.setItem("popupTab", tab);
  const stub = platformStub(data);
  wrapper = mount(App, { attachTo: document.body, global: { provide: stub.provide } });
  await flushPromises();
  return { w: wrapper, stub };
}

const row = (w: VueWrapper, key: string) => w.find(`.rv[data-key="${key}"]`);
const keyboardClick = (el: { trigger: (e: string, o?: object) => Promise<void> }) => el.trigger("click", { detail: 0 });
const mouseClick = (el: { trigger: (e: string, o?: object) => Promise<void> }) => el.trigger("click", { detail: 1 });

/** The focused control as "#id", or "<class> <row key, link or hidden entry>", so failures read well. */
function focused() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return "nothing";
  if (el.id) return `#${el.id}`;
  const where =
    el.closest("[data-key]")?.getAttribute("data-key") ?? el.getAttribute("href") ?? el.closest(".hid")?.querySelector(".hid__title")?.textContent;
  return `${el.className} ${where}`;
}

test("tabs switch by click and by arrow keys, Home and End, and the choice is kept under popupTab", async () => {
  const { w } = await mountPopup();
  const mineTab = w.find("#tab-mine");
  const reviewTab = w.find("#tab-review");
  assert.equal(mineTab.attributes("aria-selected"), "true");
  assert.equal(mineTab.attributes("tabindex"), "0");
  assert.equal(reviewTab.attributes("aria-selected"), "false");
  assert.equal(reviewTab.attributes("tabindex"), "-1");
  assert.equal(w.find("#list").attributes("aria-labelledby"), "tab-mine");
  assert.ok(w.find(".pr").exists());

  const key = async (k: string) => {
    await w.find("[role=tablist]").trigger("keydown", { key: k });
    await flushPromises();
  };
  await key("ArrowRight");
  assert.equal(reviewTab.attributes("aria-selected"), "true");
  assert.equal(focused(), "#tab-review");
  assert.equal(localStorage.getItem("popupTab"), "review");
  assert.equal(w.find("#list").attributes("aria-labelledby"), "tab-review");
  assert.ok(w.find(".rv").exists());
  assert.equal(w.find(".pr").exists(), false);

  await key("ArrowRight");
  assert.equal(focused(), "#tab-mine", "arrows wrap around");
  await key("End");
  assert.equal(focused(), "#tab-review");
  await key("Home");
  assert.equal(focused(), "#tab-mine");
  await key("ArrowLeft");
  assert.equal(focused(), "#tab-review");

  await mineTab.trigger("click");
  assert.equal(mineTab.attributes("aria-selected"), "true");
  assert.equal(localStorage.getItem("popupTab"), "mine");
});

test("the popup opens on the tab it was closed on", async () => {
  const { w } = await mountPopup(stored(), { tab: "review" });
  assert.equal(w.find("#tab-review").attributes("aria-selected"), "true");
  assert.ok(w.find(".rv").exists());
});

test("tab counters show unread changes and PRs waiting for review, hidden at zero and capped at 99+", async () => {
  const data = stored();
  data.state.prs = byKey(mine(1, { unread: { ...noUnread, comments: 2 } }), mine(2, { unread: { ...noUnread, ci: "failure" } }));
  data.reviewIgnored = { [c.key]: ignoredEntry(c, hoursAgo(1)) };
  const { w, stub } = await mountPopup(data);
  assert.equal(w.find("#count").text(), "3");
  assert.equal(w.find("#count").attributes("hidden"), undefined);
  assert.equal(w.find("#review-count").text(), "2");

  const many = Object.fromEntries(Array.from({ length: 120 }, (_, i) => mine(i + 1, { unread: { ...noUnread, comments: 1 } })).map((p) => [p.key, p]));
  await stub.store.set({ state: { ...data.state, prs: many }, reviewState: { ...data.reviewState, queue: {} } });
  await flushPromises();
  assert.equal(w.find("#count").text(), "99+");
  assert.equal(w.find("#review-count").attributes("hidden"), "");
});

test("the status line tells when the last check ran, with the API budget in its title", async () => {
  const { w } = await mountPopup();
  const status = w.find("#status");
  assert.equal(status.classes().join(" "), "status");
  assert.equal(status.find(".status__text").text(), "Проверено только что · ivan · каждые 2 мин");
  assert.equal(status.attributes("title"), "Осталось запросов к API: 4999");

  await w.find("#tab-review").trigger("click");
  assert.equal(w.find("#status .status__text").text(), "Проверено только что · каждые 2 мин");
});

test("an error takes the status line, and setup or token errors link to the settings", async () => {
  const data = stored();
  data.state = { ...data.state, lastError: { kind: "auth", message: "Токен отклонён" } };
  const { w, stub } = await mountPopup(data);
  const status = w.find("#status");
  assert.ok(status.classes("status--error"));
  assert.equal(status.text(), "Токен отклонён. Открыть настройки");
  assert.equal(status.find(".sort").exists(), false, "no sort picker under an error");
  await status.find("a").trigger("click");
  assert.equal(vi.mocked(stub.platform.open.settings).mock.calls.length, 1);
  assert.equal(vi.mocked(window.close).mock.calls.length, 1);

  await stub.store.set({ state: { ...data.state, lastError: { kind: "api", message: "GitHub недоступен" } } });
  await flushPromises();
  assert.equal(w.find("#status").text(), "GitHub недоступен.");
});

test("the sort picker sits in the status line of both tabs and is remembered", async () => {
  const { w } = await mountPopup();
  const numbers = () => w.findAll(".pr__meta").map((m) => m.text().split(" ")[0]);
  assert.deepEqual(numbers(), ["#1", "#2"]);
  await w.find("#status select").setValue("newest");
  assert.equal(localStorage.getItem("mineSort"), "newest");
  assert.equal(w.find("#status .sort__label").text(), "Новые");
  assert.deepEqual(numbers(), ["#2", "#1"]);

  await w.find("#tab-review").trigger("click");
  assert.equal(w.find("#status .sort__label").text(), "Нужнее всего");
  const keys = () => w.findAll(".rv").map((r) => r.attributes("data-key"));
  assert.deepEqual(keys(), [a.key, b.key, c.key]);
  await w.find("#status select").setValue("newest");
  assert.equal(localStorage.getItem("reviewSort"), "newest");
  assert.deepEqual(keys(), [c.key, b.key, a.key]);
});

test("the refresh button spins while the background checks; the popup checks on open when the last check is over a minute old", async () => {
  const data = stored();
  data.reviewState = { ...data.reviewState, lastCheck: hoursAgo(0.5) };
  localStorage.setItem("popupTab", "mine");
  const stub = platformStub(data);
  stub.hold();
  wrapper = mount(App, { attachTo: document.body, global: { provide: stub.provide } });
  await flushPromises();
  const refresh = wrapper.find("#refresh");
  assert.deepEqual(stub.types(), ["refresh"]);
  assert.ok(refresh.classes("is-spinning"));
  assert.equal((refresh.element as HTMLButtonElement).disabled, true);
  stub.release();
  await flushPromises();
  assert.equal(refresh.classes("is-spinning"), false);
  assert.equal((refresh.element as HTMLButtonElement).disabled, false);

  await refresh.trigger("click");
  await flushPromises();
  assert.deepEqual(stub.types(), ["refresh", "refresh"]);
});

test("a fresh check does not refresh on open", async () => {
  const { stub } = await mountPopup();
  assert.deepEqual(stub.types(), []);
});

test("«mark all read» shows on «Мои PR» while something is unread", async () => {
  const data = stored();
  data.state.prs = byKey(mine(1, { unread: { ...noUnread, approvals: 1 } }), mine(2));
  const { w, stub } = await mountPopup(data);
  const markAll = w.find("#mark-all");
  assert.equal(markAll.attributes("hidden"), undefined);
  assert.equal(markAll.attributes("title"), "Отметить всё прочитанным");
  assert.ok(w.find(".pr--unread").exists());

  await w.find("#tab-review").trigger("click");
  assert.equal(markAll.attributes("hidden"), "");
  await w.find("#tab-mine").trigger("click");

  await markAll.trigger("click");
  await flushPromises();
  assert.deepEqual(stub.types(), ["markAllRead"]);
  assert.equal(markAll.attributes("hidden"), "");
  assert.equal(w.find(".pr--unread").exists(), false);
});

test("a click on a PR opens it and closes the popup; Ctrl, Cmd or the middle button open it in the background", async () => {
  const { w, stub } = await mountPopup();
  const link = w.find(".pr__link");
  await link.trigger("click", { ctrlKey: true });
  await link.trigger("click", { metaKey: true });
  await link.trigger("auxclick", { button: 1 });
  assert.equal(vi.mocked(window.close).mock.calls.length, 0);
  await link.trigger("click");
  const pr1 = mine(1);
  assert.deepEqual(stub.sent, [
    { type: "open", url: pr1.url, key: pr1.key, active: false },
    { type: "open", url: pr1.url, key: pr1.key, active: false },
    { type: "open", url: pr1.url, key: pr1.key, active: false },
    { type: "open", url: pr1.url, key: pr1.key, active: true },
  ]);
  assert.equal(vi.mocked(window.close).mock.calls.length, 1);
});

test("a review row opens from anywhere on it, including the right side and «ре-ревью»", async () => {
  const again = pr({ number: 104, myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(40) });
  const data = stored();
  data.reviewState.queue = byKey(again);
  const { w, stub } = await mountPopup(data, { tab: "review" });
  await w.find(".rv__cover").trigger("auxclick", { button: 1 });
  await w.find(".rv__side").trigger("click", { ctrlKey: true });
  await w.find(".rv__tip").trigger("auxclick", { button: 1 });
  await w.find(".rv__cover").trigger("auxclick", { button: 2 });
  assert.equal(vi.mocked(window.close).mock.calls.length, 0);
  await w.find(".rv__cover").trigger("click");
  assert.deepEqual(stub.sent, [
    { type: "openReview", url: again.url, active: false },
    { type: "openReview", url: again.url, active: false },
    { type: "openReview", url: again.url, active: false },
    { type: "openReview", url: again.url, active: true },
  ]);
  assert.equal(vi.mocked(window.close).mock.calls.length, 1);
});

test("the Claude buttons hand claude:// links to the background and close the popup", async () => {
  const { w, stub } = await mountPopup();
  const settings = withDefaults(stored().settings);
  await w.find(".row-actions--mine .act").trigger("click");
  assert.deepEqual(stub.sent.at(-1), { type: "openClaude", url: ownClaudeLink(settings, mine(1), "ivan") });

  await w.find("#tab-review").trigger("click");
  await row(w, a.key).find('.act[title="Открыть в Claude"]').trigger("click");
  assert.deepEqual(stub.sent.at(-1), { type: "openClaude", url: claudeLinkFor(settings, a) });
  assert.ok(String(stub.sent.at(-1)?.url).startsWith("claude://"));
  assert.equal(vi.mocked(window.close).mock.calls.length, 2);
});

test("the settings button opens the settings and closes the popup", async () => {
  const { w, stub } = await mountPopup();
  await w.find("#settings").trigger("click");
  assert.equal(vi.mocked(stub.platform.open.settings).mock.calls.length, 1);
  assert.equal(vi.mocked(window.close).mock.calls.length, 1);
});

test("hiding a row from the keyboard moves focus to the next row, or the previous one at the end", async () => {
  const { w, stub } = await mountPopup(stored(), { tab: "review" });
  await keyboardClick(row(w, a.key).find('.act[title="Скрыть"]'));
  await flushPromises();
  assert.equal(row(w, a.key).exists(), false);
  assert.equal(focused(), `rv__cover ${b.key}`);
  assert.deepEqual(stub.sent, [{ type: "ignore", key: a.key }]);
  assert.equal(w.find("#toast").classes("is-visible"), true);
  assert.equal(w.find(".toast__text").text(), "Скрыто");

  await keyboardClick(row(w, c.key).find('.act[title="Скрыть"]'));
  await flushPromises();
  assert.equal(focused(), `rv__cover ${b.key}`);
});

test("hiding a row with the mouse leaves focus alone", async () => {
  const { w } = await mountPopup(stored(), { tab: "review" });
  await mouseClick(row(w, a.key).find('.act[title="Скрыть"]'));
  await flushPromises();
  assert.equal(row(w, a.key).exists(), false);
  assert.notEqual(focused(), `rv__cover ${b.key}`);
});

test("a hide shows at once and stays once the service worker has stored it", async () => {
  const { w, stub } = await mountPopup(stored(), { tab: "review" });
  stub.hold();
  await row(w, a.key).find('.act[title="Скрыть"]').trigger("click");
  assert.equal(row(w, a.key).exists(), false);
  assert.equal(w.find("#review-count").text(), "2");
  assert.equal("reviewIgnored" in stub.data, false, "nothing stored yet");
  assert.equal(w.find('[data-section="hidden"] .repo__n').text(), "1");

  stub.release();
  await flushPromises();
  assert.deepEqual(Object.keys(stub.data.reviewIgnored), [a.key]);
  assert.equal(row(w, a.key).exists(), false);
  assert.equal(w.find("#review-count").text(), "2");
});

test("hiding an author hides all their rows and moves keyboard focus to a row by someone else", async () => {
  const { w, stub } = await mountPopup(stored(), { tab: "review" });
  await keyboardClick(row(w, a.key).find("button.author"));
  await flushPromises();
  assert.equal(row(w, a.key).exists(), false);
  assert.equal(row(w, b.key).exists(), false);
  assert.equal(focused(), `rv__cover ${c.key}`);
  assert.deepEqual(stub.sent, [{ type: "hideAuthor", author: "bob" }]);
  assert.equal(w.find(".toast__text").text(), "Скрыты PR от bob");
  assert.deepEqual(Object.keys(stub.data.reviewHiddenAuthors), ["bob"]);

  await w.find(".toast__undo").trigger("click");
  await flushPromises();
  assert.ok(row(w, a.key).exists() && row(w, b.key).exists());
  assert.equal(focused(), `author ${a.key}`);
  assert.deepEqual(stub.data.reviewHiddenAuthors, {});
});

test("«Отменить» and Ctrl+Z bring a hidden row back and focus it", async () => {
  const { w, stub } = await mountPopup(stored(), { tab: "review" });
  await row(w, b.key).find('.act[title="Скрыть"]').trigger("click");
  await flushPromises();
  const undo = w.find(".toast__undo");
  assert.equal(undo.attributes("title"), "Ctrl+Z");
  await undo.trigger("click");
  await flushPromises();
  assert.ok(row(w, b.key).exists());
  assert.equal(focused(), `rv__cover ${b.key}`);
  assert.equal(w.find("#toast").classes("is-visible"), false);
  assert.equal((undo.element as HTMLButtonElement).disabled, true, "the faded-out button is no tab stop");
  assert.deepEqual(stub.types(), ["ignore", "unignore"]);

  await row(w, c.key).find('.act[title="Скрыть"]').trigger("click");
  await flushPromises();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true }));
  await flushPromises();
  assert.ok(row(w, c.key).exists());
  assert.equal(focused(), `rv__cover ${c.key}`);

  document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true }));
  await flushPromises();
  assert.deepEqual(stub.types(), ["ignore", "unignore", "ignore", "unignore"], "nothing left to undo");
});

test("«Вернуть» from the keyboard moves focus to the next hidden entry; «Вернуть все» returns everything", async () => {
  const data = stored();
  data.reviewIgnored = { [a.key]: ignoredEntry(a, hoursAgo(2)), [b.key]: ignoredEntry(b, hoursAgo(1)) };
  data.reviewHiddenAuthors = { dave: { login: "dave", hiddenAt: hoursAgo(1) } };
  localStorage.setItem("reviewSections", JSON.stringify(["hidden"]));
  const { w, stub } = await mountPopup(data, { tab: "review" });
  const hid = () => w.findAll(".hid");
  assert.deepEqual(
    hid().map((h) => h.find(".hid__title").text()),
    ["dave", b.title, a.title],
  );

  await keyboardClick(hid()[1]!.find(".text-button"));
  await flushPromises();
  assert.deepEqual(stub.sent.at(-1), { type: "unignore", key: b.key });
  assert.ok(row(w, b.key).exists());
  assert.equal(focused(), `hid__link ${a.url}`);

  await keyboardClick(hid()[1]!.find(".text-button"));
  await flushPromises();
  assert.equal(focused(), "text-button dave", "a hidden author row focuses its «Вернуть»");

  await stub.store.set({ reviewIgnored: { [a.key]: ignoredEntry(a, hoursAgo(2)) } });
  await flushPromises();
  await w.find('[data-section="hidden"] .section__hint .text-button').trigger("click");
  await flushPromises();
  assert.equal(stub.sent.at(-1)?.type, "unignoreAll");
  assert.equal(w.find('[data-section="hidden"]').exists(), false);
  assert.deepEqual(
    w.findAll(".rv").map((r) => r.attributes("data-key")),
    [a.key, b.key, c.key],
  );
});

test("open sections are remembered under reviewSections, collapsed repos under collapsedRepos", async () => {
  const data = stored();
  data.reviewState.waiting = byKey(pr({ number: 200, myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" }));
  const { w } = await mountPopup(data);
  const toggle = async (el: Element, open: boolean) => {
    (el as HTMLDetailsElement).open = open;
    el.dispatchEvent(new Event("toggle"));
    await flushPromises();
  };
  const repo = w.find("details.repo");
  assert.equal((repo.element as HTMLDetailsElement).open, true);
  await toggle(repo.element, false);
  assert.equal(localStorage.getItem("collapsedRepos"), JSON.stringify(["o/r"]));

  await w.find("#tab-review").trigger("click");
  await w.find("#tab-mine").trigger("click");
  assert.equal((w.find("details.repo").element as HTMLDetailsElement).open, false, "a remounted tab keeps the group collapsed");

  await w.find("#tab-review").trigger("click");
  await toggle(w.find('[data-section="waiting"]').element, true);
  assert.equal(localStorage.getItem("reviewSections"), JSON.stringify(["waiting"]));
});

test("each tab keeps its own scroll position", async () => {
  const { w } = await mountPopup();
  const list = w.find("#list").element as HTMLElement;
  list.scrollTop = 120;
  await w.find("#tab-review").trigger("click");
  await flushPromises();
  assert.equal(list.scrollTop, 0);
  list.scrollTop = 40;
  await w.find("#tab-mine").trigger("click");
  await flushPromises();
  assert.equal(list.scrollTop, 120);
  await w.find("#tab-review").trigger("click");
  await flushPromises();
  assert.equal(list.scrollTop, 40);
});

test("rows keep their DOM nodes across storage updates, so a press is never cut off by a re-render", async () => {
  const { w, stub } = await mountPopup(stored(), { tab: "review" });
  const before = row(w, b.key).find(".rv__cover").element;
  await stub.store.set({ reviewState: { ...stub.data.reviewState, lastCheck: hoursAgo(0), queue: byKey(a, b, c, pr({ number: 105 })) } });
  await flushPromises();
  assert.ok(row(w, b.key).find(".rv__cover").element === before, "same review row node");

  await w.find("#tab-mine").trigger("click");
  const link = w.find(".pr__link").element;
  await stub.store.set({ state: { ...stub.data.state, lastCheck: hoursAgo(0) } });
  await flushPromises();
  assert.ok(w.find(".pr__link").element === link, "same «Мои PR» row node");
});

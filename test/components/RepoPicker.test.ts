import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import RepoPicker from "../../components/options/RepoPicker.vue";
import { searchRepositories } from "../../lib/github.js";

vi.mock(import("../../lib/github.js"), async (original) => ({ ...(await original()), searchRepositories: vi.fn() }));

const search = vi.mocked(searchRepositories);
const r = (nameWithOwner: string, extra: Record<string, unknown> = {}) => ({
  nameWithOwner,
  isArchived: false,
  isPrivate: false,
  description: null,
  ...extra,
});
const suggestions = {
  viewer: "ivan",
  openRepos: [r("VC/front", { openPullRequests: { totalCount: 9 }, description: "Storefront" }), r("VC/front"), r("VC/cms")],
  recentRepos: [r("VC/deploy", { isArchived: true, isPrivate: true }), r("Other/lib")],
};
const ids = { chips: "chips", search: "repo-search", list: "repo-list", status: "picker-status" };

let wrapper: VueWrapper<any> | null = null;

beforeEach(() => {
  search.mockReset();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

async function mountPicker(props: Record<string, unknown> = {}) {
  const w = mount(RepoPicker, {
    attachTo: document.body,
    props: {
      modelValue: ["VC/front"],
      token: "t",
      searchToken: "t",
      loadSuggestions: vi.fn(async () => suggestions),
      ids,
      listLabel: "Репозитории",
      ...props,
    },
  });
  w.setProps({ "onUpdate:modelValue": (v: string[]) => w.setProps({ modelValue: v }) } as any);
  wrapper = w;
  await flushPromises();
  return w;
}

const rowTexts = (w: VueWrapper<any>) =>
  w.findAll(".picker li").map((li) => (li.classes("picker__group") ? `[${li.text()}]` : li.find(".picker__name").text()));
const row = (w: VueWrapper<any>, id: string) => w.find(`.picker__row[data-repo="${id}"]`);
const tags = (w: VueWrapper<any>, id: string) =>
  row(w, id)
    .element.querySelectorAll(".tag")
    .values()
    .map((t) => (t.querySelector("svg") ? `[icon ${t.getAttribute("title")}]` : `${t.textContent!.trim()}${t.classList.contains("tag--accent") ? "*" : ""}`))
    .toArray();

test("chips show the selection with a remove button each, wildcards as «все», or a hint when empty", async () => {
  const w = await mountPicker({ modelValue: ["VC/front", "Other/*"] });
  const chips = w.findAll(".chip");
  assert.deepEqual(
    chips.map((c) => [c.find(".repo-owner").text(), c.find(".repo-name").text(), c.find(".chip__all").exists() ? c.find(".chip__all").text() : null]),
    [
      ["VC/", "front", null],
      ["Other/", "", "все"],
    ],
  );
  assert.equal(chips[1]!.find(".chip__remove").attributes("aria-label"), "Убрать Other/*");
  await chips[1]!.find(".chip__remove").trigger("click");
  assert.deepEqual(w.props("modelValue"), ["VC/front"]);
  await w.find(".chip__remove").trigger("click");
  assert.equal(w.find(".chips__empty").text(), "Ничего не выбрано — выберите репозитории в списке ниже");
});

test("the list offers only what is not selected yet: wildcards and repos with counts and tags", async () => {
  const w = await mountPicker({ modelValue: ["VC/front", "Other/*"] });
  assert.deepEqual(rowTexts(w), ["VC/*", "ivan/*", "VC/cms", "VC/deploy"], "neither VC/front nor Other/lib, covered by Other/*");
  assert.deepEqual(tags(w, "VC/cms"), ["1 мой PR*"]);
  assert.deepEqual(tags(w, "VC/*"), ["все репозитории"]);
  assert.deepEqual(tags(w, "VC/deploy"), ["архив", "[icon Приватный]"]);
  assert.equal(w.find(".picker input").exists(), false, "rows are buttons, not checkboxes");
  assert.equal(row(w, "VC/cms").attributes("type"), "button");
  assert.equal(w.find("#picker-status").text(), "");
  assert.equal(w.find("#repo-list").attributes("aria-label"), "Репозитории");
  assert.equal(w.find("#repo-search").attributes("aria-controls"), "repo-list");

  await w.setProps({ modelValue: ["VC/cms"] });
  assert.deepEqual(rowTexts(w), ["VC/*", "Other/*", "ivan/*", "VC/front", "VC/deploy", "Other/lib"]);
  assert.deepEqual(tags(w, "VC/front"), ["2 моих из 9 PR*"]);
  assert.equal(w.find(".picker__desc").text(), "Storefront");
});

test("the review picker counts PRs «на ревью» and has its own status texts", async () => {
  const texts = { noToken: "нет токена", loading: "гружу" };
  const w = await mountPicker({ texts, counts: "review", modelValue: [] });
  assert.deepEqual(tags(w, "VC/front"), ["2 на ревью из 9 PR*"]);
  await w.setProps({ token: "" });
  assert.equal(w.find("#picker-status").text(), "нет токена");
});

test("status: no token, loading, failure, and a new token loads again", async () => {
  let finish!: () => void;
  const load = vi.fn((token: string) =>
    token === "bad" ? Promise.reject(new Error("401")) : new Promise((resolve) => (finish = () => resolve(suggestions))),
  );
  const w = await mountPicker({ token: "", loadSuggestions: load });
  assert.match(w.find("#picker-status").text(), /^Вставьте токен, чтобы увидеть репозитории, где у вас есть PR/);
  assert.equal(load.mock.calls.length, 0);

  await w.setProps({ token: "t" });
  assert.equal(w.find("#picker-status").text(), "Загружаю репозитории, где у вас есть PR…");
  finish();
  await flushPromises();
  assert.equal(w.find("#picker-status").text(), "");
  assert.ok(row(w, "VC/cms").exists());

  await w.setProps({ token: "bad" });
  await flushPromises();
  assert.equal(w.find("#picker-status").text(), "Не удалось загрузить список: 401");
  assert.deepEqual(load.mock.calls.map(([t]) => t), ["t", "bad"]);
});

test("clicking a row adds it, the chip's × removes it, and the repo comes back to the list", async () => {
  const w = await mountPicker();
  await row(w, "VC/cms").trigger("click");
  assert.deepEqual(w.props("modelValue"), ["VC/front", "VC/cms"]);
  assert.equal(row(w, "VC/cms").exists(), false);
  assert.equal((document.activeElement as HTMLElement).dataset.repo, "VC/deploy", "focus stays where the row was");

  await w.find('.chip__remove[aria-label="Убрать VC/cms"]').trigger("click");
  assert.deepEqual(w.props("modelValue"), ["VC/front"]);
  assert.ok(row(w, "VC/cms").exists());
});

test("adding the last row returns focus to the search", async () => {
  const w = await mountPicker();
  await w.find("#repo-search").setValue("cms");
  assert.deepEqual(rowTexts(w), ["VC/cms"]);
  await row(w, "VC/cms").trigger("click");
  await flushPromises();
  assert.equal(document.activeElement, w.find("#repo-search").element);
});

test("a typed name already selected or covered says so instead of «nothing found»", async () => {
  const w = await mountPicker({ modelValue: ["VC/front", "Other/*"] });
  await w.find("#repo-search").setValue("vc/front");
  assert.equal(w.find("#picker-status").text(), "VC/front уже выбран");
  await w.find("#repo-search").setValue("Other/lib");
  assert.equal(w.find("#picker-status").text(), "Other/lib уже входит в Other/*");
  assert.equal(row(w, "Other/lib").exists(), false);
});

test("typing filters locally, offers a typed owner/name, and searches GitHub after a pause", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let found!: (repos: unknown[]) => void;
  search.mockImplementation(() => new Promise((resolve) => (found = resolve)));
  const w = await mountPicker();
  const input = w.find("#repo-search");

  await input.setValue("cms");
  assert.deepEqual(rowTexts(w), ["VC/cms"]);
  assert.equal(search.mock.calls.length, 0, "the search waits for typing to pause");
  vi.advanceTimersByTime(350);
  await flushPromises();
  assert.equal(w.find("#picker-status").text(), "Ищу на GitHub…");
  assert.deepEqual(search.mock.calls[0], ["t", { scoped: "cms in:name user:VC user:Other user:ivan", global: "cms in:name" }]);
  found([r("VC/cms"), r("VC/front"), r("Far/cms-x", { openPullRequests: { totalCount: 3 } })]);
  await flushPromises();
  assert.deepEqual(rowTexts(w), ["VC/cms", "[Поиск на GitHub]", "Far/cms-x"], "a selected search hit is left out");
  assert.deepEqual(tags(w, "Far/cms-x"), ["3 открытых PR"]);
  assert.equal(w.find("#picker-status").text(), "");

  await input.setValue("new/repo");
  assert.deepEqual(rowTexts(w), ["new/repo"]);
  assert.deepEqual(tags(w, "new/repo"), ["добавить вручную"]);

  search.mockRejectedValue(new Error("rate limit"));
  vi.advanceTimersByTime(350);
  await flushPromises();
  assert.equal(w.find("#picker-status").text(), "Поиск не удался: rate limit");

  search.mockResolvedValue([]);
  await input.setValue("zz");
  vi.advanceTimersByTime(350);
  await flushPromises();
  assert.equal(w.find("#picker-status").text(), "Ничего не найдено");
});

test("a result for an older query never lands", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let found!: (repos: unknown[]) => void;
  search.mockImplementation(() => new Promise((resolve) => (found = resolve)));
  const w = await mountPicker();
  await w.find("#repo-search").setValue("cms");
  vi.advanceTimersByTime(350);
  await flushPromises();
  await w.find("#repo-search").setValue("");
  assert.equal(w.find("#picker-status").text(), "");
  found([r("Far/cms-x")]);
  await flushPromises();
  assert.equal(row(w, "Far/cms-x").exists(), false);
});

test("without a token GitHub is not searched", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const w = await mountPicker({ searchToken: "" });
  await w.find("#repo-search").setValue("cms");
  vi.advanceTimersByTime(1000);
  await flushPromises();
  assert.equal(search.mock.calls.length, 0);
});

test("Enter in the search adds the first row; ArrowDown and ArrowUp move between the search and the rows", async () => {
  const w = await mountPicker({ modelValue: ["VC/front", "Other/*"] });
  const input = w.find("#repo-search");
  await input.trigger("keydown", { key: "ArrowDown" });
  assert.equal((document.activeElement as HTMLElement).dataset.repo, "VC/*");
  await row(w, "VC/*").trigger("keydown", { key: "ArrowDown" });
  assert.equal((document.activeElement as HTMLElement).dataset.repo, "ivan/*");
  await row(w, "ivan/*").trigger("keydown", { key: "ArrowUp" });
  await row(w, "VC/*").trigger("keydown", { key: "ArrowUp" });
  assert.equal(document.activeElement, input.element);

  await input.setValue("lib");
  await input.trigger("keydown", { key: "Enter" });
  assert.deepEqual(w.props("modelValue"), ["VC/front", "Other/*"], "a covered repo is not offered, so Enter adds nothing");

  await input.setValue("VC/");
  await input.trigger("keydown", { key: "Enter" });
  assert.deepEqual(w.props("modelValue"), ["VC/front", "Other/*", "VC/*"]);
  assert.equal(document.activeElement, input.element, "Enter keeps typing in the search");
});

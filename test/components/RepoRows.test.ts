import { afterEach, test } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import RepoRows from "../../components/options/RepoRows.vue";

let wrapper: VueWrapper<any> | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

function mountRows(props: Record<string, unknown> = {}) {
  const w = mount(RepoRows, {
    attachTo: document.body,
    props: {
      modelValue: {},
      sources: [],
      ids: { list: "folders", repo: "folder-repo", add: "folder-add", error: "folder-error", empty: "folders-empty" },
      listClass: "folders",
      inputAttrs: { type: "text", placeholder: "Без папки" },
      inputLabel: "Папка для",
      emptyText: "Пусто",
      "onUpdate:modelValue": (v: Record<string, string>) => w.setProps({ modelValue: v }),
      ...props,
    },
  });
  wrapper = w;
  return w;
}

const rows = (w: VueWrapper<any>) =>
  w.findAll("#folders li").map((li) => {
    const input = li.find("input").element as HTMLInputElement;
    return `${li.find(".folders__repo").text()}=${input.value}${li.find(".chip__remove").exists() ? " ×" : ""}`;
  });

test("source repos always get a row; other stored repos follow and can be removed", async () => {
  const w = mountRows({ sources: ["o/r", "o/s"], modelValue: { "O/R": "/src/r", "x/y": "/src/y" } });
  assert.deepEqual(rows(w), ["o/r=/src/r", "o/s=", "x/y=/src/y ×"]);
  const first = w.find("#folders li");
  assert.equal(first.find(".folders__repo").attributes("title"), "o/r");
  assert.equal(first.find(".repo-owner").text(), "o/");
  assert.equal(first.find(".repo-name").text(), "r");
  assert.equal(first.find("input").attributes("aria-label"), "Папка для o/r");
  assert.equal(first.find("input").attributes("placeholder"), "Без папки");
  assert.equal(w.find("#folders-empty").attributes("hidden"), "");

  await w.find("#folders li:nth-child(3) .chip__remove").trigger("click");
  assert.deepEqual(w.props("modelValue"), { "O/R": "/src/r" });
  assert.deepEqual(rows(w), ["o/r=/src/r", "o/s="]);
});

test("typing in a row keeps the value under the stored spelling of the repo", async () => {
  const w = mountRows({ sources: ["o/r", "o/s"], modelValue: { "O/R": "/a" } });
  await w.find('input[aria-label="Папка для o/r"]').setValue("/b");
  await w.find('input[aria-label="Папка для o/s"]').setValue("/c");
  assert.deepEqual(w.props("modelValue"), { "O/R": "/b", "o/s": "/c" });
});

test("rows follow the sources", async () => {
  const w = mountRows({ sources: [] });
  assert.equal(w.find("#folders-empty").attributes("hidden"), undefined);
  assert.equal(w.find("#folders-empty").text(), "Пусто");
  await w.setProps({ sources: ["o/r"] });
  assert.deepEqual(rows(w), ["o/r="]);
  assert.equal(w.find("#folders-empty").attributes("hidden"), "");
});

test("«Добавить» adds a typed owner/name or a URL and focuses its row", async () => {
  const w = mountRows({ sources: ["o/r"] });
  await w.find("#folder-repo").setValue("https://github.com/x/y");
  await w.find("#folder-add").trigger("click");
  await flushPromises();
  assert.deepEqual(rows(w), ["o/r=", "x/y= ×"]);
  assert.deepEqual(w.props("modelValue"), { "x/y": "" });
  assert.equal((w.find("#folder-repo").element as HTMLInputElement).value, "");
  assert.equal(document.activeElement?.getAttribute("aria-label"), "Папка для x/y");

  await w.find("#folder-repo").setValue("O/R");
  await w.find("#folder-repo").trigger("keydown", { key: "Enter" });
  await flushPromises();
  assert.deepEqual(rows(w), ["o/r=", "x/y= ×"], "a repo that has a row gets no second one");
  assert.equal(document.activeElement?.getAttribute("aria-label"), "Папка для o/r");
});

test("a wildcard or a non-repo shows an error that goes once you type; an empty field does nothing", async () => {
  const w = mountRows();
  const error = () => w.find("#folder-error");
  assert.equal(error().attributes("hidden"), "");
  assert.equal(error().attributes("role"), "alert");

  await w.find("#folder-add").trigger("click");
  assert.equal(error().attributes("hidden"), "");

  await w.find("#folder-repo").setValue("o/*");
  await w.find("#folder-add").trigger("click");
  assert.equal(error().attributes("hidden"), undefined);
  assert.equal(error().text(), "Нужно точное имя репозитория: owner/name");
  assert.deepEqual(w.props("modelValue"), {});

  await w.find("#folder-repo").setValue("o/");
  assert.equal(error().attributes("hidden"), "");
});

test("approval rows take numbers", () => {
  const w = mountRows({
    sources: ["o/r"],
    modelValue: { "o/r": "2" },
    inputAttrs: { type: "number", min: "1", max: "10", step: "1", placeholder: "как в GitHub" },
    inputLabel: "Сколько апрувов нужно для",
    emptyText: undefined,
  });
  const input = w.find("#folders input");
  assert.equal(input.attributes("type"), "number");
  assert.equal(input.attributes("min"), "1");
  assert.equal(input.attributes("max"), "10");
  assert.equal((input.element as HTMLInputElement).value, "2");
  assert.equal(input.attributes("aria-label"), "Сколько апрувов нужно для o/r");
  assert.equal(w.find("#folders-empty").exists(), false);
});

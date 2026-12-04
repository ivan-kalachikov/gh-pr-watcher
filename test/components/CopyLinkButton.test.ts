import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import CopyLinkButton from "../../components/popup/CopyLinkButton.vue";
import { platformStub } from "./platform-stub";
import { setLanguage } from "../../lib/i18n.js";

const URL = "https://github.com/acme/app/pull/7";
let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

function mountButton() {
  const stub = platformStub();
  wrapper = mount(CopyLinkButton, { props: { url: URL, number: 7 }, global: { provide: stub.provide } });
  return { w: wrapper, stub };
}

test("a click copies the PR link, says so for a moment and keeps the popup open", async () => {
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  const { w, stub } = mountButton();
  const button = w.find("button");
  assert.equal(button.attributes("title"), "Скопировать ссылку");
  assert.equal(button.attributes("aria-label"), "Скопировать ссылку на #7");

  await button.trigger("click");
  await flushPromises();
  assert.deepEqual(vi.mocked(stub.platform.clipboard.writeText).mock.calls, [[URL]]);
  assert.equal(button.attributes("title"), "Ссылка скопирована");
  assert.equal(w.find("[aria-live]").text(), "Ссылка скопирована");
  assert.ok(button.classes("act--done"));
  assert.equal(close.mock.calls.length, 0);

  vi.advanceTimersByTime(1500);
  await flushPromises();
  assert.equal(button.attributes("title"), "Скопировать ссылку");
  assert.equal(w.find("[aria-live]").text(), "");
  close.mockRestore();
});

test("a failed copy says it failed", async () => {
  const { w, stub } = mountButton();
  vi.mocked(stub.platform.clipboard.writeText).mockRejectedValueOnce(new Error("denied"));
  await w.find("button").trigger("click");
  await flushPromises();
  assert.equal(w.find("button").attributes("title"), "Не удалось скопировать ссылку");
  assert.equal(w.find("[aria-live]").text(), "Не удалось скопировать ссылку");
});

test("the labels follow the language", async () => {
  setLanguage("en");
  const { w } = mountButton();
  assert.equal(w.find("button").attributes("title"), "Copy link");
  assert.equal(w.find("button").attributes("aria-label"), "Copy link to #7");
  await w.find("button").trigger("click");
  await flushPromises();
  assert.equal(w.find("button").attributes("title"), "Link copied");
});

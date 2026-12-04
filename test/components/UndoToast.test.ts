import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { effectScope } from "vue";
import { mount, type VueWrapper } from "@vue/test-utils";
import UndoToast from "../../components/popup/UndoToast.vue";
import { TOAST_MS, useUndoToast } from "../../composables/useUndoToast";

let wrapper: VueWrapper | null = null;
const scope = effectScope();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

function mountToast() {
  const toast = scope.run(() => useUndoToast())!;
  wrapper = mount(UndoToast, { props: { toast }, attachTo: document.body });
  return { w: wrapper, toast };
}

const visible = (w: VueWrapper) => w.find(".toast").classes("is-visible");

test("the toast says what was hidden and fades after a few seconds", async () => {
  const { w, toast } = mountToast();
  assert.equal(w.find(".toast").attributes("role"), "status");
  assert.equal(w.find(".toast__undo").exists(), false, "empty until the first hide");

  const undo = vi.fn();
  toast.show("Скрыто", undo);
  await w.vm.$nextTick();
  assert.ok(visible(w));
  assert.equal(w.find(".toast__text").text(), "Скрыто");
  assert.equal(w.find(".toast__undo").text(), "Отменить");
  assert.equal(w.find(".toast__undo").attributes("aria-keyshortcuts"), "Control+Z Meta+Z");

  vi.advanceTimersByTime(TOAST_MS - 1);
  await w.vm.$nextTick();
  assert.ok(visible(w));
  vi.advanceTimersByTime(1);
  await w.vm.$nextTick();
  assert.equal(visible(w), false);
  assert.equal((w.find(".toast__undo").element as HTMLButtonElement).disabled, true);
  assert.equal(undo.mock.calls.length, 0);
});

test("the countdown pauses while the pointer or focus is on the toast", async () => {
  const { w, toast } = mountToast();
  toast.show("Скрыто", () => {});
  vi.advanceTimersByTime(2000);
  await w.find(".toast").trigger("mouseenter");
  vi.advanceTimersByTime(60_000);
  await w.vm.$nextTick();
  assert.ok(visible(w), "paused under the pointer");

  await w.find(".toast").trigger("mouseleave");
  vi.advanceTimersByTime(TOAST_MS - 2000 - 1);
  await w.vm.$nextTick();
  assert.ok(visible(w), "resumes with the time that was left");
  await w.find(".toast").trigger("focusin");
  vi.advanceTimersByTime(60_000);
  await w.vm.$nextTick();
  assert.ok(visible(w), "paused while focused");

  await w.find(".toast").trigger("focusout");
  vi.advanceTimersByTime(1499);
  await w.vm.$nextTick();
  assert.ok(visible(w), "at least 1.5 s are left after a pause");
  vi.advanceTimersByTime(1);
  await w.vm.$nextTick();
  assert.equal(visible(w), false);
});

test("«Отменить» and Ctrl+Z undo the last hide once", async () => {
  const { w, toast } = mountToast();
  const undo = vi.fn();
  toast.show("Скрыто", undo);
  await w.vm.$nextTick();
  document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyZ", ctrlKey: true, shiftKey: true }));
  assert.equal(undo.mock.calls.length, 0, "Ctrl+Shift+Z is not undo");
  document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyZ", metaKey: true }));
  assert.equal(undo.mock.calls.length, 1);
  await w.vm.$nextTick();
  assert.equal(visible(w), false);
  document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyZ", ctrlKey: true }));
  assert.equal(undo.mock.calls.length, 1);

  const next = vi.fn();
  toast.show("Скрыты PR от bob", next);
  await w.vm.$nextTick();
  await w.find(".toast__undo").trigger("click");
  assert.equal(next.mock.calls.length, 1);
  assert.equal(w.find(".toast__text").text(), "Скрыты PR от bob");
});

import { test } from "vitest";
import assert from "node:assert/strict";
import { mount } from "@vue/test-utils";
import SortPicker from "../../components/popup/SortPicker.vue";
import { reviewSorts } from "../../lib/review-view.js";

const SORTS = reviewSorts();

test("the sort picker shows the chosen sort and lists every option", () => {
  const w = mount(SortPicker, { props: { sorts: SORTS, modelValue: "smallest" } });
  assert.equal(w.find(".sort").attributes("title"), "Сортировка");
  assert.equal(w.find(".sort__label").text(), "Маленькие сначала");
  const select = w.find("select.sort__select").element as HTMLSelectElement;
  assert.equal(select.value, "smallest");
  assert.equal(select.getAttribute("aria-label"), "Сортировка");
  assert.equal([...select.options].filter((o) => o.selected).length, 1);
  assert.deepEqual(
    [...select.options].map((o) => o.textContent),
    ["Нужнее всего", "Дольше всех ждут", "Новые", "Никто не ревьюил", "Маленькие сначала"],
  );

  const bogus = mount(SortPicker, { props: { sorts: SORTS, modelValue: "bogus" } });
  assert.equal(bogus.find(".sort__label").text(), "Нужнее всего");
});

test("choosing an option reports the new sort", async () => {
  const w = mount(SortPicker, { props: { sorts: SORTS, modelValue: "need" } });
  await w.find("select").setValue("oldest");
  assert.deepEqual(w.emitted("update:modelValue"), [["oldest"]]);
});

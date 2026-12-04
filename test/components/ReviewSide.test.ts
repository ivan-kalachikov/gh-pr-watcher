import { test } from "vitest";
import assert from "node:assert/strict";
import { mount } from "@vue/test-utils";
import ReviewSide from "../../components/popup/ReviewSide.vue";
import { pr } from "../fixtures/review.js";

const side = (o: Record<string, unknown>) => mount(ReviewSide, { props: { pr: pr(o) } });
const parts = (o: Record<string, unknown>) =>
  [...side(o).element.children].map((el) => ({ cls: el.getAttribute("class"), title: el.getAttribute("title"), text: el.textContent }));

test("the right side holds only the size letter when nothing else is going on", () => {
  const w = side({ additions: 300, deletions: 50, changedFiles: 4 });
  assert.ok(w.classes("rv__side"));
  assert.deepEqual(parts({ additions: 300, deletions: 50, changedFiles: 4 }), [{ cls: "size", title: "+300 −50, 4 файла", text: "M" }]);
  assert.equal(w.find(".st, .rv__threads, .pill").exists(), false);
});

test("the right side shows ✕ over ✓, with the logins in the tooltip", () => {
  const both = side({ approvedBy: ["bob", "carol"], changesRequestedBy: ["dave"] });
  assert.equal(both.find(".st.st--red").attributes("title"), "Просят изменения: dave");
  assert.equal(both.find(".st--green").exists(), false);
  assert.doesNotMatch(both.html(), /Апрув/);

  const approved = side({ approvedBy: ["bob", "carol"] });
  assert.equal(approved.find(".st.st--green").attributes("title"), "Апрув: bob, carol");
  assert.equal(approved.find(".st--red").exists(), false);

  const odd = side({ approvedBy: ['x"><b>'] });
  assert.equal(odd.find(".st--green").attributes("title"), 'Апрув: x"><b>');
  assert.equal(odd.find("b").exists(), false);
});

test("the right side counts threads only while some wait for the author", () => {
  const waiting = side({ threads: { resolved: 2, unresolved: 3, unanswered: 1, answered: 2 } }).find(".rv__threads");
  assert.equal(waiting.attributes("title"), "Треды: решено 2 из 5, без ответа автора 1");
  assert.equal(waiting.text(), "1");
  assert.ok(waiting.find("svg.icon").exists());

  for (const threads of [{ resolved: 2, unresolved: 2, unanswered: 0, answered: 2 }, { resolved: 4, unresolved: 0, unanswered: 0, answered: 0 }, undefined]) {
    const w = side({ threads });
    assert.equal(w.find(".rv__threads").exists(), false);
    assert.doesNotMatch(w.html(), /Треды/);
  }
});

test("the right side shows a CI dot only for red and yellow CI", () => {
  const dot = { FAILURE: ["red", "CI упал"], ERROR: ["red", "CI: ошибка"], PENDING: ["yellow", "CI выполняется"], EXPECTED: ["yellow", "CI ожидает запуска"] };
  for (const [ci, [color, title]] of Object.entries(dot)) {
    const st = side({ ci }).find(".st");
    assert.ok(st.classes(`st--${color}`), ci);
    assert.equal(st.attributes("title"), title, ci);
  }
  for (const ci of ["SUCCESS", null, "WHATEVER"]) {
    assert.equal(side({ ci }).find(".st").exists(), false, String(ci));
  }
});

test("the right side keeps size, review state, threads and CI in that order", () => {
  const order = parts({
    additions: 900,
    deletions: 200,
    changesRequestedBy: ["dave"],
    threads: { resolved: 0, unresolved: 2, unanswered: 2, answered: 0 },
    ci: "FAILURE",
  }).map((p) => p.title);
  assert.deepEqual(order, ["+900 −200, 3 файла", "Просят изменения: dave", "Треды: решено 0 из 2, без ответа автора 2", "CI упал"]);
});

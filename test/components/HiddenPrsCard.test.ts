import { afterEach, test } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import HiddenPrsCard from "../../components/options/HiddenPrsCard.vue";
import { platformStub } from "./platform-stub";

let wrapper: VueWrapper | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const entry = (number: number, ignoredAt: string, o: Record<string, unknown> = {}) => ({
  ignoredAt,
  repo: "o/r",
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  ...o,
});

async function mountCard(data: Record<string, any> = {}) {
  const stub = platformStub(data);
  wrapper = mount(HiddenPrsCard, { global: { provide: stub.provide } });
  await flushPromises();
  return { w: wrapper, stub };
}

const titles = (w: VueWrapper) => w.findAll("#hidden-list li").map((li) => li.find("a, span").text());

test("the card stays hidden while nothing is hidden", async () => {
  const { w } = await mountCard();
  assert.equal(w.find("#hidden-card").attributes("hidden"), "");
  assert.equal(w.findAll("#hidden-list li").length, 0);
});

test("hidden PRs show the latest first, link only to github.com and open in a new tab", async () => {
  const { w } = await mountCard({
    reviewIgnored: {
      "o/r#1": entry(1, "2026-12-01T00:00:00Z"),
      "o/r#2": entry(2, "2026-12-03T00:00:00Z", { url: "https://evil.example/2" }),
      "o/r#3": entry(3, "2026-12-02T00:00:00Z"),
    },
  });
  assert.equal(w.find("#hidden-card").attributes("hidden"), undefined);
  assert.deepEqual(titles(w), ["o/r#2 PR 2", "o/r#3 PR 3", "o/r#1 PR 1"]);
  const rows = w.findAll("#hidden-list li");
  assert.equal(rows[0]!.find("a").exists(), false);
  const link = rows[1]!.find("a");
  assert.equal(link.attributes("href"), "https://github.com/o/r/pull/3");
  assert.equal(link.attributes("target"), "_blank");
  assert.equal(link.attributes("title"), "PR 3");
  assert.equal(link.find(".repo-owner").text(), "o/r#3");
  assert.equal(rows[1]!.find("button").text(), "Вернуть");
});

test("«Вернуть» and «Вернуть все» ask the background, and the list follows storage live", async () => {
  const { w, stub } = await mountCard({
    reviewIgnored: { "o/r#1": entry(1, "2026-12-01T00:00:00Z"), "o/r#2": entry(2, "2026-12-02T00:00:00Z") },
  });
  await w.findAll("#hidden-list button")[0]!.trigger("click");
  await flushPromises();
  assert.deepEqual(stub.sent.at(-1), { type: "unignore", key: "o/r#2" });
  assert.deepEqual(titles(w), ["o/r#1 PR 1"]);

  await stub.store.set({ reviewIgnored: { ...stub.data.reviewIgnored, "o/r#5": entry(5, "2026-12-04T00:00:00Z") } });
  await flushPromises();
  assert.deepEqual(titles(w), ["o/r#5 PR 5", "o/r#1 PR 1"]);

  await w.find("#unignore-all").trigger("click");
  await flushPromises();
  assert.deepEqual(stub.types().at(-1), "unignoreAll");
  assert.equal(w.find("#hidden-card").attributes("hidden"), "");
});

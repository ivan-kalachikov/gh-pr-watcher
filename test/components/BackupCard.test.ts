import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import BackupCard from "../../components/options/BackupCard.vue";
import { platformStub } from "./platform-stub";
import { setLanguage } from "../../lib/i18n.js";

let wrapper: VueWrapper | null = null;
let blobs: Blob[] = [];
let downloads: string[] = [];

beforeEach(() => {
  localStorage.clear();
  blobs = [];
  downloads = [];
  URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), "blob:backup"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
});

const seed = {
  settings: { token: "secret", repos: ["o/r"], review: { repos: ["o/*"], approvals: { "o/r": 2 } } },
  reviewIgnored: { "o/r#1": { ignoredAt: "2026-12-01T00:00:00Z", repo: "o/r", number: 1, title: "t" } },
  reviewHiddenAuthors: { bot: { login: "bot", hiddenAt: "2026-12-01T00:00:00Z" } },
  state: { prs: {}, lastCheck: "2026-12-04T09:00:00Z" },
};

function mountCard(data: Record<string, any> = seed) {
  const stub = platformStub(data);
  wrapper = mount(BackupCard, { global: { provide: stub.provide } });
  return { w: wrapper, stub };
}

async function chooseFile(w: VueWrapper, text: string) {
  const input = w.find("#import-file");
  Object.defineProperty(input.element, "files", { value: [new File([text], "backup.json", { type: "application/json" })], configurable: true });
  await input.trigger("change");
  await flushPromises();
}

test("export saves storage and popup state without the token unless asked", async () => {
  localStorage.setItem("popupTab", "review");
  const { w } = mountCard();
  await w.find("#export").trigger("click");
  await flushPromises();
  const file = JSON.parse(await blobs[0]!.text());
  assert.equal(file.app, "gh-pr-watcher");
  assert.equal(file.version, 1);
  assert.equal(file.storage.settings.token, "");
  assert.deepEqual(file.storage.reviewIgnored, seed.reviewIgnored);
  assert.deepEqual(file.localStorage, { popupTab: "review" });
  assert.match(downloads[0]!, /^gh-pr-watcher-settings-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(w.find("#backup-msg").text(), "Файл сохранён, без токена.");

  await w.find("#backup-token").setValue(true);
  await w.find("#export").trigger("click");
  await flushPromises();
  assert.equal(JSON.parse(await blobs[1]!.text()).storage.settings.token, "secret");
  assert.equal(w.find("#backup-msg").text(), "Файл сохранён, в нём есть токен.");
});

test("a file that is not a settings file is refused with a message", async () => {
  const { w, stub } = mountCard();
  await chooseFile(w, '{"app":"other"}');
  assert.equal(w.find("#backup-msg").text(), "Это не файл настроек GitHub PR Watcher");
  assert.ok(w.find("#backup-msg").classes("msg--error"));
  assert.equal(stub.data.settings.token, "secret");
  assert.equal(w.emitted("imported"), undefined);
});

test("import asks first; declining changes nothing", async () => {
  const confirm = vi.fn(() => false);
  window.confirm = confirm;
  const { w, stub } = mountCard();
  await chooseFile(w, JSON.stringify({ app: "gh-pr-watcher", version: 1, storage: { settings: { repos: ["x/y"] } }, localStorage: {} }));
  assert.equal(confirm.mock.calls.length, 1);
  assert.deepEqual(stub.data.settings.repos, ["o/r"]);
  assert.equal(w.emitted("imported"), undefined);
});

test("import replaces storage in one write, keeps the token when the file has none, and replaces popup state", async () => {
  window.confirm = vi.fn(() => true);
  localStorage.setItem("stale", "x");
  const { w, stub } = mountCard();
  const writes: string[][] = [];
  stub.store.onChanged((changes) => writes.push(Object.keys(changes).sort()));
  const file = {
    app: "gh-pr-watcher",
    version: 1,
    exportedAt: "2026-12-04T10:00:00.000Z",
    storage: {
      settings: { token: "", repos: ["x/y"] },
      reviewIgnored: { "x/y#9": { ignoredAt: "2026-12-02T00:00:00Z" } },
      reviewState: { queue: {}, waiting: {} },
    },
    localStorage: { popupTab: "mine", collapsedRepos: '["x/y"]' },
  };
  await chooseFile(w, JSON.stringify(file));
  assert.deepEqual(writes, [["reviewHiddenAuthors", "state"], ["reviewIgnored", "reviewState", "settings"]]);
  assert.deepEqual(stub.data.settings, { token: "secret", repos: ["x/y"] });
  assert.deepEqual(Object.keys(stub.data.reviewIgnored), ["x/y#9"]);
  assert.equal(stub.data.reviewHiddenAuthors, undefined);
  assert.equal(localStorage.getItem("stale"), null);
  assert.equal(localStorage.getItem("collapsedRepos"), '["x/y"]');
  assert.equal(w.emitted("imported")?.length, 1);
});

test("in English, the import question and the export note are in English", async () => {
  setLanguage("en");
  const confirm = vi.fn(() => false);
  window.confirm = confirm;
  const { w } = mountCard();
  assert.equal(w.find("h2").text(), "Move settings");
  await chooseFile(w, JSON.stringify({ app: "gh-pr-watcher", version: 1, storage: {}, localStorage: {} }));
  assert.deepEqual(confirm.mock.calls[0], ["Importing replaces all current settings, hidden PRs and the popup state. Continue?"]);
  await w.find("#export").trigger("click");
  await flushPromises();
  assert.equal(w.find("#backup-msg").text(), "File saved, without the token.");
});

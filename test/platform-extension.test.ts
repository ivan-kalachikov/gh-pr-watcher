import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { platform } from "../platform/extension";

type Listener = (...args: any[]) => any;

function event() {
  const listeners = new Set<Listener>();
  return {
    addListener: (fn: Listener) => void listeners.add(fn),
    removeListener: (fn: Listener) => void listeners.delete(fn),
    fire: (...args: unknown[]) => [...listeners].map((fn) => fn(...args)),
    get size() {
      return listeners.size;
    },
  };
}

function chromeStub() {
  return {
    alarms: { get: vi.fn(), create: vi.fn(), clear: vi.fn(), onAlarm: event() },
    tabs: { create: vi.fn(), update: vi.fn(), query: vi.fn() },
    windows: { update: vi.fn() },
    notifications: { create: vi.fn(), clear: vi.fn(), onClicked: event(), onClosed: event() },
    runtime: {
      sendMessage: vi.fn(),
      openOptionsPage: vi.fn(),
      getURL: (path: string) => `chrome-extension://id/${path}`,
      getContexts: vi.fn(async () => [] as unknown[]),
      ContextType: { TAB: "TAB" },
      onMessage: event(),
      onInstalled: event(),
      onStartup: event(),
    },
    storage: {
      local: { get: vi.fn(async () => ({ a: 1 })), set: vi.fn(), remove: vi.fn(), onChanged: event() },
      session: { get: vi.fn(), set: vi.fn(), remove: vi.fn(), onChanged: event() },
    },
  };
}

let chrome: ReturnType<typeof chromeStub>;

beforeEach(() => {
  chrome = chromeStub();
  vi.stubGlobal("chrome", chrome);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("timer.ensure keeps a timer with the same period and creates one otherwise", async () => {
  chrome.alarms.get.mockResolvedValue({ name: "poll", periodInMinutes: 5 });
  await platform.timer.ensure("poll", 5);
  assert.equal(chrome.alarms.create.mock.calls.length, 0);

  await platform.timer.ensure("poll", 10);
  chrome.alarms.get.mockResolvedValue(undefined);
  await platform.timer.ensure("poll", 2);
  assert.deepEqual(chrome.alarms.create.mock.calls, [
    ["poll", { delayInMinutes: 10, periodInMinutes: 10 }],
    ["poll", { delayInMinutes: 2, periodInMinutes: 2 }],
  ]);
});

test("timer.onFire passes the timer name until unsubscribed", () => {
  const fired: string[] = [];
  const off = platform.timer.onFire((name) => fired.push(name));
  chrome.alarms.onAlarm.fire({ name: "poll" });
  off();
  chrome.alarms.onAlarm.fire({ name: "poll" });
  assert.deepEqual(fired, ["poll"]);
  assert.equal(chrome.alarms.onAlarm.size, 0);
});

test("open.appLink navigates the current tab, or opens a background tab when there is none", async () => {
  chrome.tabs.query.mockResolvedValue([{ id: 7 }]);
  await platform.open.appLink("claude://code/new?q=x");
  assert.deepEqual(chrome.tabs.update.mock.calls, [[7, { url: "claude://code/new?q=x" }]]);

  chrome.tabs.query.mockResolvedValue([]);
  await platform.open.appLink("claude://code/new?q=y");
  assert.deepEqual(chrome.tabs.create.mock.calls, [[{ url: "claude://code/new?q=y", active: false }]]);
});

test("open.url opens an active tab unless asked otherwise", async () => {
  await platform.open.url("https://github.com/o/r/pull/1");
  await platform.open.url("https://github.com/o/r/pull/2", { active: false });
  assert.deepEqual(chrome.tabs.create.mock.calls, [
    [{ url: "https://github.com/o/r/pull/1", active: true }],
    [{ url: "https://github.com/o/r/pull/2", active: false }],
  ]);
});

test("messaging.onMessage answers handled messages and leaves the others to other listeners", async () => {
  platform.messaging.onMessage((msg) => (msg.type === "ping" ? Promise.resolve({ ok: true }) : undefined));
  const sendResponse = vi.fn();

  assert.deepEqual(chrome.runtime.onMessage.fire({ type: "other" }, {}, sendResponse), [false]);
  assert.deepEqual(chrome.runtime.onMessage.fire({ type: "ping" }, {}, sendResponse), [true]);
  await vi.waitFor(() => assert.deepEqual(sendResponse.mock.calls, [[{ ok: true }]]));
});

test("notifications.show creates a basic notification with the extension icon", async () => {
  await platform.notifications.show("pr:o/r#1:1", { title: "r#1 · Fix", message: "✅ Апрув: bob" });
  assert.deepEqual(chrome.notifications.create.mock.calls, [
    [
      "pr:o/r#1:1",
      { type: "basic", iconUrl: "icons/icon-128.png", title: "r#1 · Fix", message: "✅ Апрув: bob", priority: 1 },
    ],
  ]);
});

test("storage reads everything without keys and reports changes of its own area", async () => {
  assert.deepEqual(await platform.storage.local.get(), { a: 1 });
  assert.deepEqual(chrome.storage.local.get.mock.calls, [[null]]);

  const seen: unknown[] = [];
  platform.storage.local.onChanged((changes) => seen.push(changes));
  chrome.storage.local.onChanged.fire({ settings: { newValue: 1 } });
  assert.deepEqual(seen, [{ settings: { newValue: 1 } }]);
  assert.equal(chrome.storage.session.onChanged.size, 0);
});

test("settings opens the options page; a section reuses an open settings tab or opens a new one", async () => {
  await platform.open.settings();
  assert.equal(chrome.runtime.openOptionsPage.mock.calls.length, 1);

  await platform.open.settings("review");
  assert.deepEqual(chrome.tabs.create.mock.calls, [[{ url: "chrome-extension://id/options.html#review" }]]);

  chrome.runtime.getContexts.mockResolvedValue([
    { documentUrl: "chrome-extension://id/popup.html", tabId: 3, windowId: 1 },
    { documentUrl: "chrome-extension://id/options.html#general", tabId: 7, windowId: 2 },
  ]);
  await platform.open.settings("mine");
  assert.deepEqual(chrome.tabs.update.mock.calls, [[7, { url: "chrome-extension://id/options.html#mine", active: true }]]);
  assert.deepEqual(chrome.windows.update.mock.calls, [[2, { focused: true }]]);
  assert.equal(chrome.tabs.create.mock.calls.length, 1);
});

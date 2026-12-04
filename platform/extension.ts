import type { Browser } from "wxt/browser";
import type { KeyValueStore, Platform, Unsubscribe } from "./index";

declare const chrome: typeof Browser;

const NOTIFICATION_ICON = "icons/icon-128.png";

function listen<T extends (...args: any[]) => any>(event: Browser.events.Event<T>, listener: T): Unsubscribe {
  event.addListener(listener);
  return () => event.removeListener(listener);
}

function store(area: "local" | "session"): KeyValueStore {
  return {
    get: (keys) => chrome.storage[area].get(keys ?? null),
    set: (items) => chrome.storage[area].set(items),
    remove: (keys) => chrome.storage[area].remove(keys),
    onChanged: (listener) => listen(chrome.storage[area].onChanged, (changes) => listener(changes)),
  };
}

export const platform: Platform = {
  storage: { local: store("local"), session: store("session") },

  timer: {
    async ensure(name, periodMin) {
      const current = await chrome.alarms.get(name);
      if (current?.periodInMinutes === periodMin) return;
      await chrome.alarms.create(name, { delayInMinutes: periodMin, periodInMinutes: periodMin });
    },
    async clear(name) {
      await chrome.alarms.clear(name);
    },
    onFire: (listener) => listen(chrome.alarms.onAlarm, (alarm) => listener(alarm.name)),
  },

  notifications: {
    async show(id, { title, message }) {
      await chrome.notifications.create(id, { type: "basic", iconUrl: NOTIFICATION_ICON, title, message, priority: 1 });
    },
    async clear(id) {
      await chrome.notifications.clear(id);
    },
    onClicked: (listener) => listen(chrome.notifications.onClicked, (id) => listener(id)),
    onClosed: (listener) => listen(chrome.notifications.onClosed, (id) => listener(id)),
  },

  open: {
    async url(url, { active = true } = {}) {
      await chrome.tabs.create({ url, active });
    },
    async appLink(url) {
      // Navigating the current tab to an external scheme leaves no blank tab behind.
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id !== undefined) await chrome.tabs.update(tab.id, { url });
      else await chrome.tabs.create({ url, active: false });
    },
    async settings() {
      await chrome.runtime.openOptionsPage();
    },
  },

  indicator: {
    async setBadge({ text, color }) {
      await chrome.action.setBadgeText({ text });
      await chrome.action.setBadgeBackgroundColor({ color });
    },
    async setTitle(title) {
      await chrome.action.setTitle({ title });
    },
  },

  lifecycle: {
    onInstalled: (listener) => listen(chrome.runtime.onInstalled, () => listener()),
    onStartup: (listener) => listen(chrome.runtime.onStartup, () => listener()),
  },

  messaging: {
    send: (message) => chrome.runtime.sendMessage(message),
    onMessage: (handler) =>
      listen(chrome.runtime.onMessage, (message, _sender, sendResponse) => {
        const response = handler(message);
        if (!response) return false;
        response.then(sendResponse);
        // Keeps the channel open until the response is sent.
        return true;
      }),
  },
};

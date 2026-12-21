import { afterEach, test } from "vitest";
import assert from "node:assert/strict";
import { keyringMessage, panelBadge } from "../gnome/src/panel-badge.js";
import { COLOR_ALERT, COLOR_INFO } from "../lib/badge.js";
import { setLanguage } from "../lib/i18n.js";

afterEach(() => setLanguage("ru"));

const core = { text: "!", color: COLOR_ALERT, title: "GitHub PR Watcher — Add a token in the settings" };

test("a keyring failure turns the badge into an auth error with the keyring message", () => {
  setLanguage("en");
  const error = Object.assign(new Error("Cannot read the GitHub token in the keyring: locked"), { kind: "auth" });
  assert.deepEqual(panelBadge(core, error), {
    text: "!",
    color: COLOR_ALERT,
    title: "GitHub PR Watcher — Cannot read the token from the GNOME keyring. Unlock it or save the token in the settings again",
  });
  assert.equal(panelBadge({ text: "3", color: COLOR_INFO, title: "GitHub PR Watcher — 3 new" }, error).text, "!");
});

test("without a keyring failure the core's badge stays as it is", () => {
  assert.equal(panelBadge(core, null), core);
  assert.equal(panelBadge(null, null), null);
});

test("the keyring message is localized, or null when the keyring works", () => {
  setLanguage("ru");
  assert.match(keyringMessage(new Error("x")), /^Не удалось прочитать токен/);
  assert.equal(keyringMessage(null), null);
});

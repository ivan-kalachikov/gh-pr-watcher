import { afterEach, beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { startBackground } from "../core/background";
import { setupError } from "../lib/state.js";
import { createFakePlatform } from "./fixtures/fake-platform";

let fake: ReturnType<typeof createFakePlatform>;
let bg: ReturnType<typeof startBackground>;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("fetch must not be called");
    }),
  );
  fake = createFakePlatform();
  bg = startBackground(fake, { browserLanguage: () => "en" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("refresh without a token writes setup errors to both halves", async () => {
  assert.deepEqual(await bg.handle({ type: "refresh" }), { ok: true });
  const { state, reviewState } = await fake.storage.local.get(["state", "reviewState"]);
  assert.deepEqual(state.lastError, setupError("token"));
  assert.deepEqual(reviewState.lastError, setupError("token"));
});

test("install without a token opens the settings", async () => {
  await fake.fire.installed();
  assert.deepEqual(fake.opened.settings, [undefined]);
});

test("unknown message type is not handled", () => {
  assert.equal(bg.handle({ type: "nope" }), undefined);
});

test("openClaude rejects non-claude links", async () => {
  const bad = (await bg.handle({ type: "openClaude", url: "https://x" })) as { ok: boolean };
  assert.equal(bad.ok, false);
  assert.deepEqual(fake.opened.appLinks, []);
  assert.deepEqual(await bg.handle({ type: "openClaude", url: "claude://code/new?q=a" }), { ok: true });
  assert.equal(fake.opened.appLinks.length, 1);
});

test("markRead clears unread for one key and updates the badge", async () => {
  const key = "o/r#1";
  const unread = { comments: 2, approvals: 0, changes: 0, ci: null };
  await fake.storage.local.set({ state: { prs: { [key]: { key, pending: [], unread } } } });
  await bg.handle({ type: "markRead", key });
  const { state } = await fake.storage.local.get("state");
  assert.deepEqual(state.prs[key].unread, { comments: 0, approvals: 0, changes: 0, ci: null });
  assert.equal(fake.badge.text, "");
});

import { test } from "vitest";
import assert from "node:assert/strict";
import { REMOTE_MESSAGES, parseRemoteReply, remoteHandler, remoteReply } from "../gnome/src/remote.js";
import { localeTag } from "../gnome/src/language.js";

test("a D-Bus Send reply is the handler's result as JSON", async () => {
  const handle = async (msg) => ({ ok: true, echo: msg.type });
  assert.equal(await remoteReply(handle, '{"type":"refresh"}'), '{"ok":true,"echo":"refresh"}');
});

test("a message nobody handles, bad JSON or a failing handler still gets a reply", async () => {
  assert.equal(await remoteReply(() => undefined, '{"type":"nope"}'), '{"ok":false,"error":"unhandled"}');
  assert.equal(await remoteReply(async () => undefined, "{}"), '{"ok":false,"error":"unhandled"}');
  assert.match(await remoteReply(async () => ({ ok: true }), "{not json"), /^\{"ok":false,"error":"invalid json/);
  assert.equal(await remoteReply(() => Promise.reject(new Error("boom")), "{}"), '{"ok":false,"error":"boom"}');
  assert.equal(
    await remoteReply(() => {
      throw new Error("sync boom");
    }, "{}"),
    '{"ok":false,"error":"sync boom"}',
  );
});

test("over D-Bus only state actions pass; opening links stays in the shell", async () => {
  const seen = [];
  const handle = remoteHandler((msg) => {
    seen.push(msg.type);
    return Promise.resolve({ ok: true });
  });
  for (const type of REMOTE_MESSAGES) assert.deepEqual(await handle({ type }), { ok: true });
  for (const type of ["open", "openReview", "openClaude", "openSettings", undefined]) assert.equal(handle({ type }), undefined);
  assert.equal(handle(null), undefined);
  assert.deepEqual(seen, REMOTE_MESSAGES);
  assert.ok(REMOTE_MESSAGES.includes("unignore") && REMOTE_MESSAGES.includes("refresh"));
});

test("GLib language names map to BCP-47-like tags", () => {
  assert.equal(localeTag("ru_RU.UTF-8"), "ru-RU");
  assert.equal(localeTag("zh_CN.utf8@pinyin"), "zh-CN");
  assert.equal(localeTag("de"), "de");
  assert.equal(localeTag("en_US"), "en-US");
  assert.equal(localeTag("C"), "en");
  assert.equal(localeTag("POSIX"), "en");
  assert.equal(localeTag("C.UTF-8"), "en");
  assert.equal(localeTag(undefined), "en");
  assert.equal(localeTag(""), "en");
});

test("the preferences read a reply as its value; ok: false and bad JSON reject", async () => {
  assert.deepEqual(parseRemoteReply('{"ok":true}'), { ok: true });
  assert.throws(() => parseRemoteReply('{"ok":false,"error":"unhandled"}'), /^Error: unhandled$/);
  assert.throws(() => parseRemoteReply("nope"), /invalid reply/);
  // A round trip through remoteReply: a failing handler's message reaches the caller.
  const json = await remoteReply(() => Promise.reject(new Error("boom")), '{"type":"unignore"}');
  assert.throws(() => parseRemoteReply(json), /^Error: boom$/);
});

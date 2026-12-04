import { test } from "vitest";
import assert from "node:assert/strict";
import { createSerial } from "../lib/serial.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("serial runs one function at a time in call order and passes results through", async () => {
  const serial = createSerial();
  const log = [];
  const slow = serial(async () => {
    log.push("a start");
    await tick();
    log.push("a end");
    return "a";
  });
  const fast = serial(async () => {
    log.push("b");
    return "b";
  });
  assert.deepEqual(await Promise.all([slow, fast]), ["a", "b"]);
  assert.deepEqual(log, ["a start", "a end", "b"]);
});

test("a failed function rejects its own call and does not stop the next one", async () => {
  const serial = createSerial();
  const failed = serial(async () => {
    throw new Error("boom");
  });
  const next = serial(async () => "ok");
  await assert.rejects(failed, /boom/);
  assert.equal(await next, "ok");
});

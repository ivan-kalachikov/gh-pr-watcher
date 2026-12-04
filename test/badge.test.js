import { test } from "vitest";
import assert from "node:assert/strict";
import { COLOR_ALERT, COLOR_INFO, badgeFor } from "../lib/badge.js";
import { EMPTY_STATE, SETUP_MINE } from "../lib/state.js";

const unread = (over = {}) => ({ comments: 0, approvals: 0, changes: 0, ci: null, ...over });
const settings = (reviewRepos = []) => ({ review: { repos: reviewRepos } });
const state = (over = {}) => ({ ...EMPTY_STATE, ...over });

test("no unread events: empty badge and the plain title", () => {
  const prs = { "o/r#1": { unread: unread() } };
  assert.deepEqual(badgeFor(state({ prs }), settings()), {
    text: "",
    color: COLOR_INFO,
    title: "GitHub PR Watcher",
  });
});

test("unread events are counted, capped at 99+, red on a change request or failed CI", () => {
  const comments = { "o/r#1": { unread: unread({ comments: 2 }) }, "o/r#2": { unread: unread({ ci: "success" }) } };
  assert.deepEqual(badgeFor(state({ prs: comments }), settings()), {
    text: "3",
    color: COLOR_INFO,
    title: "GitHub PR Watcher — новых: 3",
  });
  assert.equal(badgeFor(state({ prs: { "o/r#1": { unread: unread({ changes: 1 }) } } }), settings()).color, COLOR_ALERT);
  assert.equal(badgeFor(state({ prs: { "o/r#1": { unread: unread({ ci: "failure" }) } } }), settings()).color, COLOR_ALERT);
  assert.equal(badgeFor(state({ prs: { "o/r#1": { unread: unread({ comments: 120 }) } } }), settings()).text, "99+");
});

test("auth and setup errors show a red «!» with the message in the title", () => {
  const auth = badgeFor(state({ lastError: { kind: "auth", message: "Bad credentials" } }), settings());
  assert.deepEqual(auth, { text: "!", color: COLOR_ALERT, title: "GitHub PR Watcher — Bad credentials" });
  const setup = badgeFor(state({ lastError: { kind: "setup", message: SETUP_MINE } }), settings());
  assert.equal(setup.text, "!");
});

test("an empty «Мои PR» repo list is not flagged while review repos are set", () => {
  const badge = badgeFor(state({ lastError: { kind: "setup", message: SETUP_MINE } }), settings(["o/r"]));
  assert.deepEqual(badge, { text: "", color: COLOR_INFO, title: "GitHub PR Watcher" });
});

test("other errors keep the count and add the error to the title", () => {
  const prs = { "o/r#1": { unread: unread({ comments: 1 }) } };
  const badge = badgeFor(state({ prs, lastError: { kind: "api", message: "offline" } }), settings());
  assert.deepEqual(badge, { text: "1", color: COLOR_INFO, title: "GitHub PR Watcher (ошибка: offline)" });
});

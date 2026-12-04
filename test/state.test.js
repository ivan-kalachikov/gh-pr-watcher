import { test } from "vitest";
import assert from "node:assert/strict";
import { SETUP_MINE, SETUP_REVIEW, pollError, viewerErrors } from "../lib/state.js";

const settings = (repos, reviewRepos) => ({ repos, review: { repos: reviewRepos } });

test("pollError keeps the error kind and falls back to api", () => {
  assert.deepEqual(pollError(Object.assign(new Error("Bad credentials"), { kind: "auth" })), {
    kind: "auth",
    message: "Bad credentials",
  });
  assert.deepEqual(pollError(new Error("offline")), { kind: "api", message: "offline" });
});

test("viewerErrors puts the setup hint on a half without repos, except over an auth error in «Мои PR»", () => {
  const api = { kind: "api", message: "offline" };
  const auth = { kind: "auth", message: "Bad credentials" };
  assert.deepEqual(viewerErrors(api, settings(["o/r"], ["o/s"])), { mine: api, review: api });
  assert.deepEqual(viewerErrors(api, settings([], [])), {
    mine: { kind: "setup", message: SETUP_MINE },
    review: { kind: "setup", message: SETUP_REVIEW },
  });
  assert.deepEqual(viewerErrors(auth, settings([], [])), {
    mine: auth,
    review: { kind: "setup", message: SETUP_REVIEW },
  });
});

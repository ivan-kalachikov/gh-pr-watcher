import { beforeEach, expect, test } from "vitest";
import { createSettingsForm, isKeyringError } from "../gnome/src/prefs/form.js";
import { CHECKING, checkAccess, keyringNote, saveFailure, setupNotes, shellFailure } from "../gnome/src/prefs/messages.js";
import { createTexts } from "../gnome/src/prefs/texts.js";
import { requestedPage } from "../gnome/src/prefs/page-request.js";
import { readOptionsTab, saveOptionsTab } from "../lib/options-view.js";
import { withTokenStore } from "../gnome/src/token-settings.js";
import { setLanguage } from "../lib/i18n.js";
import { defaultPrompts, withDefaults } from "../lib/settings.js";

beforeEach(() => setLanguage("en"));

function fileStore(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    get: async (keys) => {
      const list = keys === null || keys === undefined ? Object.keys(data) : [].concat(keys);
      return structuredClone(Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    set: async (items) => Object.assign(data, structuredClone(items)),
    remove: async (keys) => [].concat(keys).forEach((k) => delete data[k]),
    onChanged: () => () => {},
  };
}

const keyringError = (message = "keyring locked") => Object.assign(new Error(message), { kind: "auth" });

function secrets(token = "", { failGet = false, failSet = false } = {}) {
  const s = {
    token,
    writes: 0,
    failGet,
    failSet,
    get: async () => {
      if (s.failGet) throw keyringError();
      return s.token;
    },
    set: async (v) => {
      s.writes++;
      if (s.failSet) throw keyringError("cannot save");
      s.token = v;
    },
    clear: async () => {
      s.writes++;
      if (s.failSet) throw keyringError("cannot remove");
      s.token = "";
    },
  };
  return s;
}

const stored = {
  ...withDefaults({ repos: ["o/r"], review: { repos: ["o/q"] }, language: "en" }),
  token: "",
  tokenRev: "rev1",
  gnome: { panel: { comments: true, approvals: true, reviews: true }, extra: 1 },
};

function setup({ token = "ghp_1", ...opts } = {}) {
  const files = fileStore({ settings: stored, reviewState: { queue: { a: { repo: "z/q" } } } });
  const keyring = secrets(token, opts);
  const local = withTokenStore(files, keyring);
  const model = createSettingsForm(local, { language: () => "en" });
  const events = [];
  model.onChange((e) => events.push(e));
  return { files, keyring, model, events };
}

test("loading reads the settings with the token; an edit makes it dirty, undoing it does not", async () => {
  const { model, events } = setup();
  expect(model.dirty()).toBe(false);
  await model.load();
  expect(events).toEqual(["load"]);
  expect(model.form.token).toBe("ghp_1");
  expect(model.appliedToken).toBe("ghp_1");
  expect(model.queueRepos).toEqual(["z/q"]);
  expect(model.dirty()).toBe(false);

  model.update((f) => (f.gnome.panel.approvals = false));
  expect(model.dirty()).toBe(true);
  model.update((f) => (f.gnome.panel.approvals = true));
  expect(model.dirty()).toBe(false);
  model.update((f) => (f.intervalMin = "2 "));
  expect(model.dirty()).toBe(false); // "2 " saves as 2, as stored
});

test("saving keeps the other gnome keys and the token's rev, and the token stays out of the file", async () => {
  const { files, keyring, model } = setup();
  await model.load();
  model.update((f) => (f.gnome.panel.reviews = false));
  await model.save();
  expect(model.dirty()).toBe(false);
  expect(files.data.settings.gnome).toEqual({ panel: { comments: true, approvals: true, reviews: false }, extra: 1 });
  expect(files.data.settings.tokenRev).toBe("rev1");
  expect(files.data.settings.token).toBe("");
  expect(keyring.writes).toBe(0);

  model.update((f) => (f.token = " ghp_2 "));
  await model.save();
  expect(keyring.token).toBe("ghp_2");
  expect(files.data.settings.tokenRev).not.toBe("rev1");
  expect(JSON.stringify(files.data)).not.toContain("ghp_2");
});

test("default prompts shown in another language are no change", async () => {
  let lang = "en";
  const files = fileStore({ settings: { ...stored, claude: { ...stored.claude, reviewPrompt: defaultPrompts("ru").review } } });
  const model = createSettingsForm(withTokenStore(files, secrets("t")), { language: () => lang });
  await model.load();
  expect(model.form.claude.reviewPrompt).toBe(defaultPrompts("en").review);
  lang = "de";
  model.followLanguage();
  expect(model.form.claude.reviewPrompt).toBe(defaultPrompts("de").review);
  expect(model.dirty()).toBe(false);
});

test("an unreadable keyring: the empty field never clears the token, and typing one tries to store it", async () => {
  const { files, keyring, model } = setup({ failGet: true });
  await model.load();
  expect(model.keyring?.kind).toBe("read");
  expect(model.tokenUnknown()).toBe(true);
  expect(model.form.token).toBe("");

  model.update((f) => (f.intervalMin = "5"));
  await model.save();
  expect(keyring.writes).toBe(0);
  expect(keyring.token).toBe("ghp_1");
  expect(files.data.settings).toMatchObject({ intervalMin: 5, tokenRev: "rev1", token: "" });
  expect(model.keyring?.kind).toBe("read"); // still unknown
  expect(model.dirty()).toBe(false);

  model.update((f) => (f.token = "ghp_new"));
  expect(model.tokenUnknown()).toBe(false);
  await model.save();
  expect(keyring.token).toBe("ghp_new");
  expect(model.keyring).toBeNull();
});

test("a keyring failing on Save stores the rest; the form stays dirty for the token alone", async () => {
  const { files, model, events } = setup({ failSet: true });
  await model.load();
  model.update((f) => {
    f.token = "ghp_2";
    f.intervalMin = "10";
  });
  const error = await model.save().catch((e) => e);
  expect(isKeyringError(error)).toBe(true);
  expect(files.data.settings.intervalMin).toBe(10);
  expect(model.keyring?.kind).toBe("save");
  expect(events.slice(-2)).toEqual(["save", "keyring"]);
  expect(model.dirty()).toBe(true);
  model.update((f) => (f.token = "ghp_1"));
  expect(model.dirty()).toBe(false); // only the token was unsaved
});

test("any other Save failure stores nothing new and keeps the form dirty", async () => {
  const model = createSettingsForm(
    {
      get: async () => ({ settings: stored }),
      set: async () => {
        throw new Error("disk full");
      },
    },
    { language: () => "en" },
  );
  await model.load();
  model.update((f) => (f.ignoreBots = !f.ignoreBots));
  await expect(model.save()).rejects.toThrow("disk full");
  expect(model.dirty()).toBe(true);
  expect(model.keyring).toBeNull();
});

test("trying the keyring again fills an empty token field and clears the problem", async () => {
  const { keyring, model, events } = setup({ failGet: true });
  await model.load();
  expect(await model.retryKeyring()).toBe(false);
  keyring.failGet = false;
  expect(await model.retryKeyring()).toBe(true);
  expect(model.form.token).toBe("ghp_1");
  expect(model.appliedToken).toBe("ghp_1");
  expect(model.keyring).toBeNull();
  expect(model.dirty()).toBe(false);
  expect(events).toContain("keyring");
});

test("the applied token follows the field only when committed", async () => {
  const { model, events } = setup();
  await model.load();
  model.update((f) => (f.token = "ghp_x "));
  expect(model.appliedToken).toBe("ghp_1");
  model.applyToken();
  model.applyToken();
  expect(model.appliedToken).toBe("ghp_x");
  expect(events.filter((e) => e === "token")).toHaveLength(1);
});

test("setup notes: General without a token (unless the keyring hides it), My PRs and Review without repos", () => {
  const notes = setupNotes({ token: " ", repos: [], review: { repos: ["o/r"] } });
  expect(notes.general?.()).toBe("Paste a GitHub token to start checking your pull requests.");
  expect(notes.mine?.()).toBe("Choose the repositories to watch your pull requests in.");
  expect(notes.review).toBeNull();
  expect(notes.claude).toBeNull();
  expect(setupNotes({ token: "", repos: ["o/r"], review: { repos: ["o/r"] } }, { tokenUnknown: true }).general).toBeNull();
  setLanguage("ru");
  expect(notes.general?.()).toBe("Вставьте токен GitHub, чтобы начать проверку ваших PR.");
});

test("keyring, save and shell failures read as the user's words", () => {
  expect(keyringNote(null)).toBeNull();
  const read = keyringNote({ kind: "read", error: new Error("Cannot read the GitHub token in the keyring: locked") });
  expect(read?.title()).toMatch(/^Cannot read the token from the GNOME keyring/);
  expect(read?.detail).toBe("Cannot read the GitHub token in the keyring: locked");
  expect(read?.canRetry).toBe(true);
  expect(keyringNote({ kind: "save", error: keyringError() })?.canRetry).toBe(false);

  expect(saveFailure(keyringError())()).toMatch(/^The token was not saved/);
  expect(saveFailure(new Error("disk full"))()).toBe("Could not save the settings: disk full");
  expect(shellFailure(Object.assign(new Error("x"), { kind: "offline" }))()).toMatch(/^GitHub PR Watcher is not running in GNOME Shell/);
  expect(shellFailure(new Error("unhandled"))()).toBe("unhandled");
});

test("check access: no token, an unreadable one, the result list, a failure", async () => {
  const base = { ...withDefaults({ repos: ["o/r", "o/*"], review: { repos: ["o/r", "x/y"] } }) };
  const notCalled = () => Promise.reject(new Error("not called"));
  const never = { fetchViewer: notCalled, checkRepos: notCalled };

  const empty = await checkAccess({ ...base, token: "" }, never);
  expect(empty.kind).toBe("error");
  expect(empty.note()).toBe("Paste a token first");
  expect((await checkAccess({ ...base, token: "" }, { ...never, tokenUnknown: true })).note()).toMatch(/keyring/);

  const asked = [];
  const ok = await checkAccess(
    { ...base, token: "t" },
    {
      fetchViewer: async (token) => (asked.push(token), "octo"),
      checkRepos: async (token, repos) => (asked.push(repos), { "o/r": true, "o/*": true, "x/y": false }),
    },
  );
  expect(asked).toEqual(["t", ["o/r", "o/*", "x/y"]]);
  expect(ok.kind).toBe("error");
  expect(ok.note()).toBe("Unavailable repositories: 1");
  expect(ok.rows()).toEqual([
    { ok: true, text: "token accepted, user octo" },
    { ok: true, text: "o/r" },
    { ok: true, text: "o/*" },
    { ok: false, text: "x/y — not found or no access" },
  ]);
  setLanguage("de");
  expect(ok.rows()[0].text).not.toBe("token accepted, user octo"); // follows the language
  setLanguage("en");

  const failed = await checkAccess({ ...base, token: "t" }, { fetchViewer: async () => Promise.reject(new Error("GitHub rejected the token (401)")), checkRepos: never.checkRepos });
  expect(failed).toMatchObject({ kind: "error" });
  expect(failed.note()).toBe("GitHub rejected the token (401)");
  expect(CHECKING.note()).toBe("Checking…");
});

test("texts run once when bound and again on refresh, until unbound", () => {
  const texts = createTexts();
  let runs = 0;
  const unbind = texts.bind(() => runs++);
  let broken = false;
  texts.bind(() => {
    if (broken) throw new Error("a broken widget does not stop the others");
  });
  broken = true;
  expect(runs).toBe(1);
  texts.refresh();
  expect(runs).toBe(2);
  unbind();
  texts.refresh();
  expect(runs).toBe(2);
});

test("an open preferences window switches to the page the shell asks for", () => {
  // The shell stores the page through lib/options-view.js; the window gets the changed ui keys.
  const written = {};
  saveOptionsTab("review", { setItem: (k, v) => (written[k] = v) });
  expect(readOptionsTab({ getItem: (k) => written[k] ?? null })).toBe("review");
  expect(requestedPage(written, "general")).toBe("review");
  expect(requestedPage(written, "review")).toBeNull(); // already there
  expect(requestedPage({ optionsTab: "nonsense" }, "general")).toBeNull();
  expect(requestedPage({ optionsTab: null }, "mine")).toBeNull(); // removed by an import: stay
  expect(requestedPage({ reviewSort: "oldest" }, "general")).toBeNull();
});

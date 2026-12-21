// The settings as the preferences edit them (composables/useSettingsForm.ts without Vue): read once
// when the window opens, written on Save, `dirty` while saving would change what is stored.
// Pure: no gi://, so Vitest covers it.
import { getLanguage } from "../../../lib/i18n.js";
import { withDefaults } from "../../../lib/settings.js";
import { formSettings, promptsIn, reviewStateRepos, settingsForm } from "../../../lib/options-view.js";

/** The settings as JSON with every default prompt in one language: a default in another is no change. */
const snapshot = (settings) => JSON.stringify({ ...settings, claude: promptsIn(settings.claude, "en") });

/**
 * @typedef {ReturnType<typeof settingsForm>} SettingsForm
 * @typedef {{ kind: "read" | "save", error: unknown }} KeyringProblem
 *   read: the token could not be read when the window opened (the empty field says nothing);
 *   save: the last Save stored everything but the token.
 * @typedef {"load" | "change" | "token" | "save" | "keyring"} FormEvent
 *   load: the whole form was replaced (widgets re-read it); change: an edit; token: the applied
 *   token changed (repo suggestions follow it); save: what is stored changed; keyring: the
 *   keyring problem changed.
 */

/**
 * @param {{
 *   get(keys: string[] | string): Promise<Record<string, any>>,
 *   set(items: Record<string, any>, options?: { keepToken?: boolean }): Promise<void>,
 *   lastSecretError?(): unknown,
 * }} store storage.local with the keyring layer (token-settings.js)
 * @param {{ language?: () => string }} [options] the language default prompts are shown in
 */
export function createSettingsForm(store, { language = getLanguage } = {}) {
  /** @type {SettingsForm} */
  let form = settingsForm(withDefaults(undefined), language());
  /** What is stored, as formSettings gives it; null until loaded. */
  let saved = null;
  /** @type {string[]} */
  let queueRepos = [];
  let appliedToken = "";
  /** @type {KeyringProblem | null} */
  let keyring = null;
  const listeners = new Set();

  /** @param {FormEvent} event */
  const emit = (event) => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error("gh-pr-watcher: preferences listener failed", error);
      }
    }
  };

  const secretError = () => store.lastSecretError?.() ?? null;
  const setKeyring = (next) => {
    if (keyring === next || (!keyring && !next)) return;
    keyring = next;
    emit("keyring");
  };
  /** The token could not be read and nothing was typed instead: saving leaves the keyring alone. */
  const tokenUnknown = () => keyring?.kind === "read" && !form.token.trim();

  return {
    /** The form object; edit it through update() so listeners hear about it. */
    get form() {
      return form;
    },
    get loaded() {
      return saved !== null;
    },
    /** Repos of the PRs in the review queue and «Ждут автора» when the window opened. */
    get queueRepos() {
      return queueRepos;
    },
    /** The token the repo suggestions use: the field's, once committed (Enter or leaving it). */
    get appliedToken() {
      return appliedToken;
    },
    /** @returns {KeyringProblem | null} */
    get keyring() {
      return keyring;
    },
    tokenUnknown,

    dirty: () => saved !== null && snapshot(formSettings(form, language())) !== snapshot(saved),

    /** The settings as saving would store them now. */
    settings: () => formSettings(form, language()),

    async load() {
      const { settings, reviewState } = await store.get(["settings", "reviewState"]);
      const error = secretError();
      form = settingsForm(withDefaults(settings), language());
      queueRepos = reviewStateRepos(reviewState);
      appliedToken = form.token.trim();
      saved = formSettings(form, language());
      keyring = error ? { kind: "read", error } : null;
      emit("load");
    },

    /** @param {(form: SettingsForm) => void} edit */
    update(edit) {
      edit(form);
      emit("change");
    },

    applyToken() {
      const next = form.token.trim();
      if (next === appliedToken) return;
      appliedToken = next;
      emit("token");
    },

    /** Default prompts follow the shown language without counting as a change. */
    followLanguage() {
      form.claude = promptsIn(form.claude, language());
      emit("change");
    },

    /**
     * Stores the form. On a keyring failure everything but the token is stored (the form stays
     * dirty for the token alone) and the error is rethrown; any other failure stores nothing new.
     * @returns {Promise<ReturnType<typeof formSettings>>}
     */
    async save() {
      const settings = formSettings(form, language());
      const keepToken = tokenUnknown();
      try {
        await store.set({ settings }, { keepToken });
      } catch (error) {
        if (!isKeyringError(error)) throw error;
        saved = { ...settings, token: saved?.token ?? "" };
        emit("save");
        setKeyring({ kind: "save", error });
        throw error;
      }
      saved = keepToken ? { ...settings, token: saved?.token ?? "" } : settings;
      emit("save");
      if (!keepToken) setKeyring(null);
      return settings;
    },

    /** Reads the token again after a keyring failure; true when it could be read. */
    async retryKeyring() {
      const { settings } = await store.get(["settings"]);
      const error = secretError();
      if (error) {
        setKeyring({ kind: keyring?.kind ?? "read", error });
        return false;
      }
      const token = typeof settings?.token === "string" ? settings.token : "";
      if (saved) saved = { ...saved, token };
      if (!form.token.trim()) {
        form.token = token;
        appliedToken = token.trim();
        emit("load");
      }
      setKeyring(null);
      return true;
    },

    /** @param {(event: FormEvent) => void} listener @returns {() => void} */
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** A failure of the keyring (secret-store.js marks them kind "auth"), not of the settings file. */
export const isKeyringError = (error) => /** @type {any} */ (error)?.kind === "auth";

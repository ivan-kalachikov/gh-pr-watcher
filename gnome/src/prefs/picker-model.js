// The repository picker without widgets (components/options/RepoPicker.vue's script): suggestions
// loaded with the committed token, GitHub search 350 ms after typing stops, the rows to offer and
// the status line. Pure: no gi://, so Vitest covers it; repo-picker.js draws it.
import { t } from "../../../lib/i18n.js";
import { alreadySelected, buildRepoSearch, buildSuggestions, pickerItems, pickerTags, repoItem } from "../../../lib/repos.js";

export const SEARCH_DEBOUNCE_MS = 350;

/**
 * @typedef {"busy" | "error" | "info"} StatusKind busy: a spinner; error: something failed; info: a hint
 * @typedef {{ kind: StatusKind, text: () => string }} PickerStatus a text function follows the language
 * @typedef {ReturnType<typeof pickerItems>[number] & { tags: ReturnType<typeof pickerTags> }} PickerRow
 * @typedef {{
 *   viewer: string | null,
 *   openRepos: any[],
 *   recentRepos: any[],
 * }} SuggestionData what lib/github.js fetchRepoSuggestions / fetchReviewRepoSuggestions resolve with
 */

const message = (error) => String(/** @type {any} */ (error)?.message ?? error);

/** @type {PickerStatus} */
const SEARCHING = { kind: "busy", text: () => t("picker.searching") };

/**
 * @param {{
 *   counts?: "mine" | "review",
 *   loadSuggestions: (token: string) => Promise<SuggestionData>,
 *   searchRepositories: (token: string, search: { scoped: string | null, global: string | null }) => Promise<any[]>,
 *   texts: { noToken: () => string, loading: () => string },
 *   setTimer?: (fn: () => void, ms: number) => unknown,
 *   clearTimer?: (id: unknown) => void,
 * }} options
 */
export function createPickerModel({
  counts = "mine",
  loadSuggestions,
  searchRepositories,
  texts,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(/** @type {any} */ (id)),
}) {
  /** @type {any[]} */
  let suggestions = [];
  /** @type {string[]} */
  let owners = [];
  /** @type {any[]} */
  let remote = [];
  let query = "";
  /** @type {PickerStatus | null} */
  let status = null;
  /** The token the suggestions are loaded (or loading) for. */
  let loadedFor = /** @type {string | null} */ (null);
  /** @type {unknown} */
  let timer = null;
  let searchSeq = 0;
  let disposed = false;
  /** Grows on every change: a view can tell whether it has to draw again. */
  let version = 0;
  const listeners = new Set();

  const emit = () => {
    if (disposed) return;
    version++;
    for (const listener of [...listeners]) listener();
  };
  const stopTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  return {
    get query() {
      return query;
    },
    get version() {
      return version;
    },

    /**
     * Loads the suggestions for a committed token (again only when the token changed).
     * @param {string} token
     * @param {{ tokenUnknown?: boolean }} [state] the keyring could not be read and nothing was typed
     */
    async reload(token, { tokenUnknown = false } = {}) {
      if (disposed) return;
      if (!token) {
        suggestions = [];
        owners = [];
        loadedFor = null;
        status = tokenUnknown ? { kind: "error", text: () => t("errors.keyring") } : { kind: "info", text: texts.noToken };
        emit();
        return;
      }
      if (loadedFor === token) return;
      loadedFor = token;
      status = { kind: "busy", text: texts.loading };
      emit();
      try {
        const result = buildSuggestions(await loadSuggestions(token));
        if (disposed || loadedFor !== token) return;
        suggestions = result.items;
        owners = result.owners;
        if (status?.text === texts.loading) status = null;
      } catch (error) {
        if (disposed || loadedFor !== token) return;
        loadedFor = null; // the next reload tries again
        const text = message(error);
        status = { kind: "error", text: () => t("picker.loadFailed", { error: text }) };
      }
      emit();
    },

    /**
     * What is typed in the search field; GitHub is searched once typing stops for 350 ms.
     * @param {string} text
     * @param {string} searchToken the token as typed right now (Chrome searches with the unsaved one)
     */
    setQuery(text, searchToken) {
      if (disposed) return;
      query = text;
      stopTimer();
      const seq = ++searchSeq;
      remote = [];
      const search = buildRepoSearch(query, owners);
      if (!searchToken || !search) {
        if (status === SEARCHING) status = null;
        emit();
        return;
      }
      emit();
      timer = setTimer(async () => {
        timer = null;
        if (disposed || seq !== searchSeq) return;
        status = SEARCHING;
        emit();
        try {
          const repos = await searchRepositories(searchToken, search);
          if (disposed || seq !== searchSeq) return;
          remote = repos.map((repo) => repoItem(repo));
          if (status === SEARCHING) status = null;
        } catch (error) {
          if (disposed || seq !== searchSeq) return;
          const text = message(error);
          status = { kind: "error", text: () => t("picker.searchFailed", { error: text }) };
        }
        emit();
      }, SEARCH_DEBOUNCE_MS);
    },

    /**
     * The rows to offer (with their tags) and the status line, for the repos selected now.
     * @param {string[]} selected
     * @returns {{ rows: PickerRow[], firstRemote: number, status: PickerStatus | null }}
     */
    view(selected) {
      const rows = pickerItems({ query, suggestions, remote, selected }).map((item) => ({ ...item, tags: pickerTags(item, counts) }));
      const firstRemote = rows.findIndex((row) => row.remote);
      if (status) return { rows, firstRemote, status };
      const taken = alreadySelected(query, selected);
      if (taken) {
        const { repo, by } = taken;
        const text = by ? () => t("picker.alreadyCovered", { repo, by }) : () => t("picker.alreadySelected", { repo });
        return { rows, firstRemote, status: { kind: "info", text } };
      }
      if (!rows.length && query) return { rows, firstRemote, status: { kind: "info", text: () => t("picker.notFound") } };
      return { rows, firstRemote, status: null };
    },

    /** @param {() => void} listener @returns {() => void} */
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Stops the pending search; results that arrive later are dropped. */
    dispose() {
      disposed = true;
      stopTimer();
      listeners.clear();
    },
  };
}

/** @typedef {ReturnType<typeof createPickerModel>} PickerModel */

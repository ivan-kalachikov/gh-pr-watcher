import { computed, reactive, ref, watch } from "vue";
import type { KeyValueStore } from "../platform";
import { getLanguage } from "../lib/i18n.js";
import { withDefaults } from "../lib/settings.js";
import { formSettings, promptsIn, reviewStateRepos, settingsForm } from "../lib/options-view.js";

type StoredSettings = ReturnType<typeof formSettings>;

/** The settings as JSON with every default prompt in one language: a default in another is no change. */
const snapshot = (settings: StoredSettings) => JSON.stringify({ ...settings, claude: promptsIn(settings.claude, "en") });

/**
 * The settings as the options page edits them: read once when the page opens, written on save.
 * `dirty` tells whether saving would change what is stored. `appliedToken` is the token the
 * repo suggestions use; it follows the token field when the field is committed. Default prompts
 * show in the page's language and switch with it without counting as a change.
 */
export function useSettingsForm(store: KeyValueStore) {
  const form = reactive(settingsForm(withDefaults(undefined)));
  /** Repos of the PRs in the review queue and «Ждут автора» when the page opened. */
  const queueRepos = ref<string[]>([]);
  const appliedToken = ref("");
  const loaded = ref(false);
  const savedJson = ref("");
  const json = computed(() => snapshot(formSettings(form)));
  const dirty = computed(() => loaded.value && json.value !== savedJson.value);

  const ready = store.get(["settings", "reviewState"]).then(({ settings, reviewState }) => {
    Object.assign(form, settingsForm(withDefaults(settings)));
    queueRepos.value = reviewStateRepos(reviewState);
    appliedToken.value = form.token.trim();
    savedJson.value = json.value;
    loaded.value = true;
  });

  watch(getLanguage, (lang) => Object.assign(form.claude, promptsIn(form.claude, lang)));

  async function save() {
    const settings = formSettings(form);
    await store.set({ settings });
    savedJson.value = snapshot(settings);
  }

  return {
    form,
    queueRepos,
    appliedToken,
    loaded,
    ready,
    dirty,
    save,
    /** The settings as saving would store them now. */
    settings: () => formSettings(form),
    applyToken() {
      appliedToken.value = form.token.trim();
    },
  };
}

import { computed, reactive, ref } from "vue";
import type { KeyValueStore } from "../platform";
import { withDefaults } from "../lib/settings.js";
import { formSettings, reviewStateRepos, settingsForm } from "../lib/options-view.js";

/**
 * The settings as the options page edits them: read once when the page opens, written on save.
 * `dirty` tells whether saving would change what is stored. `appliedToken` is the token the
 * repo suggestions use; it follows the token field when the field is committed.
 */
export function useSettingsForm(store: KeyValueStore) {
  const form = reactive(settingsForm(withDefaults(undefined)));
  /** Repos of the PRs in the review queue and «Ждут автора» when the page opened. */
  const queueRepos = ref<string[]>([]);
  const appliedToken = ref("");
  const loaded = ref(false);
  const savedJson = ref("");
  const json = computed(() => JSON.stringify(formSettings(form)));
  const dirty = computed(() => loaded.value && json.value !== savedJson.value);

  const ready = store.get(["settings", "reviewState"]).then(({ settings, reviewState }) => {
    Object.assign(form, settingsForm(withDefaults(settings)));
    queueRepos.value = reviewStateRepos(reviewState);
    appliedToken.value = form.token.trim();
    savedJson.value = json.value;
    loaded.value = true;
  });

  async function save() {
    const settings = formSettings(form);
    await store.set({ settings });
    savedJson.value = JSON.stringify(settings);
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

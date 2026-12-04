<script setup lang="ts">
import { ref } from "vue";
import { I18nT, useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import SettingsSection from "./SettingsSection.vue";
import { TOKEN_URL } from "../../lib/options-view.js";

defineProps<{
  checking: boolean;
  /** The lines of the last «Check access». */
  results: { ok: boolean; text: string }[];
  /** What «Check access» is doing or found. */
  note: { text: string; kind: string };
}>();
const token = defineModel<string>({ required: true });
const emit = defineEmits<{ commit: []; check: [] }>();
const shown = ref(false);
const { t } = useI18n();
</script>

<template>
  <SettingsSection :title="t('tokenCard.title')" for="token">
    <template #hint>
      <I18nT keypath="tokenCard.storage" tag="span">
        <template #storage><code>chrome.storage.local</code></template>
        <template #host><code>api.github.com</code></template>
      </I18nT>
    </template>
    <div class="token">
      <div class="token__field">
        <input
          id="token"
          v-model="token"
          :type="shown ? 'text' : 'password'"
          autocomplete="off"
          spellcheck="false"
          placeholder="github_pat_…"
          @change="emit('commit')"
        />
        <button
          type="button"
          class="icon-button"
          id="toggle-token"
          :title="t(shown ? 'tokenCard.hide' : 'tokenCard.show')"
          @click="shown = !shown"
        >
          <AppIcon name="eye" />
        </button>
      </div>
      <button type="button" class="button" id="check" :disabled="checking" @click="emit('check')">{{ t("optionsPage.check") }}</button>
    </div>
    <p class="hint" :class="note.kind && `msg--${note.kind}`" id="check-msg" role="status" :hidden="!note.text">{{ note.text }}</p>
    <ul class="results" id="results" :hidden="!results.length">
      <li v-for="(row, i) in results" :key="i" :class="row.ok ? 'ok' : 'bad'"><AppIcon :name="row.ok ? 'check' : 'x'" />{{ row.text }}</li>
    </ul>
    <details class="howto" id="token-howto">
      <summary>{{ t("tokenCard.howTo") }}</summary>
      <I18nT keypath="tokenCard.hint" tag="p" class="hint">
        <template #link><a id="create-token" :href="TOKEN_URL" target="_blank" rel="noopener">{{ t("tokenCard.create") }}</a></template>
        <template #public><strong>Public repositories</strong></template>
        <template #pullRequests><code>Pull requests</code></template>
        <template #commitStatuses><code>Commit statuses</code></template>
        <template #repo><code>repo</code></template>
      </I18nT>
    </details>
  </SettingsSection>
</template>

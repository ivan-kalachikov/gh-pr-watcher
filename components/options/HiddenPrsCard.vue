<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import SettingsSection from "./SettingsSection.vue";
import { usePlatform } from "../../composables/usePlatform";
import { useStoredValues } from "../../composables/useStoredValues";
import { hiddenPrRows } from "../../lib/options-view.js";

const { t } = useI18n();
const { storage, messaging } = usePlatform();
const { values } = useStoredValues(storage.local, ["reviewIgnored"]);
const rows = computed(() => hiddenPrRows(values.reviewIgnored));

const send = (message: Record<string, unknown>) => void messaging.send(message).catch(() => undefined);
</script>

<template>
  <SettingsSection id="hidden-card" :hidden="!rows.length" :title="t('hiddenPrs.title')" :hint="t('hiddenPrs.hint')">
    <template #actions>
      <button type="button" class="link-button" id="unignore-all" @click="send({ type: 'unignoreAll' })">{{ t("hiddenPrs.unhideAll") }}</button>
    </template>
    <ul class="hidden-list" id="hidden-list">
      <li v-for="pr in rows" :key="pr.key">
        <a v-if="pr.url" :href="pr.url" target="_blank" rel="noopener" :title="pr.title"><span class="repo-owner">{{ pr.repo }}#{{ pr.number }}</span> {{ pr.title }}</a>
        <span v-else><span class="repo-owner">{{ pr.repo }}#{{ pr.number }}</span> {{ pr.title }}</span>
        <button type="button" class="link-button" @click="send({ type: 'unignore', key: pr.key })">{{ t("hiddenPrs.unhide") }}</button>
      </li>
    </ul>
  </SettingsSection>
</template>

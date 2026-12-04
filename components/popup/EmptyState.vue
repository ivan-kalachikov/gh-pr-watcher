<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { usePopupLinks } from "../../composables/usePopupLinks";

defineProps<{ text: string; settingsButton?: boolean; settingsSection?: string }>();

const { t } = useI18n();
const links = usePopupLinks();
</script>

<template>
  <div class="empty">
    <p>{{ text }}</p>
    <button v-if="settingsButton" class="button button--primary" type="button" @click="links.openSettings(settingsSection)">{{ t("links.openSettings") }}</button>
    <slot />
  </div>
</template>

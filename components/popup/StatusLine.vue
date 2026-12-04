<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import { statusLine } from "../../lib/popup-ui.js";
import { usePopupLinks } from "../../composables/usePopupLinks";

const props = defineProps<{
  settings: { intervalMin: number };
  /** lastError, lastCheck, rateLimit and viewer of the open tab. */
  source: Record<string, any>;
}>();

const { t } = useI18n();
const links = usePopupLinks();
const line = computed(() => statusLine(props.settings, props.source));
</script>

<template>
  <div v-if="line.error" class="status status--error" id="status">
    <AppIcon name="warn" />
    <span>{{ line.error.message }}.<template v-if="line.error.settingsLink">{{ " " }}<a href="#" @click.prevent="links.openSettings(line.error.section)">{{ t("links.openSettings") }}</a></template></span>
  </div>
  <div v-else class="status" id="status" :title="line.title">
    <span class="status__text">{{ line.text }}</span>
    <slot />
  </div>
</template>

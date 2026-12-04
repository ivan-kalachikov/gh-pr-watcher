<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "../AppIcon.vue";
import { statusLine } from "../../lib/popup-ui.js";
import { usePopupLinks } from "../../composables/usePopupLinks";

const props = defineProps<{
  settings: { intervalMin: number };
  /** lastError, lastCheck, rateLimit and viewer of the open tab. */
  source: Record<string, any>;
}>();

const links = usePopupLinks();
const line = computed(() => statusLine(props.settings, props.source));
</script>

<template>
  <div v-if="line.error" class="status status--error" id="status">
    <AppIcon name="warn" />
    <span>{{ line.error.message }}.<template v-if="line.error.settingsLink">{{ " " }}<a href="#" @click.prevent="links.openSettings()">Открыть настройки</a></template></span>
  </div>
  <div v-else class="status" id="status" :title="line.title">
    <span class="status__text">{{ line.text }}</span>
    <slot />
  </div>
</template>

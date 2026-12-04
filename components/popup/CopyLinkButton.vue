<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import { usePlatform } from "../../composables/usePlatform";

const props = defineProps<{ url: string; number: number }>();

const { t } = useI18n();
const { clipboard } = usePlatform();
const result = ref<"copied" | "failed" | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

const note = computed(() => (result.value === "copied" ? t("links.linkCopied") : result.value === "failed" ? t("links.copyFailed") : ""));

async function copy() {
  clearTimeout(timer);
  try {
    await clipboard.writeText(props.url);
    result.value = "copied";
  } catch {
    result.value = "failed";
  }
  timer = setTimeout(() => (result.value = null), 1500);
}

onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <button
    class="act act--copy"
    :class="{ 'act--done': result === 'copied' }"
    type="button"
    :title="note || t('links.copyLink')"
    :aria-label="t('links.copyLinkNumber', { number })"
    @click="copy"
  >
    <AppIcon :name="result === 'copied' ? 'check' : 'link'" />
  </button>
  <span class="visually-hidden" aria-live="polite">{{ note }}</span>
</template>

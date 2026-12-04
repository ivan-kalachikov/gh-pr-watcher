<script setup lang="ts">
import { useI18n } from "vue-i18n";

defineProps<{
  /** The note next to «Save»: unsaved changes, or what saving did. */
  text: string;
  kind: string;
  dirty: boolean;
}>();

const { t } = useI18n();
</script>

<template>
  <div class="savebar" :class="{ 'savebar--dirty': dirty }">
    <div class="savebar__inner">
      <button type="submit" class="button button--primary" id="save">{{ t("optionsPage.save") }}</button>
      <span class="msg" :class="kind && `msg--${kind}`" id="msg" role="status">{{ text }}</span>
    </div>
  </div>
</template>

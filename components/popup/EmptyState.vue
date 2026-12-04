<script setup lang="ts">
import { usePopupLinks } from "../../composables/usePopupLinks";

defineProps<{ text: string; settingsButton?: boolean }>();

const links = usePopupLinks();
</script>

<template>
  <div class="empty">
    <p>{{ text }}</p>
    <button v-if="settingsButton" class="button button--primary" type="button" @click="links.openSettings()">Открыть настройки</button>
  </div>
</template>

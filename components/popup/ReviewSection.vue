<script setup lang="ts">
import AppIcon from "../AppIcon.vue";

defineProps<{ section: string; title: string; count: number; open: boolean }>();
const emit = defineEmits<{ toggle: [open: boolean] }>();
</script>

<template>
  <details class="repo section" :data-section="section" :open="open" @toggle="emit('toggle', ($event.target as HTMLDetailsElement).open)">
    <summary class="repo__head">
      <span class="repo__chevron"><AppIcon name="chevron" /></span>
      <span class="repo__name">{{ title }}</span>
      <span class="repo__summary"><span class="repo__n">{{ count }}</span></span>
    </summary>
    <div class="section__hint"><slot name="hint" /></div>
    <ul class="queue"><slot /></ul>
  </details>
</template>

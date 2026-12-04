<script setup lang="ts">
import AppIcon from "../AppIcon.vue";

const props = defineProps<{ section: string; title: string; count: number; open: boolean }>();
const emit = defineEmits<{ toggle: [open: boolean] }>();

// A section that mounts open fires a toggle too; only a change away from `open` is the user's.
function onToggle(e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (open !== props.open) emit("toggle", open);
}
</script>

<template>
  <details class="repo section" :data-section="section" :open="open" @toggle="onToggle">
    <summary class="repo__head">
      <span class="repo__chevron"><AppIcon name="chevron" /></span>
      <span class="repo__name">{{ title }}</span>
      <span class="repo__summary"><span class="repo__n">{{ count }}</span></span>
    </summary>
    <div class="section__hint"><slot name="hint" /></div>
    <ul class="queue"><slot /></ul>
  </details>
</template>

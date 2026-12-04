<script setup lang="ts">
import { ICON_SHAPES, iconPaint } from "../lib/icons.js";

defineProps<{ name: keyof typeof ICON_SHAPES }>();
</script>

<template>
  <svg
    class="icon"
    viewBox="0 0 16 16"
    width="16"
    height="16"
    aria-hidden="true"
    v-bind="iconPaint(name)"
    v-html="ICON_SHAPES[name]"
  />
</template>

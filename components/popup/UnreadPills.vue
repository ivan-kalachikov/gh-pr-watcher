<script setup lang="ts">
import AppIcon from "../AppIcon.vue";
import type { UnreadPill } from "../../lib/mine-view.js";

defineProps<{ pills: UnreadPill[] }>();
</script>

<template>
  <span v-for="pill in pills" :key="pill.kind" class="pill" :class="`pill--${pill.kind}`" :title="pill.title">
    <AppIcon :name="pill.icon" />{{ pill.count }}
  </span>
</template>

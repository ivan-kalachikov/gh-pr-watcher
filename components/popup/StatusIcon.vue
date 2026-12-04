<script setup lang="ts">
import AppIcon from "../AppIcon.vue";

defineProps<{ color: string; icon: "x" | "check" | "eye" | "dot"; title: string; fresh?: boolean }>();
</script>

<template>
  <span class="st" :class="[`st--${color}`, { 'st--fresh': fresh }]" :title="title"><AppIcon :name="icon" /></span>
</template>

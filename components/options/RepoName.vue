<script setup lang="ts">
defineProps<{ owner: string; name: string }>();
</script>

<template><span class="repo-owner">{{ owner }}/</span><span class="repo-name">{{ name }}</span></template>

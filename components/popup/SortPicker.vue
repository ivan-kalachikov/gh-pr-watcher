<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "../AppIcon.vue";

const props = defineProps<{ sorts: [string, string][] }>();
const sort = defineModel<string>({ required: true });

const label = computed(() => (props.sorts.find(([id]) => id === sort.value) ?? props.sorts[0])?.[1]);
</script>

<template>
  <label class="sort" title="Сортировка">
    <span class="sort__label">{{ label }}</span><AppIcon name="chevron" />
    <select v-model="sort" class="sort__select" aria-label="Сортировка">
      <option v-for="[id, text] in sorts" :key="id" :value="id">{{ text }}</option>
    </select>
  </label>
</template>

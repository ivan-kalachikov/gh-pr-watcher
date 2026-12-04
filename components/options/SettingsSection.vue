<script setup lang="ts">
defineProps<{
  title: string;
  /** One line under the title on what the section is for; the `hint` slot replaces it. */
  hint?: string;
  /** The field the title labels. */
  for?: string;
}>();
</script>

<template>
  <section class="section">
    <div class="section__head">
      <div class="section__titles">
        <h2 class="section__title">
          <label v-if="$props.for" :for="$props.for">{{ title }}</label>
          <template v-else>{{ title }}</template>
        </h2>
        <p v-if="hint || $slots.hint" class="section__hint"><slot name="hint">{{ hint }}</slot></p>
      </div>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>

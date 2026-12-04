<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from "vue";
import AppIcon from "../AppIcon.vue";
import type { UndoToastState } from "../../composables/useUndoToast";

const props = defineProps<{ toast: UndoToastState }>();

const el = useTemplateRef<HTMLElement>("el");

function resume() {
  if (!el.value?.matches(":hover, :focus-within")) props.toast.resume();
}

function onKeydown(e: KeyboardEvent) {
  if (props.toast.visible && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ") {
    e.preventDefault();
    props.toast.undo();
  }
}

onMounted(() => document.addEventListener("keydown", onKeydown));
onUnmounted(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div
    ref="el"
    class="toast"
    :class="{ 'is-visible': toast.visible }"
    id="toast"
    role="status"
    aria-live="polite"
    @mouseenter="toast.pause()"
    @focusin="toast.pause()"
    @mouseleave="resume"
    @focusout="resume"
  >
    <template v-if="toast.text">
      <span class="toast__text">{{ toast.text }}</span>
      <span class="toast__sep" aria-hidden="true">·</span>
      <!-- The faded-out «Отменить» must not stay a tab stop. -->
      <button
        class="toast__undo"
        type="button"
        title="Ctrl+Z"
        aria-keyshortcuts="Control+Z Meta+Z"
        :disabled="!toast.visible"
        @click="toast.undo()"
      >
        <AppIcon name="undo" />Отменить
      </button>
    </template>
  </div>
</template>

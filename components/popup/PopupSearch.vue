<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";

const query = defineModel<string>({ required: true });

const { t } = useI18n();
const input = useTemplateRef<HTMLInputElement>("input");

function focus() {
  const el = input.value;
  if (!el) return;
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
}

function clear() {
  query.value = "";
  focus();
}

defineExpose({ focus, clear });

const editable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches("input, textarea, select"));
const printable = (key: string) => /^\S$/u.test(key);

/**
 * `/` or a typed character anywhere in the popup goes to the field; the character itself lands there
 * by default. Other fields, shortcuts with a modifier and keys like arrows or Space keep their meaning.
 */
function onDocumentKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || editable(e.target)) return;
  if (e.key === "Escape") {
    if (!query.value) return;
    e.preventDefault();
    query.value = "";
  } else if (e.key === "/") {
    e.preventDefault();
    focus();
  } else if (printable(e.key)) {
    focus();
  }
}

/** Esc clears the field; on an empty one it leaves the field. Either way the popup stays open. */
function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  if (query.value) query.value = "";
  else input.value?.blur();
}

onMounted(() => document.addEventListener("keydown", onDocumentKeydown));
onUnmounted(() => document.removeEventListener("keydown", onDocumentKeydown));
</script>

<template>
  <div class="search" role="search">
    <span class="search__icon"><AppIcon name="search" /></span>
    <input
      ref="input"
      v-model="query"
      class="search__input"
      id="search"
      type="search"
      autocomplete="off"
      spellcheck="false"
      aria-keyshortcuts="/"
      aria-controls="list"
      :placeholder="t('search.placeholder')"
      :aria-label="t('search.label')"
      @keydown="onKeydown"
    />
    <button v-if="query" class="search__clear" type="button" :title="t('search.clear')" @click="clear">
      <AppIcon name="x" />
    </button>
    <kbd v-else class="search__key" aria-hidden="true">/</kbd>
  </div>
</template>

<script setup lang="ts">
import { nextTick, useTemplateRef } from "vue";
import { TABS } from "../../lib/popup-ui.js";

type Tab = "mine" | "review";

const props = defineProps<{ tab: Tab; unread: number; queued: number }>();
const emit = defineEmits<{ select: [tab: Tab] }>();

const tabs = { mine: useTemplateRef<HTMLButtonElement>("mine"), review: useTemplateRef<HTMLButtonElement>("review") };
const badge = (n: number) => (n > 99 ? "99+" : String(n));

const step = (tab: Tab, by: number) => TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length] ?? tab;
const KEYS: Record<string, (tab: Tab) => Tab> = {
  ArrowLeft: (tab) => step(tab, -1),
  ArrowRight: (tab) => step(tab, 1),
  Home: (tab) => TABS[0] ?? tab,
  End: (tab) => TABS[TABS.length - 1] ?? tab,
};

async function onKeydown(e: KeyboardEvent) {
  const move = KEYS[e.key];
  if (!move) return;
  e.preventDefault();
  const next = move(props.tab);
  emit("select", next);
  await nextTick();
  tabs[next].value?.focus();
}
</script>

<template>
  <div class="tabs" role="tablist" aria-label="Разделы" @keydown="onKeydown">
    <button
      ref="mine"
      class="tab"
      type="button"
      role="tab"
      id="tab-mine"
      aria-controls="list"
      :aria-selected="tab === 'mine'"
      :tabindex="tab === 'mine' ? 0 : -1"
      @click="emit('select', 'mine')"
    >
      <span class="tab__inner">Мои PR<span class="bar__count" id="count" title="Непрочитанное" :hidden="!unread">{{ badge(unread) }}</span></span>
    </button>
    <button
      ref="review"
      class="tab"
      type="button"
      role="tab"
      id="tab-review"
      aria-controls="list"
      :aria-selected="tab === 'review'"
      :tabindex="tab === 'review' ? 0 : -1"
      @click="emit('select', 'review')"
    >
      <span class="tab__inner">На ревью<span class="tab__n" id="review-count" title="Ждут вашего ревью" :hidden="!queued">{{ badge(queued) }}</span></span>
    </button>
  </div>
</template>

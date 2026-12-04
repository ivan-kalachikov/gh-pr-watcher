<script setup lang="ts">
import { nextTick, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import { TABS } from "../../lib/popup-ui.js";

type Tab = "mine" | "review";

/** matches: PRs each tab finds while a search is on; the counters show them instead. */
const props = defineProps<{ tab: Tab; unread: number; queued: number; matches: Record<Tab, number> | null }>();
const emit = defineEmits<{ select: [tab: Tab] }>();

const { t } = useI18n();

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
  <div class="tabs" role="tablist" :aria-label="t('tabs.label')" @keydown="onKeydown">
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
      <span class="tab__inner">{{ t("tabs.mine") }}<span v-if="matches" class="tab__n" id="count" :title="t('search.matches')">{{ badge(matches.mine) }}</span><span v-else class="bar__count" id="count" :title="t('tabs.unread')" :hidden="!unread">{{ badge(unread) }}</span></span>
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
      <span class="tab__inner">{{ t("tabs.review") }}<span v-if="matches" class="tab__n" id="review-count" :title="t('search.matches')">{{ badge(matches.review) }}</span><span v-else class="tab__n" id="review-count" :title="t('tabs.queued')" :hidden="!queued">{{ badge(queued) }}</span></span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { OPTIONS_TABS } from "../../lib/options-view.js";

type Tab = (typeof OPTIONS_TABS)[number];

const props = defineProps<{
  tab: Tab;
  /** Tabs that get the «!» mark: something in them is not set up. */
  toSetUp: Record<Tab, boolean>;
}>();
const emit = defineEmits<{ select: [tab: Tab] }>();

const { t } = useI18n();

const buttons = new Map<Tab, HTMLButtonElement>();
const keep = (tab: Tab, el: unknown) => {
  if (el instanceof HTMLButtonElement) buttons.set(tab, el);
  else buttons.delete(tab);
};

const step = (tab: Tab, by: number) => OPTIONS_TABS[(OPTIONS_TABS.indexOf(tab) + by + OPTIONS_TABS.length) % OPTIONS_TABS.length] ?? tab;
const KEYS: Record<string, (tab: Tab) => Tab> = {
  ArrowLeft: (tab) => step(tab, -1),
  ArrowRight: (tab) => step(tab, 1),
  Home: (tab) => OPTIONS_TABS[0] ?? tab,
  End: (tab) => OPTIONS_TABS[OPTIONS_TABS.length - 1] ?? tab,
};

async function onKeydown(e: KeyboardEvent) {
  const move = KEYS[e.key];
  if (!move) return;
  e.preventDefault();
  const next = move(props.tab);
  emit("select", next);
  await nextTick();
  buttons.get(next)?.focus();
}
</script>

<template>
  <div class="tabs" role="tablist" :aria-label="t('optionsTabs.label')" @keydown="onKeydown">
    <button
      v-for="name in OPTIONS_TABS"
      :key="name"
      :ref="(el) => keep(name, el)"
      class="tab"
      type="button"
      role="tab"
      :id="`tab-${name}`"
      :aria-controls="`panel-${name}`"
      :aria-selected="tab === name"
      :tabindex="tab === name ? 0 : -1"
      @click="emit('select', name)"
    >
      <span class="tab__inner">
        {{ t(`optionsTabs.${name}`) }}
        <span v-if="toSetUp[name]" class="tab__mark" :title="t('optionsTabs.needsSetup')">
          <span aria-hidden="true">!</span><span class="visually-hidden">{{ t("optionsTabs.needsSetup") }}</span>
        </span>
      </span>
    </button>
  </div>
</template>

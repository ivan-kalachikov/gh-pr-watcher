<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from "vue";
import AppIcon from "../../components/AppIcon.vue";
import PopupTabs from "../../components/popup/PopupTabs.vue";
import StatusLine from "../../components/popup/StatusLine.vue";
import SortPicker from "../../components/popup/SortPicker.vue";
import MineTab from "../../components/popup/MineTab.vue";
import ReviewTab from "../../components/popup/ReviewTab.vue";
import UndoToast from "../../components/popup/UndoToast.vue";
import { usePlatform } from "../../composables/usePlatform";
import { usePopupData } from "../../composables/usePopupData";
import { usePopupLinks } from "../../composables/usePopupLinks";
import { useReviewActions, useReviewUi } from "../../composables/useReviewActions";
import { useUndoToast } from "../../composables/useUndoToast";
import { totalUnread } from "../../lib/diff.js";
import { MINE_SORTS } from "../../lib/mine-sort.js";
import { mineView } from "../../lib/mine-view.js";
import { autoRefreshDue, readMineSort, readTab, saveMineSort, saveTab } from "../../lib/popup-ui.js";
import {
  SORTS,
  effectiveHiddenAuthors,
  effectiveIgnored,
  reviewStatusSource,
  reviewTabCount,
  reviewView,
  saveReviewUi,
} from "../../lib/review-view.js";

type Tab = "mine" | "review";

const platform = usePlatform();
const data = usePopupData(platform.storage.local);
const { settings, state, reviewState, ignored, hiddenAuthors, loaded } = data;
const links = usePopupLinks();
const ui = useReviewUi();
const actions = useReviewActions(platform.messaging, ui, data);
const toast = useUndoToast();

const tab = ref<Tab>(readTab());
const mineSort = ref(readMineSort());

const mine = computed(() => mineView({ settings: settings.value, state: state.value, sort: mineSort.value }));
const review = computed(() =>
  reviewView({
    settings: settings.value,
    reviewState: reviewState.value,
    ignored: ignored.value,
    hiddenAuthors: hiddenAuthors.value,
    ui,
  }),
);

const unread = computed(() => totalUnread(state.value.prs));
const queued = computed(() =>
  settings.value.review.repos.length
    ? reviewTabCount(
        reviewState.value,
        effectiveIgnored(ignored.value, ui.overrides, reviewState.value),
        settings.value,
        effectiveHiddenAuthors(hiddenAuthors.value, ui.authorOverrides),
      )
    : 0,
);

const statusSource = computed(() => (tab.value === "review" ? reviewStatusSource(settings.value, reviewState.value) : state.value));
const mineSortShown = computed(() => mine.value.status === "ready" && mine.value.active.length > 0);
const reviewSortShown = computed(() => review.value.status === "ready" && review.value.items.length > 0);

function setMineSort(sort: string) {
  mineSort.value = sort;
  saveMineSort(sort);
}

function setReviewSort(sort: string) {
  ui.sort = sort;
  saveReviewUi(ui);
}

function toggleSection(section: string, open: boolean) {
  if (open) ui.openSections.add(section);
  else ui.openSections.delete(section);
  saveReviewUi(ui);
}

// Each tab keeps its own scroll position.
const list = useTemplateRef<HTMLElement>("list");
const scrollByTab: Record<Tab, number> = { mine: 0, review: 0 };

async function selectTab(next: Tab) {
  if (next === tab.value) return;
  scrollByTab[tab.value] = list.value?.scrollTop ?? 0;
  tab.value = next;
  saveTab(next);
  await nextTick();
  if (list.value) list.value.scrollTop = scrollByTab[next];
}

const refreshing = ref(false);

async function refresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await platform.messaging.send({ type: "refresh" });
  } catch {
    // The status line shows what the check found; a missing background has nothing to report.
  } finally {
    refreshing.value = false;
  }
}

function markAllRead() {
  void platform.messaging.send({ type: "markAllRead" }).catch(() => undefined);
}

void data.ready.then(() => {
  if (autoRefreshDue(settings.value, state.value, reviewState.value)) void refresh();
});
</script>

<template>
  <header class="bar">
    <div class="bar__title">
      <span class="bar__logo"><AppIcon name="pr" /></span>
      <PopupTabs :tab="tab" :unread="unread" :queued="queued" @select="selectTab" />
    </div>
    <div class="bar__actions">
      <button
        class="icon-button"
        id="mark-all"
        type="button"
        title="Отметить всё прочитанным"
        :hidden="tab !== 'mine' || !unread"
        @click="markAllRead"
      >
        <AppIcon name="checkAll" />
      </button>
      <button
        class="icon-button"
        :class="{ 'is-spinning': refreshing }"
        id="refresh"
        type="button"
        title="Проверить сейчас"
        :disabled="refreshing"
        @click="refresh"
      >
        <AppIcon name="refresh" />
      </button>
      <button class="icon-button" id="settings" type="button" title="Настройки" @click="links.openSettings()">
        <AppIcon name="settings" />
      </button>
    </div>
  </header>
  <StatusLine v-if="loaded" :settings="settings" :source="statusSource">
    <SortPicker v-if="tab === 'mine' && mineSortShown" :model-value="mineSort" :sorts="MINE_SORTS" @update:model-value="setMineSort" />
    <SortPicker v-else-if="tab === 'review' && reviewSortShown" :model-value="ui.sort" :sorts="SORTS" @update:model-value="setReviewSort" />
  </StatusLine>
  <div v-else class="status" id="status"></div>
  <main ref="list" class="list" id="list" role="tabpanel" :aria-labelledby="`tab-${tab}`">
    <template v-if="loaded">
      <MineTab v-if="tab === 'mine'" :view="mine" :settings="settings" :viewer="state.viewer ?? null" />
      <ReviewTab v-else :view="review" :settings="settings" :actions="actions" :toast="toast" @toggle-section="toggleSection" />
    </template>
  </main>
  <UndoToast :toast="toast" />
</template>

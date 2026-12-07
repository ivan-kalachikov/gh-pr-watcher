<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../../components/AppIcon.vue";
import EmptyState from "../../components/popup/EmptyState.vue";
import PopupSearch from "../../components/popup/PopupSearch.vue";
import PopupTabs from "../../components/popup/PopupTabs.vue";
import StatusLine from "../../components/popup/StatusLine.vue";
import SortPicker from "../../components/popup/SortPicker.vue";
import MineTab from "../../components/popup/MineTab.vue";
import ReviewTab from "../../components/popup/ReviewTab.vue";
import UndoToast from "../../components/popup/UndoToast.vue";
import { usePlatform } from "../../composables/usePlatform";
import { usePopupData } from "../../composables/usePopupData";
import { useMineRead } from "../../composables/useMineRead";
import { usePopupLinks } from "../../composables/usePopupLinks";
import { useReviewActions, useReviewUi } from "../../composables/useReviewActions";
import { useUndoToast } from "../../composables/useUndoToast";
import { totalUnread } from "../../lib/diff.js";
import { mineSorts } from "../../lib/mine-sort.js";
import { mineView } from "../../lib/mine-view.js";
import { autoRefreshDue, readMineSort, readTab, saveMineSort, saveTab } from "../../lib/popup-ui.js";
import {
  effectiveHiddenAuthors,
  effectiveIgnored,
  reviewStatusSource,
  reviewTabCount,
  reviewSorts,
  reviewView,
  saveReviewUi,
} from "../../lib/review-view.js";
import { filterMineView, filterReviewView, mineMatches, parseQuery, reviewMatches } from "../../lib/search.js";

type Tab = "mine" | "review";

const { t } = useI18n();
const platform = usePlatform();
const data = usePopupData(platform.storage.local);
const { settings, reviewState, ignored, hiddenAuthors, loaded } = data;
const mineRead = useMineRead(platform.messaging, data);
const state = mineRead.state;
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

// One query for both tabs; it starts empty every time the popup opens.
const query = ref("");
const search = useTemplateRef<InstanceType<typeof PopupSearch>>("search");
const searchShown = computed(() => loaded.value && (mine.value.status === "ready" || review.value.status === "ready"));
const searchQuery = computed(() => (searchShown.value ? parseQuery(query.value) : null));
const searching = computed(() => searchQuery.value !== null);
const mineFound = computed(() => filterMineView(mine.value, searchQuery.value, state.value.viewer ?? null));
const reviewFound = computed(() => filterReviewView(review.value, searchQuery.value));
const matches = computed(() => (searching.value ? { mine: mineMatches(mineFound.value), review: reviewMatches(reviewFound.value) } : null));
const nothingFound = computed(() => {
  if (!searching.value) return false;
  if (tab.value === "mine") return mineFound.value.status === "ready" && !mineFound.value.active.length;
  const view = reviewFound.value;
  return view.status === "ready" && !view.items.length && !view.waiting.length && !view.hidden.length && !view.hiddenAuthors.length;
});

function clearSearch() {
  search.value?.clear();
}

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

// Each tab keeps its own scroll position; a new query starts both from the top.
const list = useTemplateRef<HTMLElement>("list");
const scrollByTab: Record<Tab, number> = { mine: 0, review: 0 };

watch(query, () => {
  scrollByTab.mine = scrollByTab.review = 0;
  if (list.value) list.value.scrollTop = 0;
});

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
  void mineRead.markAllRead();
}

void data.ready.then(() => {
  if (autoRefreshDue(settings.value, state.value, reviewState.value)) void refresh();
});
</script>

<template>
  <header class="bar">
    <div class="bar__title">
      <span class="bar__logo"><AppIcon name="pr" /></span>
      <PopupTabs :tab="tab" :unread="unread" :queued="queued" :matches="matches" @select="selectTab" />
    </div>
    <div class="bar__actions">
      <button
        class="icon-button"
        id="mark-all"
        type="button"
        :title="t('toolbar.markAllRead')"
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
        :title="t('toolbar.refresh')"
        :disabled="refreshing"
        @click="refresh"
      >
        <AppIcon name="refresh" />
      </button>
      <button class="icon-button" id="settings" type="button" :title="t('toolbar.settings')" @click="links.openSettings()">
        <AppIcon name="settings" />
      </button>
    </div>
  </header>
  <PopupSearch v-if="searchShown" ref="search" v-model="query" />
  <StatusLine v-if="loaded" :settings="settings" :source="statusSource">
    <SortPicker v-if="tab === 'mine' && mineSortShown" :model-value="mineSort" :sorts="mineSorts()" @update:model-value="setMineSort" />
    <SortPicker v-else-if="tab === 'review' && reviewSortShown" :model-value="ui.sort" :sorts="reviewSorts()" @update:model-value="setReviewSort" />
  </StatusLine>
  <div v-else class="status" id="status"></div>
  <main ref="list" class="list" id="list" role="tabpanel" :aria-labelledby="`tab-${tab}`">
    <template v-if="loaded">
      <EmptyState v-if="nothingFound" :text="t('search.nothingFound')">
        <button class="button" type="button" @click="clearSearch">{{ t("search.clear") }}</button>
      </EmptyState>
      <MineTab
        v-else-if="tab === 'mine'"
        :view="mineFound"
        :settings="settings"
        :viewer="state.viewer ?? null"
        :searching="searching"
        @read="mineRead.markRead($event.key)"
      />
      <ReviewTab
        v-else
        :view="reviewFound"
        :settings="settings"
        :actions="actions"
        :toast="toast"
        :searching="searching"
        @toggle-section="toggleSection"
      />
    </template>
  </main>
  <UndoToast :toast="toast" />
</template>

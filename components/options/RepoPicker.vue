<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import RepoName from "./RepoName.vue";
import { searchRepositories } from "../../lib/github.js";
import { alreadySelected, buildRepoSearch, buildSuggestions, pickerItems, pickerTags, repoItem, toggleRepo } from "../../lib/repos.js";

export interface PickerTexts {
  noToken: string;
  loading: string;
}

export interface PickerIds {
  chips: string;
  search: string;
  list: string;
  status: string;
}

const SEARCH_DEBOUNCE_MS = 350;

const props = defineProps<{
  /** The token suggestions are loaded with; a new one loads them again. */
  token: string;
  /** The token as typed right now, for GitHub search. */
  searchToken: string;
  loadSuggestions: (token: string) => Promise<{ viewer: string | null; openRepos: any[]; recentRepos: any[] }>;
  texts?: Partial<PickerTexts>;
  /** What the PR-count tag counts as yours: your PRs or PRs to review. */
  counts?: "mine" | "review";
  ids: PickerIds;
  listLabel: string;
}>();

const selected = defineModel<string[]>({ required: true });

const { t } = useI18n();
const texts = computed<PickerTexts>(() => ({ noToken: t("picker.noToken"), loading: t("picker.loading"), ...props.texts }));

const suggestions = shallowRef<any[]>([]);
const owners = shallowRef<string[]>([]);
const remote = shallowRef<any[]>([]);
const NO_STATUS = () => "";
const SEARCHING = () => t("picker.searching");
/** The status line as a function, so it follows a change of language. */
const status = shallowRef<() => string>(NO_STATUS);
const query = ref("");
let loadedFor: string | null = null;

const rows = computed<any[]>(() =>
  pickerItems({ query: query.value, suggestions: suggestions.value, remote: remote.value, selected: selected.value }),
);
const firstRemote = computed(() => rows.value.findIndex((r) => r.remote));
const taken = computed(() => alreadySelected(query.value, selected.value));
const takenText = computed(() => {
  const found = taken.value;
  if (!found) return "";
  return found.by ? t("picker.alreadyCovered", { repo: found.repo, by: found.by }) : t("picker.alreadySelected", { repo: found.repo });
});
const statusText = computed(
  () => status.value() || takenText.value || (!rows.value.length && query.value ? t("picker.notFound") : ""),
);

async function reload(token: string) {
  if (!token) {
    suggestions.value = [];
    owners.value = [];
    loadedFor = null;
    status.value = () => texts.value.noToken;
    return;
  }
  if (loadedFor === token) return;
  loadedFor = token;
  status.value = () => texts.value.loading;
  try {
    const result = buildSuggestions(await props.loadSuggestions(token));
    if (loadedFor !== token) return;
    suggestions.value = result.items;
    owners.value = result.owners;
    status.value = NO_STATUS;
  } catch (e) {
    loadedFor = null;
    const error = (e as Error).message;
    status.value = () => t("picker.loadFailed", { error });
  }
}

watch(() => props.token, reload, { immediate: true });

let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;

function scheduleSearch() {
  clearTimeout(searchTimer);
  const seq = ++searchSeq;
  remote.value = [];
  const token = props.searchToken;
  const search = buildRepoSearch(query.value, owners.value);
  if (!token || !search) {
    if (status.value === SEARCHING) status.value = NO_STATUS;
    return;
  }
  searchTimer = setTimeout(async () => {
    status.value = SEARCHING;
    try {
      const repos = await searchRepositories(token, search);
      if (seq !== searchSeq) return;
      remote.value = repos.map((r: any) => repoItem(r));
      status.value = NO_STATUS;
    } catch (e) {
      const error = (e as Error).message;
      if (seq === searchSeq) status.value = () => t("picker.searchFailed", { error });
    }
  }, SEARCH_DEBOUNCE_MS);
}

watch(query, scheduleSearch);
onScopeDispose(() => clearTimeout(searchTimer));

function remove(id: string) {
  selected.value = toggleRepo(selected.value, id);
}

const list = useTemplateRef<HTMLUListElement>("list");
const searchInput = useTemplateRef<HTMLInputElement>("searchInput");
const rowButtons = () => [...(list.value?.querySelectorAll<HTMLButtonElement>("button.picker__row") ?? [])];

/** Adds the row's repo; focus stays where the row was, or goes back to the search when the list runs out. */
async function add(id: string, focusNext = false) {
  const at = rowButtons().findIndex((b) => b.dataset.repo === id);
  selected.value = toggleRepo(selected.value, id);
  if (!focusNext) return;
  await nextTick();
  const buttons = rowButtons();
  (buttons[Math.min(at, buttons.length - 1)] ?? searchInput.value)?.focus();
}

function onSearchKeydown(e: KeyboardEvent) {
  if (e.key === "Enter") {
    e.preventDefault();
    const first = rows.value[0];
    if (first) void add(first.id);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    rowButtons()[0]?.focus();
  }
}

function onListKeydown(e: KeyboardEvent) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const buttons = rowButtons();
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = at + (e.key === "ArrowDown" ? 1 : -1);
  (next < 0 ? searchInput.value : buttons[Math.min(next, buttons.length - 1)])?.focus();
}

const ownerOf = (id: string) => id.split("/")[0] ?? "";
const nameOf = (id: string) => id.split("/")[1] ?? "";
</script>

<template>
  <div class="chips" :id="ids.chips" aria-live="polite">
    <template v-if="selected.length">
      <span v-for="id in selected" :key="id" class="chip">
        <template v-if="nameOf(id) === '*'"><RepoName :owner="ownerOf(id)" name="" /><span class="chip__all">{{ t("picker.allRepos") }}</span></template>
        <RepoName v-else :owner="ownerOf(id)" :name="nameOf(id)" />
        <button type="button" class="chip__remove" :aria-label="t('repoEdit.remove', { repo: id })" @click="remove(id)"><AppIcon name="x" /></button>
      </span>
    </template>
    <span v-else class="chips__empty">{{ t("picker.nothingSelected") }}</span>
  </div>
  <div class="search">
    <span class="search__icon"><AppIcon name="search" /></span>
    <input
      ref="searchInput"
      :id="ids.search"
      v-model="query"
      type="search"
      autocomplete="off"
      spellcheck="false"
      :placeholder="t('picker.searchPlaceholder')"
      :aria-controls="ids.list"
      @keydown="onSearchKeydown"
    />
  </div>
  <ul ref="list" class="picker" :id="ids.list" :aria-label="listLabel" @keydown="onListKeydown">
    <template v-for="(item, i) in rows" :key="item.id">
      <li v-if="i === firstRemote" class="picker__group">{{ t("picker.githubResults") }}</li>
      <li>
        <button type="button" class="picker__row" :data-repo="item.id" @click="add(item.id, true)">
          <span class="picker__main">
            <span class="picker__name"><RepoName :owner="item.owner" :name="item.name" /></span>
            <span v-if="item.description" class="picker__desc">{{ item.description }}</span>
          </span>
          <span class="picker__meta">
            <span v-for="(tag, j) in pickerTags(item, counts ?? 'mine')" :key="j" class="tag" :class="{ 'tag--accent': tag.accent }" :title="tag.title">
              <AppIcon v-if="tag.icon" :name="tag.icon" />{{ tag.text }}
            </span>
          </span>
          <span class="picker__add">{{ t("repoEdit.add") }}</span>
        </button>
      </li>
    </template>
  </ul>
  <p class="hint" :id="ids.status">{{ statusText }}</p>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from "vue";
import AppIcon from "../AppIcon.vue";
import RepoName from "./RepoName.vue";
import { searchRepositories } from "../../lib/github.js";
import { buildRepoSearch, buildSuggestions, pickerItems, pickerTags, repoItem, toggleRepo } from "../../lib/repos.js";

export interface PickerTexts {
  noToken: string;
  loading: string;
  /** Plural forms of "yours" for the PR-count tag. */
  mine: [string, string, string];
}

export interface PickerIds {
  chips: string;
  search: string;
  list: string;
  status: string;
}

const SEARCH_DEBOUNCE_MS = 350;

const DEFAULT_TEXTS: PickerTexts = {
  noToken: "Вставьте токен, чтобы увидеть репозитории, где у вас есть PR. Точное имя owner/name можно ввести и без него.",
  loading: "Загружаю репозитории, где у вас есть PR…",
  mine: ["мой", "моих", "моих"],
};

const props = defineProps<{
  /** The token suggestions are loaded with; a new one loads them again. */
  token: string;
  /** The token as typed right now, for GitHub search. */
  searchToken: string;
  loadSuggestions: (token: string) => Promise<{ viewer: string | null; openRepos: any[]; recentRepos: any[] }>;
  texts?: Partial<PickerTexts>;
  ids: PickerIds;
  listLabel: string;
}>();

const selected = defineModel<string[]>({ required: true });

const t = computed<PickerTexts>(() => ({ ...DEFAULT_TEXTS, ...props.texts }));

const suggestions = shallowRef<any[]>([]);
const owners = shallowRef<string[]>([]);
const remote = shallowRef<any[]>([]);
const status = ref("");
const query = ref("");
let loadedFor: string | null = null;

const rows = computed<any[]>(() =>
  pickerItems({ query: query.value, suggestions: suggestions.value, remote: remote.value, selected: selected.value }),
);
const firstRemote = computed(() => rows.value.findIndex((r) => r.remote));
const statusText = computed(() => status.value || (!rows.value.length && query.value ? "Ничего не найдено" : ""));

async function reload(token: string) {
  if (!token) {
    suggestions.value = [];
    owners.value = [];
    loadedFor = null;
    status.value = t.value.noToken;
    return;
  }
  if (loadedFor === token) return;
  loadedFor = token;
  status.value = t.value.loading;
  try {
    const result = buildSuggestions(await props.loadSuggestions(token));
    if (loadedFor !== token) return;
    suggestions.value = result.items;
    owners.value = result.owners;
    status.value = "";
  } catch (e) {
    loadedFor = null;
    status.value = `Не удалось загрузить список: ${(e as Error).message}`;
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
    if (status.value.startsWith("Ищу")) status.value = "";
    return;
  }
  searchTimer = setTimeout(async () => {
    status.value = "Ищу на GitHub…";
    try {
      const repos = await searchRepositories(token, search);
      if (seq !== searchSeq) return;
      remote.value = repos.map((r: any) => repoItem(r));
      status.value = "";
    } catch (e) {
      if (seq === searchSeq) status.value = `Поиск не удался: ${(e as Error).message}`;
    }
  }, SEARCH_DEBOUNCE_MS);
}

watch(query, scheduleSearch);
onScopeDispose(() => clearTimeout(searchTimer));

function toggle(id: string) {
  selected.value = toggleRepo(selected.value, id);
}

const list = useTemplateRef<HTMLUListElement>("list");

function onSearchKeydown(e: KeyboardEvent) {
  if (e.key === "Enter") {
    e.preventDefault();
    const first = rows.value.find((r) => !r.checked && !r.coveredBy);
    if (first) toggle(first.id);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    list.value?.querySelector<HTMLInputElement>('input[type="checkbox"]:not(:disabled)')?.focus();
  }
}

const ownerOf = (id: string) => id.split("/")[0] ?? "";
const nameOf = (id: string) => id.split("/")[1] ?? "";
</script>

<template>
  <div class="chips" :id="ids.chips" aria-live="polite">
    <template v-if="selected.length">
      <span v-for="id in selected" :key="id" class="chip">
        <template v-if="nameOf(id) === '*'"><RepoName :owner="ownerOf(id)" name="" /><span class="chip__all">все</span></template>
        <RepoName v-else :owner="ownerOf(id)" :name="nameOf(id)" />
        <button type="button" class="chip__remove" :aria-label="`Убрать ${id}`" @click="toggle(id)"><AppIcon name="x" /></button>
      </span>
    </template>
    <span v-else class="chips__empty">Ничего не выбрано — отметьте репозитории в списке ниже</span>
  </div>
  <div class="search">
    <span class="search__icon"><AppIcon name="search" /></span>
    <input
      :id="ids.search"
      v-model="query"
      type="search"
      autocomplete="off"
      spellcheck="false"
      placeholder="Найти репозиторий: vc-frontend, VirtoCommerce/…"
      :aria-controls="ids.list"
      @keydown="onSearchKeydown"
    />
  </div>
  <ul ref="list" class="picker" :id="ids.list" :aria-label="listLabel">
    <template v-for="(item, i) in rows" :key="item.id">
      <li v-if="i === firstRemote" class="picker__group">Поиск на GitHub</li>
      <li>
        <label class="picker__row" :class="{ 'picker__row--covered': item.coveredBy }">
          <input type="checkbox" :value="item.id" :checked="item.checked" :disabled="Boolean(item.coveredBy)" @change="toggle(item.id)" />
          <span class="picker__main">
            <span class="picker__name"><RepoName :owner="item.owner" :name="item.name" /></span>
            <span v-if="item.description" class="picker__desc">{{ item.description }}</span>
          </span>
          <span class="picker__meta">
            <span v-for="(tag, j) in pickerTags(item, t.mine)" :key="j" class="tag" :class="{ 'tag--accent': tag.accent }" :title="tag.title">
              <AppIcon v-if="tag.icon" :name="tag.icon" />{{ tag.text }}
            </span>
          </span>
        </label>
      </li>
    </template>
  </ul>
  <p class="hint" :id="ids.status">{{ statusText }}</p>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import RepoName from "./RepoName.vue";
import { addRepoRow, removeRepoValue, repoRows, setRepoValue } from "../../lib/options-view.js";

export interface RepoRowsIds {
  list: string;
  repo: string;
  add: string;
  error: string;
  empty?: string;
}

const props = defineProps<{
  /** Repos that always get a row and cannot be removed. */
  sources: string[];
  ids: RepoRowsIds;
  listClass: string;
  /** Attributes of each row's input: type, placeholder and the like. */
  inputAttrs: Record<string, string>;
  /** The start of each row input's label; the repo name follows. */
  inputLabel: string;
  /** Shown when there is no row at all. */
  emptyText?: string;
}>();

/** The value of each row by repo, as typed; an empty value means "not set". */
const values = defineModel<Record<string, string>>({ required: true });

const { t } = useI18n();
const rows = computed(() => repoRows(props.sources, values.value));
const typed = ref("");
const error = ref("");

const inputs = new Map<string, HTMLInputElement>();
const keepInput = (repo: string, el: unknown) => {
  if (el instanceof HTMLInputElement) inputs.set(repo.toLowerCase(), el);
  else inputs.delete(repo.toLowerCase());
};

function update(repo: string, e: Event) {
  values.value = setRepoValue(values.value, repo, (e.target as HTMLInputElement).value);
}

function remove(repo: string) {
  values.value = removeRepoValue(values.value, repo);
}

async function add() {
  const result = addRepoRow(values.value, props.sources, typed.value);
  if (!result) return;
  if ("error" in result) {
    error.value = result.error;
    return;
  }
  error.value = "";
  if (result.values !== values.value) values.value = result.values;
  typed.value = "";
  await nextTick();
  inputs.get(result.repo.toLowerCase())?.focus();
}
</script>

<template>
  <ul :class="listClass" :id="ids.list" :hidden="!rows.length">
    <li v-for="row in rows" :key="row.repo.toLowerCase()">
      <span class="folders__repo" :title="row.repo"><RepoName :owner="row.owner" :name="row.name" /></span>
      <input
        :ref="(el) => keepInput(row.repo, el)"
        v-bind="inputAttrs"
        :value="row.value"
        :aria-label="`${inputLabel} ${row.repo}`"
        @input="update(row.repo, $event)"
      />
      <button v-if="row.removable" type="button" class="chip__remove" :aria-label="t('repoEdit.remove', { repo: row.repo })" @click="remove(row.repo)">
        <AppIcon name="x" />
      </button>
    </li>
  </ul>
  <p v-if="emptyText" class="hint" :id="ids.empty" :hidden="rows.length > 0">{{ emptyText }}</p>
  <div class="folder-add">
    <input
      :id="ids.repo"
      v-model="typed"
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder="owner/name"
      :aria-label="t('repoEdit.addLabel')"
      @keydown.enter.prevent="add"
      @input="error = ''"
    />
    <button type="button" class="button" :id="ids.add" @click="add">{{ t("repoEdit.add") }}</button>
  </div>
  <p class="hint" :id="ids.error" role="alert" :hidden="!error">{{ error }}</p>
</template>

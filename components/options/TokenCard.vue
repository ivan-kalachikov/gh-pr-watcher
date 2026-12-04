<script setup lang="ts">
import { ref } from "vue";
import AppIcon from "../AppIcon.vue";
import { TOKEN_URL } from "../../lib/options-view.js";

const token = defineModel<string>({ required: true });
const emit = defineEmits<{ commit: [] }>();
const shown = ref(false);
</script>

<template>
  <section class="card">
    <h2><label for="token">Токен GitHub</label></h2>
    <div class="token">
      <input
        id="token"
        v-model="token"
        :type="shown ? 'text' : 'password'"
        autocomplete="off"
        spellcheck="false"
        placeholder="github_pat_…"
        @change="emit('commit')"
      />
      <button
        type="button"
        class="icon-button"
        id="toggle-token"
        :title="shown ? 'Скрыть токен' : 'Показать токен'"
        @click="shown = !shown"
      >
        <AppIcon name="eye" />
      </button>
    </div>
    <p class="hint">
      Нужен токен только на чтение.
      <a id="create-token" :href="TOKEN_URL" target="_blank" rel="noopener">Создать fine-grained токен</a>.
      Для публичных репозиториев в «Repository access» выберите <strong>Public repositories</strong>:
      права выбирать не нужно, такой токен и так читает все публичные репозитории.
      Для приватных выберите «Only select repositories» и дайте <code>Pull requests</code> и
      <code>Commit statuses</code> на Read-only; организация должна разрешать fine-grained токены.
      Подойдёт и classic-токен: без scope для публичных репозиториев, <code>repo</code> для приватных.
    </p>
    <p class="hint">Токен хранится только в этом профиле Chrome (<code>chrome.storage.local</code>) и уходит только на <code>api.github.com</code>.</p>
  </section>
</template>

<script setup lang="ts">
import { reactive, ref, useTemplateRef } from "vue";
import { usePlatform } from "../../composables/usePlatform";
import { backupFileName, buildBackup, importPlan, parseBackup, readLocalStorage, replaceLocalStorage } from "../../lib/backup.js";

const emit = defineEmits<{ imported: [] }>();

const { storage } = usePlatform();
const withToken = ref(false);
const note = reactive({ text: "", kind: "" });
const fileInput = useTemplateRef<HTMLInputElement>("file");

function show(text: string, kind = "") {
  note.text = text;
  note.kind = kind;
}

async function exportFile() {
  const backup = buildBackup(await storage.local.get(null), readLocalStorage(), { withToken: withToken.value });
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: backupFileName() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  show(backup.storage.settings?.token ? "Файл сохранён, в нём есть токен." : "Файл сохранён, без токена.");
}

async function importFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  let backup: ReturnType<typeof parseBackup>;
  try {
    backup = parseBackup(await file.text());
  } catch (err) {
    show((err as Error).message, "error");
    return;
  }
  if (!window.confirm("Импорт заменит все текущие настройки, скрытые PR и состояние попапа. Продолжить?")) return;
  const { set, remove } = importPlan(await storage.local.get(null), backup);
  if (remove.length) await storage.local.remove(remove);
  await storage.local.set(set);
  replaceLocalStorage(backup.localStorage);
  emit("imported");
}
</script>

<template>
  <section class="card">
    <h2>Перенос настроек</h2>
    <p class="hint">Файл со всеми настройками, скрытыми PR и состоянием попапа, чтобы перенести их в другую установку расширения.</p>
    <label class="single single--spaced"><input type="checkbox" id="backup-token" v-model="withToken" /> Включить токен</label>
    <p class="hint">Файл с токеном храните как пароль и удалите после импорта. Без токена импорт оставит тот, что уже введён.</p>
    <div class="backup">
      <button type="button" class="button" id="export" @click="exportFile">Экспорт…</button>
      <button type="button" class="button" id="import" @click="fileInput?.click()">Импорт…</button>
      <input ref="file" type="file" id="import-file" accept="application/json,.json" hidden @change="importFile" />
    </div>
    <p class="hint" :class="note.kind && `msg--${note.kind}`" id="backup-msg" role="status">{{ note.text }}</p>
  </section>
</template>

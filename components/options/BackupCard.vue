<script setup lang="ts">
import { reactive, ref, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import SettingsSection from "./SettingsSection.vue";
import { usePlatform } from "../../composables/usePlatform";
import { backupFileName, buildBackup, importPlan, parseBackup, readLocalStorage, replaceLocalStorage } from "../../lib/backup.js";

const emit = defineEmits<{ imported: [] }>();

const { t } = useI18n();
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
  show(t(backup.storage.settings?.token ? "backup.savedWithToken" : "backup.savedWithoutToken"));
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
  if (!window.confirm(t("backup.confirmImport"))) return;
  const { set, remove } = importPlan(await storage.local.get(null), backup);
  if (remove.length) await storage.local.remove(remove);
  await storage.local.set(set);
  replaceLocalStorage(backup.localStorage);
  emit("imported");
}
</script>

<template>
  <SettingsSection :title="t('backup.title')" :hint="t('backup.hint')">
    <label class="single"><input type="checkbox" id="backup-token" v-model="withToken" /> {{ t("backup.withToken") }}</label>
    <p class="hint">{{ t("backup.tokenHint") }}</p>
    <div class="backup">
      <button type="button" class="button" id="export" @click="exportFile">{{ t("backup.export") }}</button>
      <button type="button" class="button" id="import" @click="fileInput?.click()">{{ t("backup.import") }}</button>
      <input ref="file" type="file" id="import-file" accept="application/json,.json" hidden @change="importFile" />
    </div>
    <p class="hint" :class="note.kind && `msg--${note.kind}`" id="backup-msg" role="status">{{ note.text }}</p>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import MinePr from "./MinePr.vue";
import UnreadPills from "./UnreadPills.vue";
import { repoSummary, type MinePr as Pr, type RepoGroup } from "../../lib/mine-view.js";

const props = defineProps<{ group: RepoGroup; open: boolean }>();
const emit = defineEmits<{ toggle: [open: boolean]; claude: [pr: Pr]; read: [pr: Pr] }>();

const { t } = useI18n();
const owner = computed(() => props.group.repo.split("/")[0]);
const name = computed(() => props.group.repo.split("/")[1]);
const summary = computed(() => repoSummary(props.group.prs));
// A group that mounts open fires a toggle too; only a change away from `open` is the user's.
function onToggle(e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (open !== props.open) emit("toggle", open);
}
</script>

<template>
  <details class="repo" :open="open" @toggle="onToggle">
    <summary class="repo__head">
      <span class="repo__chevron"><AppIcon name="chevron" /></span>
      <span class="repo__name"><span class="repo__owner">{{ owner }} /</span> {{ name }}</span>
      <span class="repo__summary">
        <UnreadPills :pills="summary.pills" />
        <span v-if="summary.failing" class="pill pill--fail" :title="t('mineTab.ciFailed', summary.failing)">
          <AppIcon name="dot" />{{ summary.failing }}
        </span>
        <span class="repo__n" :title="t('mineTab.openPrs')">{{ group.prs.length }}</span>
      </span>
    </summary>
    <ul>
      <MinePr v-for="pr in group.prs" :key="pr.key" :pr="pr" @claude="emit('claude', $event)" @read="emit('read', $event)" />
    </ul>
  </details>
</template>

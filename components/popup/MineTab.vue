<script setup lang="ts">
import { reactive } from "vue";
import EmptyState from "./EmptyState.vue";
import RepoGroup from "./RepoGroup.vue";
import type { MinePr, MineView } from "../../lib/mine-view.js";
import { readCollapsed, saveCollapsed } from "../../lib/popup-ui.js";
import { ownClaudeLink } from "../../lib/review-view.js";
import type { Settings } from "../../lib/settings.js";
import { usePopupLinks } from "../../composables/usePopupLinks";

const props = defineProps<{ view: MineView; settings: Settings; viewer: string | null }>();

const links = usePopupLinks();
const collapsed = reactive(readCollapsed());

function toggle(repo: string, open: boolean) {
  if (open === !collapsed.has(repo)) return;
  if (open) collapsed.delete(repo);
  else collapsed.add(repo);
  saveCollapsed(repo, !open);
}

function openClaude(pr: MinePr) {
  links.openClaude(ownClaudeLink(props.settings, pr, props.viewer));
}
</script>

<template>
  <EmptyState v-if="view.status === 'setup'" text="Добавьте токен GitHub и репозитории, за которыми следить." settings-button />
  <EmptyState v-else-if="view.status === 'loading'" text="Загружаю…" />
  <template v-else-if="view.status === 'ready'">
    <RepoGroup
      v-for="group in view.active"
      :key="group.repo.toLowerCase()"
      :group="group"
      :open="!collapsed.has(group.repo)"
      @toggle="toggle(group.repo, $event)"
      @claude="openClaude"
    />
    <EmptyState v-if="!view.active.length" text="Нет ваших открытых PR в отслеживаемых репозиториях." />
    <div v-if="view.quiet.length" class="quiet">
      Нет открытых PR: <template v-for="(group, i) in view.quiet" :key="group.repo">{{ i ? ", " : "" }}<strong>{{ group.repo }}</strong></template>
    </div>
  </template>
</template>

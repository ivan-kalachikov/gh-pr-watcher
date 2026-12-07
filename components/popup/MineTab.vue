<script setup lang="ts">
import { reactive } from "vue";
import { useI18n } from "vue-i18n";
import EmptyState from "./EmptyState.vue";
import RepoGroup from "./RepoGroup.vue";
import type { MinePr, MineView } from "../../lib/mine-view.js";
import { readCollapsed, saveCollapsed } from "../../lib/popup-ui.js";
import { ownClaudeLink } from "../../lib/review-view.js";
import type { Settings } from "../../lib/settings.js";
import { usePopupLinks } from "../../composables/usePopupLinks";

/** While searching every group with a match shows open; the stored collapsed repos stay as they are. */
const props = defineProps<{ view: MineView; settings: Settings; viewer: string | null; searching?: boolean }>();
const emit = defineEmits<{ read: [pr: MinePr] }>();

const { t } = useI18n();
const links = usePopupLinks();
const collapsed = reactive(readCollapsed());

function toggle(repo: string, open: boolean) {
  if (props.searching || open === !collapsed.has(repo)) return;
  if (open) collapsed.delete(repo);
  else collapsed.add(repo);
  saveCollapsed(repo, !open);
}

function openClaude(pr: MinePr) {
  links.openClaude(ownClaudeLink(props.settings, pr, props.viewer));
}
</script>

<template>
  <EmptyState v-if="view.status === 'setup'" :text="t('emptyState.mineSetup')" settings-button :settings-section="settings.token ? 'mine' : 'general'" />
  <EmptyState v-else-if="view.status === 'loading'" :text="t('emptyState.loading')" />
  <template v-else-if="view.status === 'ready'">
    <RepoGroup
      v-for="group in view.active"
      :key="`${group.repo.toLowerCase()}${searching ? ':search' : ''}`"
      :group="group"
      :open="searching || !collapsed.has(group.repo)"
      @toggle="toggle(group.repo, $event)"
      @claude="openClaude"
      @read="emit('read', $event)"
    />
    <EmptyState v-if="!view.active.length" :text="t('emptyState.mineNone')" />
    <div v-if="view.quiet.length" class="quiet">
      {{ t("mineTab.quiet") }} <template v-for="(group, i) in view.quiet" :key="group.repo">{{ i ? ", " : "" }}<strong>{{ group.repo }}</strong></template>
    </div>
  </template>
</template>

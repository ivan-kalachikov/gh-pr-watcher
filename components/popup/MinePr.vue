<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import CopyLinkButton from "./CopyLinkButton.vue";
import StatusIcon from "./StatusIcon.vue";
import UnreadPills from "./UnreadPills.vue";
import { ciStatus, isUnread, prMeta, reviewStatus, unreadPills, type MinePr } from "../../lib/mine-view.js";
import { linkHandlers, usePopupLinks } from "../../composables/usePopupLinks";

const props = defineProps<{ pr: MinePr }>();
const emit = defineEmits<{ claude: [pr: MinePr]; read: [pr: MinePr] }>();

const { t } = useI18n();
const links = usePopupLinks();
const open = linkHandlers((active) => links.openPr(props.pr, active));
const review = computed(() => reviewStatus(props.pr));
const ci = computed(() => ciStatus(props.pr));
const pills = computed(() => unreadPills(props.pr.unread));
</script>

<template>
  <li class="pr" :class="{ 'pr--unread': isUnread(pr), 'pr--draft': pr.isDraft }">
    <a class="pr__link" :href="pr.url" :title="t('links.openOnGithub')" v-on="open">
      <span class="pr__state"><AppIcon name="pr" /></span>
      <span class="pr__main">
        <span class="pr__title">{{ pr.title }}</span>
        <span class="pr__foot">
          <span class="pr__meta">{{ prMeta(pr) }}</span>
          <span v-if="pills.length" class="pr__pills"><UnreadPills :pills="pills" /></span>
        </span>
      </span>
    </a>
    <span class="row-anchor">
      <span class="row-actions row-actions--mine">
        <button v-if="isUnread(pr)" class="act act--read" type="button" :title="t('links.markRead')" :aria-label="t('links.markReadNumber', { number: pr.number })" @click="emit('read', pr)">
          <AppIcon name="check" />
        </button>
        <CopyLinkButton :url="pr.url" :number="pr.number" />
        <button class="act act--claude" type="button" :title="t('links.openInClaude')" :aria-label="t('links.openNumberInClaude', { number: pr.number })" @click="emit('claude', pr)">
          <AppIcon name="claude" />
        </button>
      </span>
    </span>
    <a class="pr__status" :href="pr.url" tabindex="-1" aria-hidden="true" v-on="open"><StatusIcon v-if="review" v-bind="review" /><StatusIcon v-if="ci" v-bind="ci" /></a>
  </li>
</template>

<script setup lang="ts">
import { useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import CopyLinkButton from "./CopyLinkButton.vue";
import ReviewSide from "./ReviewSide.vue";
import { repoRef, type MetaPart, type ReviewPr } from "../../lib/review-view.js";
import { linkHandlers, usePopupLinks } from "../../composables/usePopupLinks";

const props = defineProps<{ pr: ReviewPr; meta: MetaPart[]; showOwner: boolean }>();
const emit = defineEmits<{ claude: [pr: ReviewPr]; hide: [pr: ReviewPr, e: MouseEvent]; hideAuthor: [pr: ReviewPr, e: MouseEvent] }>();

const { t } = useI18n();
const links = usePopupLinks();
// An empty link covers the whole row, so the author button and the buttons on the right sit above it,
// not inside a link. The right side and «ре-ревью» sit above it for their tooltips and open the PR too.
const open = linkHandlers((active) => links.openReview(props.pr.url, active));

const cover = useTemplateRef<HTMLAnchorElement>("cover");
const author = useTemplateRef<HTMLButtonElement>("author");
defineExpose({
  focusLink: () => cover.value?.focus(),
  focusAuthor: () => author.value?.focus(),
});
</script>

<template>
  <li class="rv" :data-key="pr.key">
    <a ref="cover" class="rv__cover" :href="pr.url" :title="t('links.openOnGithub')" :aria-label="pr.title" v-on="open"></a>
    <div class="rv__link">
      <span class="rv__head">
        <span class="rv__title">{{ pr.title }}</span>
        <span class="row-anchor">
          <span class="row-actions">
            <CopyLinkButton :url="pr.url" :number="pr.number" />
            <button class="act" type="button" :title="t('links.openInClaude')" :aria-label="t('links.openNumberInClaude', { number: pr.number })" @click="emit('claude', pr)">
              <AppIcon name="claude" />
            </button>
            <button class="act" type="button" :title="t('reviewTab.hide')" :aria-label="t('reviewTab.hideNumber', { number: pr.number })" @click="emit('hide', pr, $event)">
              <AppIcon name="eyeOff" />
            </button>
          </span>
        </span>
        <ReviewSide :pr="pr" v-on="open" />
      </span>
      <span class="rv__meta">
        <span class="rv__parts">
          <span class="trunc" :title="pr.repo">{{ repoRef(pr.repo, pr.number, showOwner) }}</span>
          <span v-if="pr.author" class="rv__author">
            <button
              ref="author"
              class="author"
              type="button"
              :title="t('reviewTab.hideAuthor', { author: pr.author })"
              :aria-label="t('reviewTab.hideAuthor', { author: pr.author })"
              @click="emit('hideAuthor', pr, $event)"
            >
              <span class="trunc">{{ pr.author }}</span>
              <AppIcon name="eyeOff" />
            </button>
          </span>
          <template v-for="part in meta" :key="part.kind">
            <span v-if="part.kind === 'rerequest'" class="rv__tip" :title="part.title" v-on="open">{{ part.text }}</span>
            <span v-else-if="part.kind === 'wait'" class="wait" :class="`wait--${part.age}`" :title="part.title">{{ part.text }}</span>
            <span v-else-if="part.kind === 'pushed'" class="rv__new">{{ part.text }}</span>
            <span v-else>{{ part.text }}</span>
          </template>
        </span>
      </span>
    </div>
  </li>
</template>

<script setup lang="ts">
import { computed, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../AppIcon.vue";
import EmptyState from "./EmptyState.vue";
import ReviewRow from "./ReviewRow.vue";
import ReviewSection from "./ReviewSection.vue";
import {
  authorPrCount,
  claudeLinkFor,
  hiddenHint,
  queueMeta,
  queueRows,
  repoRef,
  waitingMeta,
  type ReviewPr,
  type ReviewView,
} from "../../lib/review-view.js";
import type { Settings } from "../../lib/settings.js";
import type { ReviewActions } from "../../composables/useReviewActions";
import type { UndoToastState } from "../../composables/useUndoToast";
import { linkHandlers, usePopupLinks } from "../../composables/usePopupLinks";

/**
 * While searching «Ждут автора» and «Скрытые» show open without touching the stored sections, and
 * «Вернуть все» goes, since it would return the PRs the search left out too.
 */
const props = defineProps<{ view: ReviewView; settings: Settings; actions: ReviewActions; toast: UndoToastState; searching?: boolean }>();
const emit = defineEmits<{ toggleSection: [section: string, open: boolean] }>();

const { t } = useI18n();
const links = usePopupLinks();
const openLink = (url: string) => linkHandlers((active) => links.openReview(url, active));

const rows = computed(() => (props.view.status === "ready" ? queueRows(props.view.items, props.view.sort) : []));
const hiddenCount = computed(() => (props.view.status === "ready" ? props.view.hidden.length + props.view.hiddenAuthors.length : 0));
const authorByKey = computed(() => {
  const prs = props.view.status === "ready" ? [...props.view.items.map((i) => i.pr), ...props.view.waiting] : [];
  return new Map<string, string>(prs.map((pr) => [pr.key, String(pr.author ?? "").toLowerCase()]));
});

interface RowHandle {
  focusLink(): void;
  focusAuthor(): void;
}
const rowHandles = new Map<string, RowHandle>();
const trackRow = (key: string) => (row: unknown) => {
  if (row) rowHandles.set(key, row as RowHandle);
  else rowHandles.delete(key);
};

async function focusAfterUpdate(focus: () => void) {
  await nextTick();
  focus();
}

/**
 * Where focus goes when a keyboard action removes a row: the next row of the same list that
 * `accept` allows, else the previous one. A hidden author row has no link; its «Вернуть» takes the focus.
 */
function nextFocus(control: HTMLElement, accept: (row: Element) => boolean = () => true): HTMLElement | null {
  const row = control.closest(".rv, .hid");
  for (const dir of ["nextElementSibling", "previousElementSibling"] as const) {
    let el = row?.[dir] ?? null;
    while (el && !(el.matches(".rv, .hid") && accept(el))) el = el[dir];
    const target = el?.querySelector<HTMLElement>(".rv__cover, a.hid__link, .text-button");
    if (target) return target;
  }
  return null;
}

/** Enter and Space give clicks with detail 0; only then focus follows to the next row. */
const viaKeyboard = (e: MouseEvent) => e.detail === 0;

function hide(pr: ReviewPr, e: MouseEvent) {
  const next = viaKeyboard(e) ? nextFocus(e.currentTarget as HTMLElement) : null;
  void props.actions.setHidden(pr.key, true);
  if (next) void focusAfterUpdate(() => next.focus());
  props.toast.show(t("reviewTab.hidden"), () => {
    void props.actions.setHidden(pr.key, false);
    void focusAfterUpdate(() => rowHandles.get(pr.key)?.focusLink());
  });
}

function hideAuthor(pr: ReviewPr, e: MouseEvent) {
  const login: string = pr.author;
  // The author's other rows go away too, so focus moves to a row by someone else.
  const byOthers = (row: Element) => authorByKey.value.get((row as HTMLElement).dataset.key ?? "") !== login.toLowerCase();
  const next = viaKeyboard(e) ? nextFocus(e.currentTarget as HTMLElement, byOthers) : null;
  void props.actions.setAuthorHidden(login, true);
  if (next) void focusAfterUpdate(() => next.focus());
  props.toast.show(t("reviewTab.authorHidden", { login }), () => {
    void props.actions.setAuthorHidden(login, false);
    void focusAfterUpdate(() => rowHandles.get(pr.key)?.focusAuthor());
  });
}

function unhide(key: string, e: MouseEvent) {
  const next = viaKeyboard(e) ? nextFocus(e.currentTarget as HTMLElement) : null;
  void props.actions.setHidden(key, false);
  if (next) void focusAfterUpdate(() => next.focus());
}

function unhideAuthor(login: string, e: MouseEvent) {
  const next = viaKeyboard(e) ? nextFocus(e.currentTarget as HTMLElement) : null;
  void props.actions.setAuthorHidden(login, false);
  if (next) void focusAfterUpdate(() => next.focus());
}

function toggleSection(section: string, open: boolean) {
  if (!props.searching) emit("toggleSection", section, open);
}

function openClaude(pr: ReviewPr) {
  links.openClaude(claudeLinkFor(props.settings, pr, "review"));
}
</script>

<template>
  <EmptyState v-if="view.status === 'no-token'" :text="t('emptyState.reviewNoToken')" settings-button settings-section="general" />
  <EmptyState v-else-if="view.status === 'no-repos'" :text="t('setup.review')" settings-button settings-section="review" />
  <EmptyState v-else-if="view.status === 'loading'" :text="t('emptyState.loading')" />
  <template v-else-if="view.status === 'ready'">
    <template v-if="!view.items.length">
      <div v-if="!searching" class="empty empty--done">
        <AppIcon name="check" />
        <p>{{ t("emptyState.reviewDone") }}</p>
      </div>
    </template>
    <ul v-else class="queue">
      <template v-for="row in rows" :key="row.key">
        <li v-if="row.divider" class="divider" :title="row.title || undefined">
          {{ row.label }}<span class="divider__n">{{ row.count }}</span>
        </li>
        <ReviewRow
          v-else
          :ref="trackRow(row.key)"
          :pr="row.item.pr"
          :meta="queueMeta(row.item, view.now)"
          :show-owner="view.showOwner"
          @claude="openClaude"
          @hide="hide"
          @hide-author="hideAuthor"
        />
      </template>
    </ul>

    <ReviewSection
      v-if="view.waiting.length"
      :key="searching ? 'waiting:search' : 'waiting'"
      section="waiting"
      :title="t('reviewTab.waiting')"
      :count="view.waiting.length"
      :open="searching || view.openSections.has('waiting')"
      @toggle="toggleSection('waiting', $event)"
    >
      <template #hint>{{ t("reviewTab.waitingHint") }}</template>
      <ReviewRow
        v-for="pr in view.waiting"
        :key="pr.key"
        :ref="trackRow(pr.key)"
        :pr="pr"
        :meta="waitingMeta(pr, view.now)"
        :show-owner="view.showOwner"
        @claude="openClaude"
        @hide="hide"
        @hide-author="hideAuthor"
      />
    </ReviewSection>

    <ReviewSection
      v-if="hiddenCount"
      :key="searching ? 'hidden:search' : 'hidden'"
      section="hidden"
      :title="t('reviewTab.hiddenSection')"
      :count="hiddenCount"
      :open="searching || view.openSections.has('hidden')"
      @toggle="toggleSection('hidden', $event)"
    >
      <template #hint>
        <span>{{ hiddenHint(view) }}</span>
        <button v-if="hiddenCount > 1 && !searching" class="text-button" type="button" @click="actions.unhideAll()">{{ t("reviewTab.unhideAll") }}</button>
      </template>
      <li v-for="author in view.hiddenAuthors" :key="`author:${author.key}`" class="hid">
        <span class="hid__link">
          <span class="hid__ref">{{ t("reviewTab.allPrsBy") }}</span>
          <span class="hid__title">{{ author.login }}</span>
          <span class="hid__n">{{ authorPrCount(author.count) }}</span>
        </span>
        <button class="text-button" type="button" @click="unhideAuthor(author.login, $event)">{{ t("reviewTab.unhide") }}</button>
      </li>
      <li v-for="entry in view.hidden" :key="entry.key" class="hid">
        <a class="hid__link" :href="entry.url" :title="t('links.openOnGithub')" v-on="openLink(entry.url)">
          <span class="hid__ref"><span class="trunc" :title="entry.repo">{{ repoRef(entry.repo, entry.number, view.showOwner) }}</span></span>
          <span class="hid__title">{{ entry.title }}</span>
        </a>
        <button class="text-button" type="button" @click="unhide(entry.key, $event)">{{ t("reviewTab.unhide") }}</button>
      </li>
    </ReviewSection>
  </template>
</template>

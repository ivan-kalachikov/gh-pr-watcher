<script setup lang="ts">
import { computed, nextTick } from "vue";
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

const props = defineProps<{ view: ReviewView; settings: Settings; actions: ReviewActions; toast: UndoToastState }>();
const emit = defineEmits<{ toggleSection: [section: string, open: boolean] }>();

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
  props.toast.show("Скрыто", () => {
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
  props.toast.show(`Скрыты PR от ${login}`, () => {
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

function openClaude(pr: ReviewPr) {
  links.openClaude(claudeLinkFor(props.settings, pr, "review"));
}
</script>

<template>
  <EmptyState v-if="view.status === 'no-token'" text="Добавьте токен GitHub в настройках." settings-button />
  <EmptyState v-else-if="view.status === 'no-repos'" text="Выберите репозитории для ревью в настройках" settings-button />
  <EmptyState v-else-if="view.status === 'loading'" text="Загружаю…" />
  <template v-else-if="view.status === 'ready'">
    <div v-if="!view.items.length" class="empty empty--done">
      <AppIcon name="check" />
      <p>Нет PR, где ждут вашего ревью</p>
    </div>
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
      section="waiting"
      title="Ждут автора"
      :count="view.waiting.length"
      :open="view.openSections.has('waiting')"
      @toggle="emit('toggleSection', 'waiting', $event)"
    >
      <template #hint>Вы уже ревьюили, сейчас ход за автором.</template>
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
      section="hidden"
      title="Скрытые"
      :count="hiddenCount"
      :open="view.openSections.has('hidden')"
      @toggle="emit('toggleSection', 'hidden', $event)"
    >
      <template #hint>
        <span>{{ hiddenHint(view) }}</span>
        <button v-if="hiddenCount > 1" class="text-button" type="button" @click="actions.unhideAll()">Вернуть все</button>
      </template>
      <li v-for="author in view.hiddenAuthors" :key="`author:${author.key}`" class="hid">
        <span class="hid__link">
          <span class="hid__ref">все PR от</span>
          <span class="hid__title">{{ author.login }}</span>
          <span class="hid__n">{{ authorPrCount(author.count) }}</span>
        </span>
        <button class="text-button" type="button" @click="unhideAuthor(author.login, $event)">Вернуть</button>
      </li>
      <li v-for="entry in view.hidden" :key="entry.key" class="hid">
        <a class="hid__link" :href="entry.url" title="Открыть на GitHub" v-on="openLink(entry.url)">
          <span class="hid__ref"><span class="trunc" :title="entry.repo">{{ repoRef(entry.repo, entry.number, view.showOwner) }}</span></span>
          <span class="hid__title">{{ entry.title }}</span>
        </a>
        <button class="text-button" type="button" @click="unhide(entry.key, $event)">Вернуть</button>
      </li>
    </ReviewSection>
  </template>
</template>

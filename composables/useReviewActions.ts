import { reactive, toRaw } from "vue";
import type { Messaging } from "../platform";
import { effectiveIgnored, effectiveHiddenAuthors, readReviewUi } from "../lib/review-view.js";
import type { PopupData } from "./usePopupData";

export interface AuthorOverride {
  hidden: boolean;
  login: string;
}

/**
 * Sort, open sections and the hides the background has not confirmed yet:
 * overrides is PR key → hidden, authorOverrides is lower-case login → { hidden, login }.
 */
export function useReviewUi() {
  return reactive({
    ...readReviewUi(),
    overrides: new Map<string, boolean>(),
    authorOverrides: new Map<string, AuthorOverride>(),
  });
}

export type ReviewUi = ReturnType<typeof useReviewUi>;

/**
 * Hiding and returning review PRs and authors. Each change shows at once through the overrides,
 * then the background stores it and the override goes once the stored data has it.
 */
export function useReviewActions(messaging: Messaging, ui: ReviewUi, data: PopupData) {
  const send = (message: Record<string, unknown>) => messaging.send(message).catch(() => ({ ok: false }));

  async function setHidden(key: string, hidden: boolean) {
    ui.overrides.set(key, hidden);
    await send({ type: hidden ? "ignore" : "unignore", key });
    await data.reload();
    if (ui.overrides.get(key) === hidden) ui.overrides.delete(key);
  }

  async function setAuthorHidden(login: string, hidden: boolean) {
    const key = login.toLowerCase();
    const override = { hidden, login };
    ui.authorOverrides.set(key, override);
    await send({ type: hidden ? "hideAuthor" : "unhideAuthor", author: login });
    await data.reload();
    if (toRaw(ui.authorOverrides.get(key)) === override) ui.authorOverrides.delete(key);
  }

  async function unhideAll() {
    for (const key of Object.keys(effectiveIgnored(data.ignored.value, ui.overrides, data.reviewState.value))) {
      ui.overrides.set(key, false);
    }
    for (const [key, { login }] of Object.entries(effectiveHiddenAuthors(data.hiddenAuthors.value, ui.authorOverrides))) {
      ui.authorOverrides.set(key, { hidden: false, login });
    }
    await send({ type: "unignoreAll" });
    await data.reload();
    for (const [key, hidden] of ui.overrides) if (!hidden) ui.overrides.delete(key);
    for (const [key, { hidden }] of ui.authorOverrides) if (!hidden) ui.authorOverrides.delete(key);
  }

  return { setHidden, setAuthorHidden, unhideAll };
}

export type ReviewActions = ReturnType<typeof useReviewActions>;

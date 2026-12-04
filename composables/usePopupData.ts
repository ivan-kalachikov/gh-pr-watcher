import { computed } from "vue";
import type { KeyValueStore } from "../platform";
import { withDefaults } from "../lib/settings.js";
import { EMPTY_REVIEW_STATE } from "../lib/review-state.js";
import { useStoredValues } from "./useStoredValues";

const KEYS = ["settings", "state", "reviewState", "reviewIgnored", "reviewHiddenAuthors"] as const;

/** Everything the popup shows from the extension storage, with defaults filled in. */
export function usePopupData(store: KeyValueStore) {
  const { values, loaded, ready, reload } = useStoredValues(store, KEYS);
  return {
    loaded,
    ready,
    reload,
    settings: computed(() => withDefaults(values.settings)),
    state: computed<Record<string, any>>(() => ({ prs: {}, ...values.state })),
    reviewState: computed<Record<string, any>>(() => ({ ...EMPTY_REVIEW_STATE, ...values.reviewState })),
    ignored: computed<Record<string, any>>(() => values.reviewIgnored ?? {}),
    hiddenAuthors: computed<Record<string, any>>(() => values.reviewHiddenAuthors ?? {}),
  };
}

export type PopupData = ReturnType<typeof usePopupData>;

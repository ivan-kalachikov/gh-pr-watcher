import { computed, reactive, ref } from "vue";
import type { Messaging } from "../platform";
import { markAllRead, markRead } from "../lib/diff.js";
import type { PopupData } from "./usePopupData";

/**
 * Marking «Мои PR» read. The rows clear at once: the background may be in the middle of a check
 * and answer only when it ends. The stored state takes over once it has the change.
 */
export function useMineRead(messaging: Messaging, data: PopupData) {
  const send = (message: Record<string, unknown>) => messaging.send(message).catch(() => undefined);
  const pending = reactive(new Set<string>());
  const all = ref(false);

  const state = computed(() => {
    const stored = data.state.value;
    if (all.value) return { ...stored, prs: markAllRead(stored.prs) };
    if (!pending.size) return stored;
    return { ...stored, prs: [...pending].reduce(markRead, stored.prs) };
  });

  async function markOne(key: string) {
    pending.add(key);
    await send({ type: "markRead", key });
    await data.reload();
    pending.delete(key);
  }

  async function markEvery() {
    all.value = true;
    await send({ type: "markAllRead" });
    await data.reload();
    all.value = false;
  }

  return { state, markRead: markOne, markAllRead: markEvery };
}

import { onScopeDispose, ref, shallowReactive } from "vue";
import type { KeyValueStore } from "../platform";

/**
 * Reactive copies of some keys of a store, kept current by its change events.
 * `ready` settles after the first read; `reload` reads the keys again.
 */
export function useStoredValues<K extends string>(store: KeyValueStore, keys: readonly K[]) {
  const values = shallowReactive({} as Record<K, any>);
  const loaded = ref(false);

  async function reload() {
    const stored = await store.get([...keys]);
    for (const key of keys) values[key] = stored[key];
    loaded.value = true;
  }

  const stop = store.onChanged((changes) => {
    for (const key of keys) if (key in changes) values[key] = changes[key]?.newValue;
  });
  onScopeDispose(stop);

  return { values, loaded, ready: reload(), reload };
}

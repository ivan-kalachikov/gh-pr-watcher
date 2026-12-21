// Keeps the GitHub token out of the settings file: it lives in `secrets` (libsecret) and is spliced
// into / out of `settings` on the way through. Pure: no gi:// imports.
//
// secrets = { get(): Promise<string>, set(token): Promise<void>, clear(): Promise<void> }

const KEY = "settings";

const wantsSettings = (keys) => keys === null || keys === undefined || [].concat(keys).includes(KEY);
const isObject = (v) => v !== null && typeof v === "object";

export function withTokenStore(store, secrets) {
  let lastError = null;
  const listeners = new Set();

  const readToken = async () => {
    try {
      const token = (await secrets.get()) ?? "";
      lastError = null;
      return token;
    } catch (error) {
      lastError = error;
      return "";
    }
  };

  // Rebuilds a settings value with the keyring's token (falls back to a token still in the file).
  const restore = (settings, token) => (isObject(settings) ? { ...settings, token: token || settings.token || "" } : settings);

  return {
    lastSecretError: () => lastError,

    async get(keys) {
      const result = await store.get(keys);
      if (wantsSettings(keys) && isObject(result[KEY])) {
        result[KEY] = restore(result[KEY], await readToken());
      }
      return result;
    },

    async set(items) {
      const settings = items[KEY];
      if (!isObject(settings)) return store.set(items);

      const token = typeof settings.token === "string" ? settings.token : "";
      const before = (await store.get(KEY))[KEY];
      const previousToken = await readToken();

      // Keyring first: if it refuses, nothing is written and the caller sees the failure.
      if (token) await secrets.set(token);
      else await secrets.clear();

      await store.set({ ...items, [KEY]: { ...settings, token: "" } });

      // A token-only edit leaves the file text unchanged, so the store fires nothing; announce it here.
      const after = (await store.get(KEY))[KEY];
      if (token !== previousToken && JSON.stringify(before) === JSON.stringify(after)) {
        emit({
          [KEY]: {
            oldValue: restore(before, previousToken),
            newValue: restore(after, token),
          },
        });
      }
    },

    remove: (keys) => store.remove(keys),

    onChanged(listener) {
      const wrapped = (changes) => {
        if (!changes[KEY]) return listener(changes);
        readToken().then((token) => {
          const { oldValue, newValue } = changes[KEY];
          const entry = { ...changes[KEY] };
          if (newValue !== undefined) entry.newValue = restore(newValue, token);
          if (oldValue !== undefined) entry.oldValue = restore(oldValue, token);
          listener({ ...changes, [KEY]: entry });
        });
      };
      listeners.add(listener);
      const off = store.onChanged(wrapped);
      return () => {
        listeners.delete(listener);
        off();
      };
    },
  };

  function emit(changes) {
    for (const listener of [...listeners]) {
      try {
        listener(changes);
      } catch (error) {
        console.error("settings listener failed", error);
      }
    }
  }
}

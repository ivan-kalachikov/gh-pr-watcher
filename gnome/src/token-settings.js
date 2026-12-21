// Keeps the GitHub token out of the settings file: it lives in `secrets` (libsecret) and is spliced
// into / out of `settings` on the way through. Pure: no gi:// imports.
//
// secrets = { get(): Promise<string>, set(token): Promise<void>, clear(): Promise<void> }
//
// The file keeps `token: ""` plus `tokenRev`, a random nonce rewritten on every token change. A token
// change therefore always changes the file text, so every process's file monitor sees it.

const KEY = "settings";

const wantsSettings = (keys) => keys === null || keys === undefined || [].concat(keys).includes(KEY);
const isObject = (v) => v !== null && typeof v === "object";
const nonce = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function withTokenStore(store, secrets) {
  let lastError = null;
  let seenToken = null; // last token delivered to listeners; null = not known yet
  const listeners = new Set();
  let writeQueue = Promise.resolve();
  let eventQueue = Promise.resolve();
  let unsubscribeInner = null;

  const chain = (queue, task) => {
    const run = queue.then(task);
    return [run, run.catch(() => {})];
  };
  const serialWrite = (task) => {
    const [run, next] = chain(writeQueue, task);
    writeQueue = next;
    return run;
  };

  /** { token, ok }: a failing keyring reads as an empty token and is recorded. */
  const readToken = async () => {
    try {
      const token = (await secrets.get()) ?? "";
      lastError = null;
      return { token, ok: true };
    } catch (error) {
      lastError = error;
      return { token: "", ok: false };
    }
  };

  const withToken = (settings, token) => ({ ...settings, token });

  // A plaintext token found in the file moves to the keyring and the file is scrubbed.
  const migrate = (fileToken, keyringToken) =>
    serialWrite(async () => {
      if (!keyringToken) {
        try {
          await secrets.set(fileToken);
        } catch (error) {
          lastError = error;
          return false; // keep the file as it is; the token is still used for this read
        }
      }
      const current = (await store.get(KEY))[KEY];
      if (isObject(current) && current.token) await store.set({ [KEY]: { ...current, token: "" } });
      return true;
    });

  return {
    lastSecretError: () => lastError,

    async get(keys) {
      const result = await store.get(keys);
      if (!wantsSettings(keys) || !isObject(result[KEY])) return result;

      const stored = result[KEY];
      const fileToken = typeof stored.token === "string" ? stored.token : "";
      const { token, ok } = await readToken();
      let effective = token;
      if (fileToken) {
        if (ok) {
          await migrate(fileToken, token);
          effective = token || fileToken;
        } else effective = fileToken;
      }
      result[KEY] = withToken(stored, effective);
      return result;
    },

    /**
     * `keepToken`: leave the keyring and the token's rev as they are, whatever `settings.token`
     * holds (the preferences use it when the token could not be read, so their empty field is not
     * a request to remove it).
     */
    set(items, { keepToken = false } = {}) {
      const settings = items[KEY];
      if (!isObject(settings)) return serialWrite(() => store.set(items));

      return serialWrite(async () => {
        const token = typeof settings.token === "string" ? settings.token : "";
        const before = (await store.get(KEY))[KEY];
        if (keepToken) {
          const next = { ...settings, token: "" };
          if (isObject(before) && before.tokenRev !== undefined) next.tokenRev = before.tokenRev;
          else delete next.tokenRev;
          await store.set({ ...items, [KEY]: next });
          return;
        }
        const previous = await readToken();
        const changed = !(previous.ok && previous.token === token);

        let failure = null;
        if (changed) {
          try {
            if (token) await secrets.set(token);
            else await secrets.clear();
          } catch (error) {
            failure = error;
            lastError = error;
          }
        }

        const next = { ...settings, token: "" };
        const rev = changed && !failure ? nonce() : isObject(before) ? before.tokenRev : undefined;
        if (rev === undefined) delete next.tokenRev;
        else next.tokenRev = rev;
        await store.set({ ...items, [KEY]: next });

        if (failure) throw failure; // the other settings are saved; the token was not
      });
    },

    remove: (keys) => serialWrite(() => store.remove(keys)),

    onChanged(listener) {
      listeners.add(listener);
      if (!unsubscribeInner) {
        // Seed the "previous token" so the first settings event has a correct old value.
        eventQueue = eventQueue.then(async () => {
          if (seenToken === null) {
            const { token, ok } = await readToken();
            if (ok) seenToken = token;
          }
        });
        unsubscribeInner = store.onChanged((changes) => {
          const [, next] = chain(eventQueue, async () => {
            let out = changes;
            if (changes[KEY]) {
              const { token: read, ok } = await readToken();
              const entry = { ...changes[KEY] };
              // tokenRev says whether the token changed: every token change rewrites it. Same rev
              // (and the same legacy file token, or the scrub of one that moved to the keyring) =
              // same token, whatever was seen before: seenToken is null when the keyring was locked
              // at subscribe, and "" would read as a new account to the core, which then wipes the state.
              const fileToken = (value) => (typeof value.token === "string" ? value.token : "");
              const unchanged =
                isObject(entry.oldValue) &&
                isObject(entry.newValue) &&
                entry.oldValue.tokenRev === entry.newValue.tokenRev &&
                (fileToken(entry.oldValue) === fileToken(entry.newValue) ||
                  (ok && fileToken(entry.newValue) === "" && fileToken(entry.oldValue) === read));
              // A new rev: the previous token is the last one delivered ("" when never known).
              // An unreadable keyring says nothing about the token: report it unchanged.
              const oldToken = unchanged && ok ? read : (seenToken ?? "");
              const token = ok ? read : oldToken;
              if (entry.newValue !== undefined) entry.newValue = isObject(entry.newValue) ? withToken(entry.newValue, token) : entry.newValue;
              if (entry.oldValue !== undefined) entry.oldValue = isObject(entry.oldValue) ? withToken(entry.oldValue, oldToken) : entry.oldValue;
              out = { ...changes, [KEY]: entry };
              if (ok) seenToken = token;
            }
            for (const l of [...listeners]) {
              try {
                l(out);
              } catch (error) {
                console.error("settings listener failed", error);
              }
            }
          });
          eventQueue = next;
        });
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size && unsubscribeInner) {
          unsubscribeInner();
          unsubscribeInner = null;
          seenToken = null;
        }
      };
    },
  };
}

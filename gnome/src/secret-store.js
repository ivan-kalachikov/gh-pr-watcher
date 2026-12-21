// GitHub token in the user's keyring (libsecret). Async only; never blocks the shell.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Secret from "gi://Secret";

Gio._promisify(Secret.Service, "get", "get_finish");
Gio._promisify(Secret.Service.prototype, "search", "search_finish");
Gio._promisify(Secret, "password_store", "password_store_finish");
Gio._promisify(Secret, "password_clear", "password_clear_finish");

const LABEL = "GitHub PR Watcher token";
const ATTRIBUTES = { account: "github" };

const SCHEMA = Secret.Schema.new("org.gnome.shell.extensions.gh-pr-watcher", Secret.SchemaFlags.NONE, {
  account: Secret.SchemaAttributeType.STRING,
});

function authError(action, cause) {
  const error = new Error(`Cannot ${action} the GitHub token in the keyring: ${cause?.message ?? cause}`);
  error.kind = "auth";
  return error;
}

// Devkit builds only (__GH_PR_WATCHER_DEV__, see gnome/vite.config.ts; release builds drop this
// code): when GH_PR_WATCHER_DEV_TOKEN is set it is the token; nothing is stored or cleared.
const devToken = () => (__GH_PR_WATCHER_DEV__ ? GLib.getenv("GH_PR_WATCHER_DEV_TOKEN") || null : null);

/**
 * `unlock`: a read may ask the user to unlock a locked keyring (the keyring's own prompt). The
 * preferences allow it: the user opened them. The shell does not: a poll every few minutes must
 * not raise a system prompt, so a locked keyring reads as an auth error ("unlock it…") there.
 *
 * Reads share one keyring request: with a locked keyring, concurrent lookups that each wait for
 * an unlock prompt never finish once the first prompt is dismissed (seen with gnome-keyring 50).
 * A dismissed prompt also returns the item still locked, which is an error too, not "no token".
 * @param {{ unlock?: boolean }} [options]
 */
export function createSecretStore({ unlock = false } = {}) {
  let reading = null;

  async function lookup() {
    const service = await Secret.Service.get(Secret.ServiceFlags.NONE, null);
    const flags = Secret.SearchFlags.LOAD_SECRETS | (unlock ? Secret.SearchFlags.UNLOCK : 0);
    const items = await service.search(SCHEMA, ATTRIBUTES, flags, null);
    if (items.length === 0) return "";
    const item = items.find((candidate) => !candidate.locked) ?? items[0];
    if (item.locked) throw new Error("the keyring is locked");
    return item.get_secret()?.get_text() ?? "";
  }

  return {
    get() {
      const dev = devToken();
      if (dev) return Promise.resolve(dev);
      reading ??= lookup()
        .catch((error) => {
          throw authError("read", error);
        })
        .finally(() => {
          reading = null;
        });
      return reading;
    },

    async set(token) {
      if (devToken()) return;
      reading = null; // a read that starts after this must not join one from before
      try {
        await Secret.password_store(SCHEMA, ATTRIBUTES, Secret.COLLECTION_DEFAULT, LABEL, token, null);
      } catch (error) {
        throw authError("save", error);
      }
    },

    async clear() {
      if (devToken()) return;
      reading = null;
      try {
        await Secret.password_clear(SCHEMA, ATTRIBUTES, null);
      } catch (error) {
        throw authError("remove", error);
      }
    },
  };
}

// GitHub token in the user's keyring (libsecret). Async only; never blocks the shell.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Secret from "gi://Secret";

Gio._promisify(Secret, "password_lookup", "password_lookup_finish");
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

export function createSecretStore() {
  return {
    async get() {
      const dev = devToken();
      if (dev) return dev;
      try {
        return (await Secret.password_lookup(SCHEMA, ATTRIBUTES, null)) ?? "";
      } catch (error) {
        throw authError("read", error);
      }
    },

    async set(token) {
      if (devToken()) return;
      try {
        await Secret.password_store(SCHEMA, ATTRIBUTES, Secret.COLLECTION_DEFAULT, LABEL, token, null);
      } catch (error) {
        throw authError("save", error);
      }
    },

    async clear() {
      if (devToken()) return;
      try {
        await Secret.password_clear(SCHEMA, ATTRIBUTES, null);
      } catch (error) {
        throw authError("remove", error);
      }
    },
  };
}

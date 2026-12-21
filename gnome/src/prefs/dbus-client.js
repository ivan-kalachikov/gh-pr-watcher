// The preferences process's side of the extension's D-Bus service (dbus.js): core messages such
// as unignore or refresh go to the shell, so every state write stays in the core's serialization.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { BUS_NAME, INTERFACE, OBJECT_PATH } from "../dbus.js";
import { parseRemoteReply } from "../remote.js";

Gio._promisify(Gio.DBusConnection.prototype, "call", "call_finish");

const TIMEOUT_MS = 30_000;

/** D-Bus errors that mean nobody serves the name: the extension is off or GNOME Shell is not running. */
const OFFLINE = ["SERVICE_UNKNOWN", "NAME_HAS_NO_OWNER", "UNKNOWN_OBJECT", "UNKNOWN_INTERFACE", "UNKNOWN_METHOD"];

const isOffline = (error) => OFFLINE.some((code) => error?.matches?.(Gio.DBusError, Gio.DBusError[code]));

/**
 * Sends one core message to the shell and resolves with its reply ({ ok: true, ... }).
 * Rejects with the handler's error for `{ ok: false, error }`, and with an error of kind
 * "offline" when the extension is not running (messages.js turns that into a localized text).
 * The preferences work without it: settings are written straight into storage.
 * @param {{ type: string, [key: string]: unknown }} msg
 * @param {{ connection?: Gio.DBusConnection, timeoutMs?: number }} [options]
 * @returns {Promise<unknown>}
 */
export async function sendToShell(msg, { connection = Gio.DBus.session, timeoutMs = TIMEOUT_MS } = {}) {
  let result;
  try {
    result = await connection.call(
      BUS_NAME,
      OBJECT_PATH,
      INTERFACE,
      "Send",
      new GLib.Variant("(s)", [JSON.stringify(msg)]),
      new GLib.VariantType("(s)"),
      Gio.DBusCallFlags.NO_AUTO_START,
      timeoutMs,
      null,
    );
  } catch (error) {
    if (isOffline(error)) {
      const offline = new Error("GitHub PR Watcher is not running in GNOME Shell");
      offline.kind = "offline";
      offline.cause = error;
      throw offline;
    }
    if (Gio.DBusError.is_remote_error(error)) Gio.DBusError.strip_remote_error(error); // in place
    throw new Error(error.message);
  }
  const [json] = result.deepUnpack();
  return parseRemoteReply(json);
}

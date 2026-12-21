// The extension's D-Bus service on the session bus: the preferences process sends core messages here.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { remoteReply } from "./remote.js";

export const BUS_NAME = "org.gnome.Shell.Extensions.GhPrWatcher";
export const OBJECT_PATH = "/org/gnome/Shell/Extensions/GhPrWatcher";
export const INTERFACE = "org.gnome.Shell.Extensions.GhPrWatcher";

const XML = `<node>
  <interface name="${INTERFACE}">
    <method name="Send">
      <arg type="s" name="message" direction="in"/>
      <arg type="s" name="reply" direction="out"/>
    </method>
  </interface>
</node>`;

/**
 * Exports Send(s json) → (s json) and owns the well-known name. The reply comes when the
 * handler's promise settles. Returns the function that unexports and releases the name.
 * @param {(msg: unknown) => Promise<unknown> | undefined} handler
 * @returns {() => void}
 */
export function exportService(handler) {
  const service = Gio.DBusExportedObject.wrapJSObject(XML, {
    SendAsync([json], invocation) {
      remoteReply(handler, json).then((reply) => invocation.return_value(new GLib.Variant("(s)", [reply])));
    },
  });
  service.export(Gio.DBus.session, OBJECT_PATH);
  const ownerId = Gio.bus_own_name_on_connection(Gio.DBus.session, BUS_NAME, Gio.BusNameOwnerFlags.NONE, null, null);

  let done = false;
  return () => {
    if (done) return;
    done = true;
    Gio.bus_unown_name(ownerId);
    service.unexport();
  };
}

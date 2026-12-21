// Run: gjs -m gnome/test/dbus-client.gjs.js
// The preferences' sendToShell against the extension's service (dbus.js). It re-runs itself inside
// `dbus-run-session`, so it only ever talks to a private bus, never to the real session bus.
// (Gio.TestDBus would do, but GJS crashes on exit after using it.) No top-level await: a main loop
// run from a module that awaited never sees its promises settle.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import System from "system";
import "../src/prelude.js";
import { exportService } from "../src/dbus.js";
import { remoteHandler } from "../src/remote.js";
import { sendToShell } from "../src/prefs/dbus-client.js";

// Nothing above touches the bus: the imports only define functions.

if (GLib.getenv("GH_PR_WATCHER_PRIVATE_BUS") !== "1") {
  const self = Gio.File.new_for_uri(import.meta.url).get_path();
  const child = Gio.Subprocess.new(["dbus-run-session", "--", "env", "GH_PR_WATCHER_PRIVATE_BUS=1", "GIO_USE_VFS=local", "gjs", "-m", self], Gio.SubprocessFlags.NONE);
  child.wait(null);
  System.exit(child.get_exit_status());
}

const loop = new GLib.MainLoop(null, false);
const assert = (ok, message) => {
  if (!ok) throw new Error(`assertion failed: ${message}`);
};
const sleep = (ms) =>
  new Promise((resolve) =>
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve();
      return GLib.SOURCE_REMOVE;
    }),
  );
const rejection = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

async function main() {
  // Nobody owns the name yet: a readable "offline" error, not a raw D-Bus one.
  const offline = await rejection(sendToShell({ type: "refresh" }));
  assert(offline.kind === "offline", `offline kind: ${offline.kind} ${offline.message}`);

  const seen = [];
  const handle = async (msg) => {
    seen.push(msg);
    if (msg.type === "unignore" && !msg.key) throw new Error("no key");
    return { ok: true };
  };
  const unexport = exportService(remoteHandler(handle));
  await sleep(200); // the name is owned asynchronously

  const reply = await sendToShell({ type: "unignore", key: "o/r#1" });
  assert(reply?.ok === true, `reply ${JSON.stringify(reply)}`);
  assert(seen.length === 1 && seen[0].key === "o/r#1", `handler saw ${JSON.stringify(seen)}`);

  const failed = await rejection(sendToShell({ type: "unignore" }));
  assert(failed.message === "no key" && failed.kind === undefined, `handler error: ${failed.message}`);

  // Not on the allowlist: the shell answers "unhandled".
  const refused = await rejection(sendToShell({ type: "open", url: "https://example.com" }));
  assert(refused.message === "unhandled", `refused: ${refused.message}`);

  unexport();
  await sleep(200);
  const gone = await rejection(sendToShell({ type: "refresh" }));
  assert(gone.kind === "offline", `after unexport: ${gone.kind} ${gone.message}`);
  print("ok");
}

let failure = null;
main()
  .catch((error) => {
    failure = error;
  })
  .finally(() => loop.quit());
loop.run();
if (failure) {
  printerr(failure.stack ?? failure);
  System.exit(1);
}

// Run: gjs -m gnome/test/files.gjs.js
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import "./polyfills.js";
import { createGioBackend } from "../src/gio-files.js";
import { createStore } from "../src/store-core.js";

const loop = new GLib.MainLoop(null, false);
const dir = GLib.build_filenamev([GLib.get_tmp_dir(), `gh-pr-watcher-files-${GLib.uuid_string_random()}`]);

function removeTree(path) {
  const file = Gio.File.new_for_path(path);
  const children = file.enumerate_children("standard::name,standard::type", Gio.FileQueryInfoFlags.NONE, null);
  for (let info = children.next_file(null); info; info = children.next_file(null)) {
    if (info.get_file_type() === Gio.FileType.DIRECTORY) removeTree(children.get_child(info).get_path());
    else children.get_child(info).delete(null);
  }
  file.delete(null);
}

const sleep = (ms) =>
  new Promise((resolve) =>
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve();
      return GLib.SOURCE_REMOVE;
    }),
  );

async function main() {
  const a = createStore(createGioBackend(dir));
  const b = createStore(createGioBackend(dir));
  try {
    await run(a, b);
  } finally {
    a.dispose();
    b.dispose();
  }
}

async function run(a, b) {
  const seenA = [];
  const seenB = [];
  a.onChanged((c) => seenA.push(c));
  b.onChanged((c) => seenB.push(c));

  await b.get("settings"); // B knows the key is absent
  await sleep(100); // the directory is created (asynchronously) and both stores watch it
  await a.set({ settings: { token: "", n: 1 }, "odd key/ü": [1, 2] });

  // Both keys arrive in one event, like chrome.storage delivers one set() of several keys.
  for (let i = 0; i < 40 && seenB.length < 1; i++) await sleep(50);
  if (seenB.length !== 1 || Object.keys(seenB[0]).length !== 2) throw new Error(`B expected one change with both keys, got ${JSON.stringify(seenB)}`);
  const settings = seenB[0].settings;
  if (settings?.newValue?.n !== 1 || "oldValue" in settings) throw new Error(`bad change ${JSON.stringify(seenB)}`);

  await sleep(400); // let any echo arrive
  if (seenA.length !== 1) throw new Error(`A expected only its own change, got ${seenA.length}`);
  if (seenB.length !== 1) throw new Error(`B got a duplicate: ${JSON.stringify(seenB)}`);

  const all = await b.get(null);
  if (all["odd key/ü"]?.[1] !== 2 || Object.keys(all).length !== 2) throw new Error(`get(null): ${JSON.stringify(all)}`);

  await b.remove("settings");
  for (let i = 0; i < 40 && seenA.length < 2; i++) await sleep(50);
  if (seenA.length !== 2 || "newValue" in seenA[1].settings) throw new Error(`A missed delete: ${JSON.stringify(seenA)}`);
  if (Object.keys(await a.get(null)).join() !== "odd key/ü") throw new Error("A still lists settings");

  // The directory and its missing parents are created without blocking, and again when removed.
  const nested = GLib.build_filenamev([dir, "nested", "deep"]);
  const c = createStore(createGioBackend(nested));
  try {
    await c.set({ k: 1 });
    if (!GLib.file_test(GLib.build_filenamev([nested, "k.json"]), GLib.FileTest.EXISTS)) throw new Error("nested write missing");
    removeTree(nested);
    await c.set({ k: 2 });
    if (!GLib.file_test(GLib.build_filenamev([nested, "k.json"]), GLib.FileTest.EXISTS)) throw new Error("write after removal missing");
  } finally {
    c.dispose();
  }

}

let failure = null;
main()
  .then(() => print("ok"))
  .catch((e) => {
    failure = e;
    printerr(`FAIL: ${e.message}\n${e.stack}`);
  })
  .finally(() => {
    try {
      removeTree(dir);
    } catch (e) {
      printerr(`cleanup: ${e.message}`);
    }
    loop.quit();
  });
loop.run();
if (failure) imports.system.exit(1);

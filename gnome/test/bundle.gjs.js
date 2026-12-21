// Run: npm run gnome:build && gjs -m gnome/test/bundle.gjs.js
// Loads every shared chunk of the built extension (they import only gi://, unlike extension.js and
// prefs.js, which need the shell's resource:// modules) and checks that the web globals GJS lacks
// work inside the bundle as its own imports and are never installed on globalThis.
import Gio from "gi://Gio";
import GLib from "gi://GLib";

const UUID = "gh-pr-watcher@ivan-kalachikov.github.io";
const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const out = GLib.build_filenamev([here, "..", "..", ".output", "gnome", UUID]);

const assert = (cond, message) => {
  if (!cond) throw new Error(`assertion failed: ${message}`);
};

for (const name of ["extension.js", "prefs.js", "metadata.json", "stylesheet.css", "icons/gh-pr-watcher-symbolic.svg"]) {
  assert(GLib.file_test(GLib.build_filenamev([out, name]), GLib.FileTest.EXISTS), `${name} is built`);
}
const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(GLib.build_filenamev([out, "metadata.json"]))[1]));
assert(metadata.uuid === UUID && metadata["shell-version"].join() === "50", "metadata uuid and shell-version");
assert(Number.isInteger(metadata.version) && typeof metadata["version-name"] === "string", "metadata versions");

const lib = Gio.File.new_for_path(GLib.build_filenamev([out, "lib"]));
const chunks = [];
const children = lib.enumerate_children("standard::name", Gio.FileQueryInfoFlags.NONE, null);
for (let info = children.next_file(null); info; info = children.next_file(null)) {
  if (info.get_name().endsWith(".js")) chunks.push(lib.get_child(info.get_name()));
}
assert(chunks.length > 0, "the build has shared chunks");

const GLOBALS = ["fetch", "URL", "URLSearchParams", "structuredClone"];
for (const name of GLOBALS) assert(!(name in globalThis), `GJS has no ${name} of its own`);
const modules = [];
for (const chunk of chunks) modules.push(await import(chunk.get_uri()));
// Loading ran lib/options-view.js's TOKEN_URL, built with URLSearchParams at module level.
const tokenUrl = modules.flatMap((m) => Object.values(m)).find((v) => typeof v === "string" && v.includes("/personal-access-tokens/new?"));
assert(tokenUrl?.includes("name=PR+Watcher&"), `TOKEN_URL built with the bundled URLSearchParams: ${tokenUrl}`);
for (const name of GLOBALS) assert(!(name in globalThis), `the bundle left ${name} on globalThis`);
print(`ok (${chunks.map((c) => c.get_basename()).join(", ")})`);

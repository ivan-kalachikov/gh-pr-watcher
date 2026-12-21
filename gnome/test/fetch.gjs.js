// Run: gjs -m gnome/test/fetch.gjs.js   (needs network)
import GLib from "gi://GLib";
import "../src/prelude.js";
import { createSoupFetch } from "../src/soup-fetch.js";
import { createSecretStore } from "../src/secret-store.js";

const loop = new GLib.MainLoop(null, false);
const assert = (cond, message) => {
  if (!cond) throw new Error(`assertion failed: ${message}`);
};

async function main() {
  assert(typeof createSecretStore().get === "function", "secret store loads"); // import only; keyring untouched

  const fetch = createSoupFetch();
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: "Bearer ", "Content-Type": "application/json" },
    body: JSON.stringify({ query: "query { rateLimit { limit } }" }),
  });
  assert(res.status === 401, `status 401, got ${res.status}`);
  assert(res.ok === false, "ok false");
  assert(res.headers.get("Content-Type")?.includes("json"), "content-type header readable case-insensitively");
  assert(typeof (await res.json()).message === "string", "json body parsed");

  let caught = null;
  try {
    await createSoupFetch({ timeoutSec: 1 })("https://10.255.255.1/");
  } catch (e) {
    caught = e;
  }
  assert(caught instanceof TypeError, `TypeError on timeout, got ${caught}`);
  print("ok");
}

main().catch((e) => { printerr(String(e.stack ?? e)); imports.system.exit(1); }).finally(() => loop.quit());
loop.run();

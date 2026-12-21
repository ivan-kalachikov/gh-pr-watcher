// Run: gjs -m gnome/test/prelude.gjs.js
import "../src/prelude.js";

const url = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: "PR Watcher",
  description: "Read-only token for the GitHub PR Watcher Chrome extension",
  expires_in: "366",
  pull_requests: "read",
  statuses: "read",
})}`;
print(url);

const clone = structuredClone({ a: [1, { b: 2 }] });
const parsed = new URL(url);
if (clone.a[1].b !== 2 || parsed.pathname !== "/settings/personal-access-tokens/new" || parsed.searchParams.get("name") !== "PR Watcher") {
  throw new Error("polyfill check failed");
}

// Devkit builds only (like GH_PR_WATCHER_DEV_TOKEN and GH_PR_WATCHER_DEV_BACKUP_FILE; window.js
// calls it under __GH_PR_WATCHER_DEV__, so release builds leave this module out): when
// GH_PR_WATCHER_DEV_GRAPHQL names a JSON file, the preferences answer GitHub's GraphQL from it
// instead of the network, so the devkit can show the repository picker with suggestions and
// search results. Never set in normal use.
//
// The file: { delayMs?, viewer, mine: { open, recent }, review: { open, recent }, search } where
// open, recent and search are lists of repositories as GitHub returns them (nameWithOwner,
// isArchived, isPrivate, description, openPullRequests.totalCount). A token with "devkit_fail" in
// it is refused (401), for the failure states.
import Gio from "gi://Gio";
import GLib from "gi://GLib";


/** A canned answer for one GraphQL query (what lib/github.js asks), or null when it is unknown. */
function answer(fixture, query, variables) {
  const nodes = (list) => ({ nodes: (list ?? []).map((repository) => ({ repository })) });
  if (query.includes("type: REPOSITORY")) {
    const text = String(variables?.global ?? variables?.scoped ?? "");
    const term = (text.split(/\s+/).find((word) => word && !word.includes(":")) ?? "").toLowerCase();
    const found = (fixture.search ?? []).filter((repo) => repo.nameWithOwner.toLowerCase().includes(term));
    return { scoped: { nodes: found }, global: { nodes: [] } };
  }
  if (query.includes("open: search")) {
    const lists = query.includes("review-requested:@me") ? fixture.review : fixture.mine;
    return { viewer: { login: fixture.viewer }, open: nodes(lists?.open), recent: nodes(lists?.recent) };
  }
  if (/\b[ro]\d+: /.test(query)) {
    const data = {};
    for (const [, alias] of query.matchAll(/\b([ro]\d+): /g)) data[alias] = alias.startsWith("r") ? { nameWithOwner: alias } : { login: alias };
    return data;
  }
  if (query.includes("viewer { login }")) return { viewer: { login: fixture.viewer } };
  return null;
}

/** A fetch for lib/github.js that answers from the file (read again on every call). */
export function createFixtureFetch(path) {
  Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
  return async function fetch(_url, { body, headers = {} } = {}) {
    const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);
    const fixture = JSON.parse(new TextDecoder().decode(bytes));
    const { query, variables } = JSON.parse(String(body ?? "{}"));
    await new Promise((resolve) => setTimeout(resolve, fixture.delayMs ?? 300));
    if (String(/** @type {any} */ (headers).Authorization ?? "").includes("devkit_fail")) {
      return { status: 401, ok: false, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
    }
    const data = answer(fixture, String(query ?? ""), variables);
    const json = data ? { data } : { errors: [{ message: "not in the devkit fixture" }] };
    return {
      status: 200,
      ok: true,
      headers: { get: () => null },
      text: async () => JSON.stringify(json),
      json: async () => json,
    };
  };
}

/** The fixture fetch when the devkit asks for it, else null. */
export function devFetch() {
  const path = GLib.getenv("GH_PR_WATCHER_DEV_GRAPHQL");
  return path ? createFixtureFetch(path) : null;
}

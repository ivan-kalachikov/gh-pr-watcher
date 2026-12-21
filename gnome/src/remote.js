// What the preferences process may ask the shell over D-Bus, and how a reply is made. Pure: no gi://.

/**
 * Message types served over D-Bus: state changes that must go through the core's serialization.
 * Opening links stays with the shell's own UI, so no other process on the session bus can make
 * the shell launch a URI through this service.
 */
export const REMOTE_MESSAGES = [
  "refresh",
  "markRead",
  "markAllRead",
  "ignore",
  "unignore",
  "unignoreAll",
  "hideAuthor",
  "unhideAuthor",
];

/** The core's message handler limited to REMOTE_MESSAGES; anything else is unhandled (undefined). */
export function remoteHandler(handle) {
  return (msg) => (REMOTE_MESSAGES.includes(msg?.type) ? handle(msg) : undefined);
}

const UNHANDLED = { ok: false, error: "unhandled" };

/**
 * The JSON reply to one Send(json) call. Never rejects: bad JSON, an unhandled message and a
 * failing handler all become { ok: false, error }.
 * @param {(msg: unknown) => Promise<unknown> | undefined} handle
 * @param {string} json
 * @returns {Promise<string>}
 */
export async function remoteReply(handle, json) {
  let msg;
  try {
    msg = JSON.parse(json);
  } catch (error) {
    return JSON.stringify({ ok: false, error: `invalid json: ${error.message}` });
  }
  try {
    const result = await handle(msg);
    return JSON.stringify(result ?? UNHANDLED);
  } catch (error) {
    return JSON.stringify({ ok: false, error: error?.message ?? String(error) });
  }
}

/**
 * The value of one Send reply, as the preferences process reads it: `{ ok: false, error }` (an
 * unhandled message or a failing handler) becomes a rejection with that error.
 * @param {string} json
 */
export function parseRemoteReply(json) {
  let reply;
  try {
    reply = JSON.parse(json);
  } catch {
    throw new Error(`invalid reply from GNOME Shell: ${json}`);
  }
  if (reply && typeof reply === "object" && reply.ok === false) throw new Error(String(reply.error ?? "failed"));
  return reply;
}

// A fetch-compatible HTTP client on Soup 3 (only what lib/github.js uses). Async only.
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Soup from "gi://Soup?version=3.0";

Gio._promisify(Soup.Session.prototype, "send_and_read_async", "send_and_read_finish");

const decoder = new TextDecoder();

/** Lower-cased header lookup over a Soup.MessageHeaders. */
function headerReader(message) {
  const map = new Map();
  message.get_response_headers().foreach((name, value) => {
    const key = name.toLowerCase();
    map.set(key, map.has(key) ? `${map.get(key)}, ${value}` : value);
  });
  return { get: (name) => map.get(String(name).toLowerCase()) ?? null };
}

export function createSoupFetch({ timeoutSec = 30, userAgent = "gh-pr-watcher-gnome" } = {}) {
  const session = new Soup.Session({ timeout: timeoutSec, user_agent: userAgent });

  return async function fetch(url, { method = "GET", headers = {}, body } = {}) {
    const message = Soup.Message.new(method, String(url));
    if (!message) throw new TypeError(`Invalid URL: ${url}`);

    const requestHeaders = message.get_request_headers();
    for (const [name, value] of Object.entries(headers)) requestHeaders.replace(name, String(value));

    if (body !== undefined && body !== null) {
      const type = requestHeaders.get_one("Content-Type") ?? "text/plain;charset=UTF-8";
      message.set_request_body_from_bytes(type, new GLib.Bytes(new TextEncoder().encode(String(body))));
    }

    let bytes;
    try {
      bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, new Gio.Cancellable());
    } catch (error) {
      // Like browser fetch: any transport failure or timeout is a TypeError.
      throw new TypeError(error?.message ?? String(error));
    }

    const status = message.get_status();
    const text = decoder.decode(bytes.get_data() ?? new Uint8Array());
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: headerReader(message),
      text: async () => text,
      json: async () => JSON.parse(text),
    };
  };
}

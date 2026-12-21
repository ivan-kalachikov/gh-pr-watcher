// Implementations of web globals GJS lacks but lib/ uses (URLSearchParams, structuredClone) or
// might (URL). The GNOME build injects them as imports wherever the bundled code names them
// (gnome/vite.config.ts), so they never touch the globalThis GNOME Shell shares with other
// extensions. installPolyfills is for the GJS tests, which run the sources unbundled.

/** JSON round-trip clone for plain data; Dates become ISO strings; functions and symbols throw. */
export function structuredClone(value) {
  const json = JSON.stringify(value, (_key, v) => {
    if (typeof v === "function" || typeof v === "symbol") {
      throw new TypeError("structuredClone: value could not be cloned");
    }
    return v;
  });
  return json === undefined ? undefined : JSON.parse(json);
}

/** application/x-www-form-urlencoded byte serializer: only A-Za-z0-9 * - . _ stay literal. */
const encode = (s) =>
  encodeURIComponent(String(s))
    .replace(/[!'()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, "+");

const decode = (s) => {
  const spaced = s.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
};

export class URLSearchParams {
  #pairs = [];

  constructor(init = "") {
    if (typeof init === "string") {
      const query = init.startsWith("?") ? init.slice(1) : init;
      for (const part of query.split("&")) {
        if (!part) continue;
        const eq = part.indexOf("=");
        this.#pairs.push(eq < 0 ? [decode(part), ""] : [decode(part.slice(0, eq)), decode(part.slice(eq + 1))]);
      }
    } else if (init && typeof init[Symbol.iterator] === "function") {
      for (const [k, v] of init) this.#pairs.push([String(k), String(v)]);
    } else if (init && typeof init === "object") {
      for (const [k, v] of Object.entries(init)) this.#pairs.push([k, String(v)]);
    }
  }

  append(name, value) {
    this.#pairs.push([String(name), String(value)]);
  }

  delete(name) {
    this.#pairs = this.#pairs.filter(([k]) => k !== String(name));
  }

  get(name) {
    return this.#pairs.find(([k]) => k === String(name))?.[1] ?? null;
  }

  getAll(name) {
    return this.#pairs.filter(([k]) => k === String(name)).map(([, v]) => v);
  }

  has(name) {
    return this.#pairs.some(([k]) => k === String(name));
  }

  set(name, value) {
    const key = String(name);
    const at = this.#pairs.findIndex(([k]) => k === key);
    if (at < 0) {
      this.#pairs.push([key, String(value)]);
      return;
    }
    this.#pairs[at][1] = String(value);
    this.#pairs = this.#pairs.filter(([k], i) => k !== key || i === at);
  }

  forEach(callback, thisArg) {
    for (const [k, v] of this.#pairs) callback.call(thisArg, v, k, this);
  }

  *entries() {
    for (const [k, v] of this.#pairs) yield [k, v];
  }

  *keys() {
    for (const [k] of this.#pairs) yield k;
  }

  *values() {
    for (const [, v] of this.#pairs) yield v;
  }

  [Symbol.iterator]() {
    return this.entries();
  }

  toString() {
    return this.#pairs.map(([k, v]) => `${encode(k)}=${encode(v)}`).join("&");
  }
}

const URL_RE = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/;

/** Minimal absolute-URL parser: scheme://host[/path][?query][#hash]. */
export class URL {
  #protocol;
  #host;
  #pathname;
  #hash;
  #params;

  constructor(input) {
    const m = URL_RE.exec(String(input).trim());
    if (!m) throw new TypeError(`Invalid URL: ${input}`);
    this.#protocol = `${m[1].toLowerCase()}:`;
    this.#host = m[2].toLowerCase();
    this.#pathname = m[3] || "/";
    this.#hash = m[5] && m[5] !== "#" ? m[5] : "";
    this.#params = new URLSearchParams(m[4] ?? "");
  }

  get protocol() {
    return this.#protocol;
  }

  get host() {
    return this.#host;
  }

  get pathname() {
    return this.#pathname;
  }

  get hash() {
    return this.#hash;
  }

  get searchParams() {
    return this.#params;
  }

  get search() {
    const q = this.#params.toString();
    return q ? `?${q}` : "";
  }

  get href() {
    return `${this.#protocol}//${this.#host}${this.#pathname}${this.search}${this.#hash}`;
  }

  toString() {
    return this.href;
  }
}

/** Defines each polyfill on `target` unless it already has that global (tests only). */
export function installPolyfills(target = globalThis) {
  const polyfills = { structuredClone, URLSearchParams, URL };
  for (const [name, impl] of Object.entries(polyfills)) {
    if (typeof target[name] === "undefined") {
      Object.defineProperty(target, name, { value: impl, writable: true, configurable: true });
    }
  }
}

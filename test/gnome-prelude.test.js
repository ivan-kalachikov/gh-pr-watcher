import { expect, test } from "vitest";
import {
  installPolyfills,
  structuredClone as cloneShim,
  URL as UrlShim,
  URLSearchParams as ParamsShim,
} from "../gnome/src/prelude.js";

const tokenParams = {
  name: "PR Watcher",
  description: "Read-only token for the GitHub PR Watcher Chrome extension",
  expires_in: "366",
  pull_requests: "read",
  statuses: "read",
};

test("URLSearchParams from an object encodes like the built-in", () => {
  expect(new ParamsShim({ name: "PR Watcher", expires_in: "366" }).toString()).toBe(
    new URLSearchParams({ name: "PR Watcher", expires_in: "366" }).toString(),
  );
  expect(new ParamsShim(tokenParams).toString()).toBe(new URLSearchParams(tokenParams).toString());
});

test("URLSearchParams escapes reserved and non-ASCII characters like the built-in", () => {
  const raw = { "a b": "x&y=z/é+~*'()!", "ü": "100%" };
  expect(new ParamsShim(raw).toString()).toBe(new URLSearchParams(raw).toString());
});

test("URLSearchParams from string, iterable and API matches the built-in", () => {
  for (const init of ["?a=1&b=two+words&a=3&c=%C3%A9", [["x", "1"], ["y", "2"]]]) {
    const mine = new ParamsShim(init);
    const ref = new URLSearchParams(init);
    expect(mine.toString()).toBe(ref.toString());
    expect([...mine]).toEqual([...ref]);
    expect(mine.get("a")).toBe(ref.get("a"));
    expect(mine.get("nope")).toBe(ref.get("nope"));
    expect(mine.getAll("a")).toEqual(ref.getAll("a"));
    expect(mine.has("b")).toBe(ref.has("b"));
  }
  const mine = new ParamsShim("a=1&a=2");
  const ref = new URLSearchParams("a=1&a=2");
  for (const p of [mine, ref]) {
    p.append("b", "x y");
    p.set("a", "9");
  }
  expect(mine.toString()).toBe(ref.toString());
});

test("TOKEN_URL-shaped construction matches", () => {
  const build = (P) => `https://github.com/settings/personal-access-tokens/new?${new P(tokenParams)}`;
  expect(build(ParamsShim)).toBe(build(URLSearchParams));
});

test("URL exposes href, protocol, host, pathname, searchParams", () => {
  const u = new UrlShim("https://github.com/o/r/pull/1?x=1&y=a+b#frag");
  const ref = new URL("https://github.com/o/r/pull/1?x=1&y=a+b#frag");
  expect(u.pathname).toBe(ref.pathname);
  expect(u.protocol).toBe(ref.protocol);
  expect(u.host).toBe(ref.host);
  expect(u.href).toBe(ref.href);
  expect(String(u)).toBe(ref.toString());
  expect(u.searchParams.get("y")).toBe("a b");
  expect(new UrlShim("https://github.com").pathname).toBe(new URL("https://github.com").pathname);
  expect(() => new UrlShim("not a url")).toThrow();
});

test("structuredClone deep-copies JSON data", () => {
  const src = { a: [1, { b: 2 }], n: null };
  const copy = cloneShim(src);
  expect(copy).toEqual(src);
  expect(copy).not.toBe(src);
  expect(copy.a).not.toBe(src.a);
  expect(copy.a[1]).not.toBe(src.a[1]);
  expect(() => cloneShim({ f() {} })).toThrow();
});

test("installPolyfills fills only what is missing", () => {
  const target = { structuredClone: "mine" };
  installPolyfills(target);
  expect(target.structuredClone).toBe("mine");
  expect(target.URL).toBe(UrlShim);
  expect(target.URLSearchParams).toBe(ParamsShim);
});

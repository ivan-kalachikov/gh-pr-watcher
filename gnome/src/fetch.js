// The `fetch` lib/github.js calls, as a binding of this bundle rather than a global: the GNOME build
// injects it (gnome/vite.config.ts) wherever the bundled code names a free `fetch`, so nothing is
// installed on the globalThis GNOME Shell shares with other extensions. Each process sets the
// implementation it uses (Soup in the shell while enabled, in the preferences for the process).

/** @type {((input: string, init?: object) => Promise<any>) | null} */
let impl = null;

export function fetch(input, init) {
  // Devkit builds only (__GH_PR_WATCHER_DEV__, see gnome/vite.config.ts; release builds drop this):
  // devkit-shots.sh records the shell's requests through a fetch it puts there over Eval.
  const current = (__GH_PR_WATCHER_DEV__ ? globalThis.GH_PR_WATCHER_DEV_FETCH : null) ?? impl;
  if (!current) return Promise.reject(new TypeError("fetch is not available: the extension is disabled"));
  return current(input, init);
}

/** Sets the implementation; returns a function that unsets it again if it is still this one. */
export function setFetch(next) {
  impl = next;
  return () => {
    if (impl === next) impl = null;
  };
}

export const hasFetch = () => impl !== null;

// Translated texts of the preferences window: each widget registers how it sets its texts, and a
// change of language runs them all again (the window keeps its state, scroll and focus). Pure.

export function createTexts() {
  /** @type {Set<() => void>} */
  const appliers = new Set();
  return {
    /**
     * Runs `apply` now and again on every refresh(); the returned function unregisters it.
     * @param {() => void} apply
     * @returns {() => void}
     */
    bind(apply) {
      appliers.add(apply);
      apply();
      return () => void appliers.delete(apply);
    },
    refresh() {
      for (const apply of [...appliers]) {
        try {
          apply();
        } catch (error) {
          console.error("gh-pr-watcher: cannot translate a preferences text", error);
        }
      }
    },
    clear: () => appliers.clear(),
  };
}

/** @typedef {ReturnType<typeof createTexts>} Texts */

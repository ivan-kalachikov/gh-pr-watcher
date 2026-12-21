// Hiding and returning review PRs and authors (useReviewActions.ts), and the state of the
// «Скрыто · Отменить» toast (useUndoToast.ts). Pure: no gi:// imports, so Vitest covers them.
import { effectiveHiddenAuthors, effectiveIgnored } from "../../../lib/review-view.js";

export const TOAST_MS = 5000;
export const MIN_LEFT_MS = 1500;

/**
 * Each change shows at once through the overrides, then the background stores it and the override
 * goes once the stored data has it (after the reload).
 * @param {{
 *   ui: { overrides: Map<string, boolean>, authorOverrides: Map<string, { hidden: boolean, login: string }> },
 *   send: (message: Record<string, unknown>) => Promise<unknown>,
 *   reload: () => Promise<unknown>,
 *   rerender: () => void,
 *   data: () => { ignored: Record<string, any>, hiddenAuthors: Record<string, any>, reviewState: Record<string, any> } | null,
 * }} deps send and reload never reject
 */
export function reviewActions({ ui, send, reload, rerender, data }) {
  async function setHidden(key, hidden) {
    ui.overrides.set(key, hidden);
    rerender();
    await send({ type: hidden ? "ignore" : "unignore", key });
    await reload();
    if (ui.overrides.get(key) === hidden) {
      ui.overrides.delete(key);
      rerender();
    }
  }

  async function setAuthorHidden(login, hidden) {
    const key = login.toLowerCase();
    const override = { hidden, login };
    ui.authorOverrides.set(key, override);
    rerender();
    await send({ type: hidden ? "hideAuthor" : "unhideAuthor", author: login });
    await reload();
    if (ui.authorOverrides.get(key) === override) {
      ui.authorOverrides.delete(key);
      rerender();
    }
  }

  async function unhideAll() {
    const stored = data();
    if (stored) {
      for (const key of Object.keys(effectiveIgnored(stored.ignored, ui.overrides, stored.reviewState))) ui.overrides.set(key, false);
      for (const [key, { login }] of Object.entries(effectiveHiddenAuthors(stored.hiddenAuthors, ui.authorOverrides))) {
        ui.authorOverrides.set(key, { hidden: false, login });
      }
    }
    rerender();
    await send({ type: "unignoreAll" });
    await reload();
    for (const [key, hidden] of ui.overrides) if (!hidden) ui.overrides.delete(key);
    for (const [key, { hidden }] of ui.authorOverrides) if (!hidden) ui.authorOverrides.delete(key);
    rerender();
  }

  return { setHidden, setAuthorHidden, unhideAll };
}

/**
 * «Скрыто · Отменить»: one undo at a time, gone after TOAST_MS unless paused. While the pointer or
 * the focus is on the toast the countdown stops; it resumes with at least MIN_LEFT_MS left.
 * @param {{
 *   timers: { set: (fn: () => void, ms: number) => any, clear: (id: any) => void, now: () => number },
 *   onChange: () => void,
 * }} deps
 */
export function undoToast({ timers, onChange }) {
  let undoLast = null;
  let timer = null;
  let left = 0;
  let started = 0;

  const toast = {
    text: "",
    visible: false,
    show,
    undo,
    pause,
    resume,
    dismiss: hide,
    /** Stops the countdown for good (teardown). */
    destroy: stopTimer,
  };

  function stopTimer() {
    if (timer !== null) timers.clear(timer);
    timer = null;
  }

  function hide() {
    const was = toast.visible;
    stopTimer();
    undoLast = null;
    toast.visible = false;
    if (was) onChange();
  }

  function startTimer(ms) {
    stopTimer();
    left = ms;
    started = timers.now();
    timer = timers.set(() => {
      timer = null;
      hide();
    }, ms);
  }

  /** @param {string} text @param {() => void} onUndo */
  function show(text, onUndo) {
    undoLast = onUndo;
    toast.text = text;
    toast.visible = true;
    startTimer(TOAST_MS);
    onChange();
  }

  function undo() {
    const fn = undoLast;
    hide();
    fn?.();
  }

  function pause() {
    if (timer === null) return;
    stopTimer();
    left = Math.max(MIN_LEFT_MS, left - (timers.now() - started));
  }

  function resume() {
    if (undoLast && timer === null) startTimer(left);
  }

  return toast;
}

/** @typedef {ReturnType<typeof undoToast>} UndoToastState */

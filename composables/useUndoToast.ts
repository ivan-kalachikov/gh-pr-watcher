import { onScopeDispose, reactive } from "vue";

export const TOAST_MS = 5000;
const MIN_LEFT_MS = 1500;

/** «Скрыто · Отменить»: one undo at a time, gone after a few seconds unless paused. */
export function useUndoToast() {
  let undoLast: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let left = 0;
  let started = 0;

  const toast = reactive({ text: "", visible: false, show, undo, pause, resume });

  function stopTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function hide() {
    stopTimer();
    undoLast = null;
    toast.visible = false;
  }

  function startTimer(ms: number) {
    stopTimer();
    left = ms;
    started = Date.now();
    timer = setTimeout(hide, ms);
  }

  function show(text: string, onUndo: () => void) {
    undoLast = onUndo;
    toast.text = text;
    toast.visible = true;
    startTimer(TOAST_MS);
  }

  function undo() {
    const fn = undoLast;
    hide();
    fn?.();
  }

  /** The countdown stops while the pointer or focus is on the toast. */
  function pause() {
    if (!timer) return;
    stopTimer();
    left = Math.max(MIN_LEFT_MS, left - (Date.now() - started));
  }

  function resume() {
    if (undoLast && !timer) startTimer(left);
  }

  onScopeDispose(stopTimer);
  return toast;
}

export type UndoToastState = ReturnType<typeof useUndoToast>;

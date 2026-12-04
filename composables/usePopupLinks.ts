import { usePlatform } from "./usePlatform";

/**
 * What the popup opens. A plain click opens a page in front and closes the popup;
 * Ctrl, Cmd or the middle button open it in the background and keep the popup.
 */
export function usePopupLinks() {
  const { messaging, open } = usePlatform();
  const send = (message: Record<string, unknown>) => void messaging.send(message).catch(() => undefined);
  const close = () => window.close();

  return {
    /** A PR of «Мои PR»: the background opens it and marks it read. */
    openPr(pr: { url: string; key: string }, active: boolean) {
      send({ type: "open", url: pr.url, key: pr.key, active });
      if (active) close();
    },
    openReview(url: string, active: boolean) {
      send({ type: "openReview", url, active });
      if (active) close();
    },
    /** A `claude://` link; the background hands it to the app. */
    openClaude(url: string) {
      send({ type: "openClaude", url });
      close();
    },
    /** The settings page, on `section` when given; the background opens a section so it survives the popup closing. */
    openSettings(section?: string | null) {
      if (section) send({ type: "openSettings", section });
      else void open.settings().catch(() => undefined);
      close();
    },
  };
}

/** Click and middle-click handlers of a link that opens through `open(active)`. */
export function linkHandlers(open: (active: boolean) => void) {
  return {
    click(e: MouseEvent) {
      e.preventDefault();
      open(!(e.ctrlKey || e.metaKey));
    },
    auxclick(e: MouseEvent) {
      if (e.button !== 1) return;
      e.preventDefault();
      open(false);
    },
  };
}

// Platform notifications on the shell's message tray: one Source for the extension, reused.
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as MessageTray from "resource:///org/gnome/shell/ui/messageTray.js";

/**
 * @param {{ title: string, gicon: import("gi://Gio").default.Icon }} source
 * @returns {import("../../platform/index").Notifications & { dispose(): void }}
 */
export function createNotifications({ title, gicon }) {
  const clicked = new Set();
  const closed = new Set();
  /** id → MessageTray.Notification still on the tray */
  const shown = new Map();
  let source = null;
  let disposed = false;

  const emit = (listeners, id) => {
    for (const listener of [...listeners]) {
      try {
        listener(id);
      } catch (error) {
        console.error("gh-pr-watcher: notification listener failed", error);
      }
    }
  };

  // The tray destroys a Source once its last notification goes; a later show() makes a new one.
  const getSource = () => {
    if (!source) {
      source = new MessageTray.Source({ title, icon: gicon });
      source.connect("destroy", () => {
        source = null;
      });
      Main.messageTray.add(source);
    }
    return source;
  };

  return {
    async show(id, { title: heading, message }) {
      if (disposed) return;
      shown.get(id)?.destroy(MessageTray.NotificationDestroyedReason.REPLACED);
      const tray = getSource();
      const notification = new MessageTray.Notification({
        source: tray,
        title: heading,
        body: message,
        urgency: MessageTray.Urgency.NORMAL,
      });
      notification.connect("activated", () => {
        if (!disposed) emit(clicked, id);
      });
      notification.connect("destroy", () => {
        if (shown.get(id) === notification) shown.delete(id);
        if (!disposed) emit(closed, id);
      });
      shown.set(id, notification);
      tray.addNotification(notification);
    },

    async clear(id) {
      shown.get(id)?.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    },

    onClicked(listener) {
      clicked.add(listener);
      return () => void clicked.delete(listener);
    },

    onClosed(listener) {
      closed.add(listener);
      return () => void closed.delete(listener);
    },

    dispose() {
      disposed = true;
      clicked.clear();
      closed.clear();
      shown.clear();
      source?.destroy(MessageTray.NotificationDestroyedReason.SOURCE_CLOSED);
      source = null;
    },
  };
}

/** Removes the listener it was returned for. */
export type Unsubscribe = () => void;

export interface StorageChange {
  oldValue?: any;
  newValue?: any;
}

export type StorageChanges = Record<string, StorageChange>;

export interface KeyValueStore {
  /** No keys (or null) reads everything. */
  get(keys?: string | string[] | null): Promise<Record<string, any>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  /** Fires for writes from any page of the app, with the changed keys only. */
  onChanged(listener: (changes: StorageChanges) => void): Unsubscribe;
}

export interface RepeatingTimer {
  /** Creates the timer, first firing after one period; keeps a running one that already has this period. */
  ensure(name: string, periodMin: number): Promise<void>;
  clear(name: string): Promise<void>;
  onFire(listener: (name: string) => void): Unsubscribe;
}

export interface NotificationContent {
  title: string;
  message: string;
}

export interface Notifications {
  show(id: string, content: NotificationContent): Promise<void>;
  clear(id: string): Promise<void>;
  onClicked(listener: (id: string) => void): Unsubscribe;
  onClosed(listener: (id: string) => void): Unsubscribe;
}

export interface Opener {
  /** Opens a web page next to the current one; `active: false` keeps the user where they are. */
  url(url: string, options?: { active?: boolean }): Promise<void>;
  /** Hands a custom-scheme link (such as `claude://…`) to its app without leaving an empty page behind. */
  appLink(url: string): Promise<void>;
  /** Opens the settings page, on `section` when given; a settings page already open is reused. */
  settings(section?: string): Promise<void>;
}

export interface Indicator {
  /** An empty text hides the badge. */
  setBadge(badge: { text: string; color: string }): Promise<void>;
  setTitle(title: string): Promise<void>;
}

export interface Lifecycle {
  /** First install and every update of the app. */
  onInstalled(listener: () => void): Unsubscribe;
  /** The app starts with the browser or the system. */
  onStartup(listener: () => void): Unsubscribe;
}

export interface Messaging {
  /** Resolves with the background's response; rejects when nothing answers. */
  send<R = unknown>(message: unknown): Promise<R>;
  /** The handler returns a promise of the response, or undefined for a message it does not handle. */
  onMessage(handler: (message: any) => Promise<unknown> | undefined): Unsubscribe;
}

export interface Clipboard {
  writeText(text: string): Promise<void>;
}

export interface Platform {
  storage: { local: KeyValueStore; session: KeyValueStore };
  timer: RepeatingTimer;
  notifications: Notifications;
  open: Opener;
  indicator: Indicator;
  lifecycle: Lifecycle;
  messaging: Messaging;
  clipboard: Clipboard;
}

export { platform } from "./extension";

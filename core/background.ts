import type { Platform } from "../platform";
import { withDefaults } from "../lib/settings.js";
import { resolveLanguage, setLanguage, t } from "../lib/i18n.js";
import { tokenChangeResets } from "../lib/backup.js";
import { fetchViewer, fetchPullRequests, fetchReviewList, fetchReviewDetails } from "../lib/github.js";
import { diffPullRequests, markRead, markAllRead } from "../lib/diff.js";
import { describeChange, describeReviewRequest } from "../lib/format.js";
import {
  EMPTY_REVIEW_STATE,
  needsDetails,
  diffReviewQueue,
  reposKey,
  pruneIgnored,
  assembleReviewLists,
  authorHidden,
  reviewItems,
  mergeDetails,
  addIgnored,
  removeIgnored,
  addHiddenAuthor,
  removeHiddenAuthor,
} from "../lib/review-state.js";
import { EMPTY_STATE, pollError, setupError, viewerErrors } from "../lib/state.js";
import { badgeFor } from "../lib/badge.js";
import { tabFromHash } from "../lib/options-view.js";
import { createSerial } from "../lib/serial.js";

type Settings = ReturnType<typeof withDefaults>;
type Entries = Record<string, any>;

interface PollError {
  kind: string;
  step?: string;
  message: string;
}

interface State {
  prs: Entries;
  viewer: string | null;
  lastCheck: string | null;
  lastError: PollError | null;
  rateLimit: unknown;
  warnings: unknown[];
}

interface ReviewState {
  queue: Entries;
  waiting: Entries;
  details: Entries;
  baselined: boolean;
  reposKey: string;
  lastCheck: string | null;
  lastError: PollError | null;
}

interface MineChange {
  pr: Entries;
  events: Entries[];
  ci: string | null;
}

interface ReviewChange {
  pr: Entries;
  kind: string;
}

interface Message {
  type?: string;
  url?: unknown;
  key?: string;
  active?: boolean;
  author?: unknown;
  section?: unknown;
}

const ALARM = "poll";

export interface BackgroundOptions {
  browserLanguage: () => string | undefined;
}

export interface Background {
  poll(): Promise<void>;
  /** The messaging listener: undefined for an unknown type, else a promise of {ok:true} | {ok:false,error}. */
  handle(msg: unknown): Promise<unknown> | undefined;
}

export function startBackground(platform: Platform, options: BackgroundOptions): Background {
  const { local, session } = platform.storage;
  // Notifications, the badge title and errors are built after reading the settings, so reading them
  // also switches to the language they choose.
  async function getSettings(): Promise<Settings> {
    const { settings } = await local.get("settings");
    const s = withDefaults(settings);
    setLanguage(resolveLanguage(s.language, options.browserLanguage()));
    return s;
  }

  async function getState(): Promise<State> {
    const { state } = await local.get("state");
    return { ...EMPTY_STATE, ...state };
  }

  async function getReviewState(): Promise<ReviewState> {
    const { reviewState } = await local.get("reviewState");
    return { ...EMPTY_REVIEW_STATE, ...reviewState };
  }

  async function getReviewIgnored(): Promise<Entries> {
    const { reviewIgnored } = await local.get("reviewIgnored");
    return reviewIgnored ?? {};
  }

  async function getHiddenAuthors(): Promise<Entries> {
    const { reviewHiddenAuthors } = await local.get("reviewHiddenAuthors");
    return reviewHiddenAuthors ?? {};
  }

  async function setState(state: State) {
    await local.set({ state });
    await updateBadge(state);
  }

  // Polls and read-marks both rewrite the stored state; run them one at a time.
  const serial = createSerial();

  async function updateBadge(state: State) {
    const { text, color, title } = badgeFor(state, await getSettings());
    await platform.indicator.setBadge({ text, color });
    await platform.indicator.setTitle(title);
  }

  async function notify(change: MineChange) {
    const { title, message, url } = describeChange(change);
    const id = `pr:${change.pr.key}:${Date.now()}`;
    await session.set({ [id]: { url, key: change.pr.key } });
    await platform.notifications.show(id, { title, message });
  }

  async function notifyReview(change: ReviewChange) {
    const { title, message, url } = describeReviewRequest(change);
    const id = `review:${change.pr.key}:${Date.now()}`;
    // No read-mark key: opening a review request must not touch "Мои PR".
    await session.set({ [id]: { url } });
    await platform.notifications.show(id, { title, message });
  }

  async function pollMine(settings: Settings, viewer: string, state: State) {
    try {
      const { prs, rateLimit, warnings } = await fetchPullRequests(settings.token, viewer, settings.repos);
      const { prs: next, changes } = diffPullRequests(state.prs, prs, settings);
      await setState({
        prs: next,
        viewer,
        lastCheck: new Date().toISOString(),
        lastError: null,
        rateLimit,
        warnings,
      });
      for (const change of changes) await notify(change);
    } catch (e) {
      await setState({ ...state, viewer, lastError: pollError(e) });
    }
  }

  async function pollReview(settings: Settings, viewer: string, prev: ReviewState) {
    const now = Date.now();
    const scope = reposKey(settings.review);
    // A changed repo list or teams toggle rewrites the baseline silently.
    const baselined = prev.baselined && prev.reposKey === scope;
    // Cached details were normalized under the old scope (includeTeams changes requestedAt).
    const cache: Entries = prev.reposKey === scope ? prev.details : {};
    try {
      const list = await fetchReviewList(settings.token, viewer, settings.review);
      const items = reviewItems(list);
      const stale = items.filter((item) => needsDetails(item, cache[item.key], now));
      const { nodes } = await fetchReviewDetails(
        settings.token,
        stale.map((item) => item.id),
      );
      const details = mergeDetails(items, nodes, cache, { viewer, includeTeams: settings.review.includeTeams, now });

      const { queue, waiting } = assembleReviewLists(list, details);

      const { changes } = diffReviewQueue({ ...prev, baselined }, queue, settings);
      const ignoredBefore = await getReviewIgnored();
      // A capped search may have left hidden PRs out of the lists while they are still open.
      const ignored: Entries = pruneIgnored(ignoredBefore, queue, waiting, { truncated: list.truncated });
      if (Object.keys(ignored).length !== Object.keys(ignoredBefore).length) {
        await local.set({ reviewIgnored: ignored });
      }

      await local.set({
        reviewState: {
          queue,
          waiting,
          details,
          baselined: true,
          reposKey: scope,
          lastCheck: new Date().toISOString(),
          lastError: null,
        },
      });
      const hiddenAuthors = await getHiddenAuthors();
      for (const change of changes) {
        if (!ignored[change.pr.key] && !authorHidden(change.pr, hiddenAuthors)) await notifyReview(change);
      }
    } catch (e) {
      await local.set({ reviewState: { ...prev, lastError: pollError(e) } });
    }
  }

  function poll() {
    return serial(async () => {
      const settings = await getSettings();
      const state = await getState();
      const review = await getReviewState();

      if (!settings.token) {
        const lastError = setupError("token");
        await setState({ ...state, lastError });
        await local.set({ reviewState: { ...review, lastError } });
        return;
      }

      // Each half polls on its own: one half's error or empty setup never blocks the other.
      let viewer: string;
      try {
        viewer = state.viewer ?? (await fetchViewer(settings.token));
      } catch (e) {
        const errors = viewerErrors(pollError(e), settings);
        await setState({ ...state, lastError: errors.mine });
        await local.set({ reviewState: { ...review, lastError: errors.review } });
        return;
      }

      if (settings.repos.length) {
        await pollMine(settings, viewer, state);
      } else {
        await setState({ ...state, viewer, lastError: setupError("mine") });
      }

      if (settings.review.repos.length) {
        await pollReview(settings, viewer, review);
      } else {
        // Start over: re-adding the same repos later must baseline silently, not report every request since.
        await local.set({
          reviewState: { ...EMPTY_REVIEW_STATE, lastError: setupError("review") },
        });
      }
    });
  }

  async function scheduleAlarm() {
    const { intervalMin } = await getSettings();
    await platform.timer.ensure(ALARM, intervalMin);
  }

  function updateState(mutate: (prs: State["prs"]) => State["prs"]) {
    return serial(async () => {
      const state = await getState();
      await setState({ ...state, prs: mutate(state.prs) });
    });
  }

  function setIgnored(mutate: (ignored: Entries, review: ReviewState) => Entries) {
    return serial(async () => {
      const reviewIgnored = mutate(await getReviewIgnored(), await getReviewState());
      await local.set({ reviewIgnored });
    });
  }

  function ignoreReview(key: string | undefined) {
    const now = new Date().toISOString();
    return setIgnored((ignored, review) => addIgnored(ignored, review, key, now));
  }

  function unignoreReview(key: string | undefined) {
    return setIgnored((ignored) => removeIgnored(ignored, key));
  }

  function setHiddenAuthors(mutate: (hidden: Entries) => Entries) {
    return serial(async () => {
      await local.set({ reviewHiddenAuthors: mutate(await getHiddenAuthors()) });
    });
  }

  function hideAuthor(login: unknown) {
    if (typeof login !== "string" || !login) return Promise.resolve();
    return setHiddenAuthors((hidden) => addHiddenAuthor(hidden, login, new Date().toISOString()));
  }

  function unhideAuthor(login: unknown) {
    if (typeof login !== "string") return Promise.resolve();
    return setHiddenAuthors((hidden) => removeHiddenAuthor(hidden, login));
  }

  async function invalidLink(): Promise<never> {
    await getSettings();
    throw new Error(t("errors.invalidLink"));
  }

  async function openReview(url: unknown, active = true) {
    if (typeof url !== "string" || !url.startsWith("https://github.com/")) return invalidLink();
    await platform.open.url(url, { active });
  }

  async function openClaude(url: unknown) {
    if (typeof url !== "string" || !url.startsWith("claude://")) return invalidLink();
    await platform.open.appLink(url);
  }

  async function openPr(url: string, key: string | undefined, active = true) {
    await platform.open.url(url, { active });
    if (key) await updateState((prs) => markRead(prs, key));
  }


  platform.lifecycle.onInstalled(async () => {
    await scheduleAlarm();
    const { settings } = await local.get("settings");
    if (!settings?.token) await platform.open.settings();
    await poll();
  });

  platform.lifecycle.onStartup(async () => {
    await scheduleAlarm();
    await poll();
  });

  platform.timer.onFire((name) => {
    if (name === ALARM) poll();
  });

  local.onChanged(async (changes) => {
    if (!changes.settings) return;
    const before = withDefaults(changes.settings.oldValue);
    const after = withDefaults(changes.settings.newValue);
    if (tokenChangeResets(changes)) {
      // Another account's PRs must be baselined again, not reported as new.
      await serial(async () => {
        await setState({ ...EMPTY_STATE });
        await local.set({ reviewState: { ...EMPTY_REVIEW_STATE }, reviewIgnored: {} });
      });
    }
    if (before.intervalMin !== after.intervalMin) await scheduleAlarm();
    await poll();
  });

  platform.notifications.onClicked(async (id) => {
    const data = (await session.get(id))[id];
    await platform.notifications.clear(id);
    await session.remove(id);
    if (data) await openPr(data.url, data.key);
  });

  platform.notifications.onClosed((id) => session.remove(id));

  const handle: Background["handle"] = (m) => {
    const msg = m as Message;
    const handlers = {
      refresh: () => poll(),
      open: () => openPr(msg.url as string, msg.key, msg.active !== false),
      markRead: async () => {
        const key = msg.key;
        if (typeof key === "string") await updateState((prs) => markRead(prs, key));
      },
      markAllRead: () => updateState(markAllRead),
      ignore: () => ignoreReview(msg.key),
      unignore: () => unignoreReview(msg.key),
      unignoreAll: async () => {
        await setIgnored(() => ({}));
        await setHiddenAuthors(() => ({}));
      },
      hideAuthor: () => hideAuthor(msg.author),
      unhideAuthor: () => unhideAuthor(msg.author),
      openReview: () => openReview(msg.url, msg.active !== false),
      openClaude: () => openClaude(msg.url),
      openSettings: () => platform.open.settings(tabFromHash(typeof msg.section === "string" ? msg.section : null) ?? undefined),
    };
    const handler = handlers[msg?.type as keyof typeof handlers];
    if (!handler) return undefined;
    return handler().then(
      () => ({ ok: true }),
      (e) => ({ ok: false, error: e.message }),
    );
  };
  platform.messaging.onMessage(handle);

  return { poll, handle };
}

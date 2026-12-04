import { afterEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { mount, type VueWrapper } from "@vue/test-utils";
import ReviewTab from "../../components/popup/ReviewTab.vue";
import { withDefaults } from "../../lib/settings.js";
import type { ReviewView } from "../../lib/review-view.js";
import { hoursAgo, ignoredEntry, pr, settings, showApproved, ui, view } from "../fixtures/review.js";
import { platformStub } from "./platform-stub";
import { setLanguage } from "../../lib/i18n.js";

let wrapper: VueWrapper | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
});

function mountTab(v: ReviewView, s = settings()) {
  const stub = platformStub();
  const actions = { setHidden: vi.fn(async () => {}), setAuthorHidden: vi.fn(async () => {}), unhideAll: vi.fn(async () => {}) };
  const toast = { show: vi.fn() } as any;
  vi.spyOn(window, "close").mockImplementation(() => {});
  wrapper = mount(ReviewTab, { props: { view: v, settings: s, actions, toast }, global: { provide: stub.provide } });
  return { w: wrapper, stub, actions, toast };
}

const texts = (w: VueWrapper, selector: string) => w.findAll(selector).map((el) => el.text());

test("«Ждут автора» rows end line 2 with my last review and «новые коммиты» after repo and author", () => {
  const w = pr({
    number: 42,
    author: "hedgehog",
    myLastReviewAt: hoursAgo(50),
    myLastReviewState: "CHANGES_REQUESTED",
    firstCommitAfterMyReview: hoursAgo(5),
  });
  const { w: tab } = mountTab(view({ waiting: [w] }));
  const section = tab.find('[data-section="waiting"]');
  assert.deepEqual(texts(tab, '[data-section="waiting"] .rv__parts > *'), [
    "r #42",
    "hedgehog",
    "вы просили изменения 2 дня назад",
    "новые коммиты",
  ]);
  assert.equal(section.find(".rv__new").text(), "новые коммиты");
  assert.equal(section.find(".rv__sub, .rv__badges").exists(), false);
  assert.doesNotMatch(section.text(), /ждёт/);

  const { w: quiet } = mountTab(view({ waiting: [pr({ myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" })] }));
  const meta = quiet.find(".rv__meta").text();
  assert.match(meta, /вы комментировали 1 день назад/);
  assert.doesNotMatch(meta, /новые коммиты/);
});

test("the author in a row is a button that hides all their PRs, outside the GitHub link", async () => {
  const { w, actions } = mountTab(view({ queue: [pr({ author: "a&b" })] }));
  const author = w.find("button.author");
  assert.equal(author.attributes("title"), "Скрыть все PR от a&b");
  assert.equal(author.text(), "a&b");
  assert.equal(w.find(".rv__cover").element.children.length, 0, "the link that covers the row holds no controls");
  assert.equal(w.find("a.rv__link").exists(), false);
  await author.trigger("click");
  assert.deepEqual(actions.setAuthorHidden.mock.calls[0], ["a&b", true]);

  const { w: anonymous } = mountTab(view({ queue: [pr({ author: null })] }));
  assert.equal(anonymous.find("button.author").exists(), false);
});

test("hidden authors are listed under «Скрытые» with «Вернуть»", () => {
  const bob = pr({ author: "bob" });
  const { w: one } = mountTab(view({ queue: [bob], hiddenAuthors: { bob: { login: "bob", hiddenAt: hoursAgo(1) } } }));
  const section = one.find('[data-section="hidden"]');
  assert.equal(section.find(".repo__name").text(), "Скрытые");
  assert.equal(section.find(".repo__n").text(), "1");
  assert.deepEqual(texts(one, ".hid .hid__link > *"), ["все PR от", "bob", "1 PR"]);
  assert.deepEqual(texts(one, ".hid button"), ["Вернуть"]);
  assert.match(section.find(".section__hint").text(), /пока вы их не вернёте/);
  assert.doesNotMatch(section.find(".section__hint").text(), /вернутся сами/);
  assert.equal(section.find(".section__hint button").exists(), false, "no «Вернуть все» for one entry");

  const h = pr();
  const ignored = { [h.key]: ignoredEntry(h, hoursAgo(2)) };
  const { w: both } = mountTab(view({ queue: [h], ignored, hiddenAuthors: { carol: { login: "carol", hiddenAt: hoursAgo(1) } } }));
  assert.equal(both.find('[data-section="hidden"] .repo__n').text(), "2");
  const rows = both.findAll(".hid");
  assert.deepEqual(texts(both, ".hid .hid__title"), ["carol", h.title], "authors come first");
  assert.equal(rows[0]?.find(".hid__n").text(), "нет открытых PR");
  assert.match(both.find(".section__hint").text(), /PR вернутся сами/);
  assert.equal(both.find(".section__hint button").text(), "Вернуть все");
});

test("a row names the repo without the owner when every PR comes from one owner", () => {
  const { w } = mountTab(view({ queue: [pr({ number: 5 })] }));
  const ref = w.find(".rv__parts > .trunc");
  assert.equal(ref.attributes("title"), "o/r");
  assert.equal(ref.text(), "r #5");

  const { w: mixed } = mountTab(view({ queue: [pr({ number: 5 }), pr({ repo: "acme/r", number: 6 })] }));
  assert.deepEqual(texts(mixed, ".rv__parts > .trunc").sort(), ["acme/r #6", "o/r #5"]);
});

test("a queue row is two lines: title with the right side, then repo, author and the wait", () => {
  const busy = pr({
    reviewedByOthers: false,
    approvedBy: ["bob"],
    threads: { resolved: 1, unresolved: 2, unanswered: 1, answered: 1 },
  });
  const { w } = mountTab(view({ queue: [busy], s: settings({ review: { repos: ["o/r"], approvals: { "o/r": 2 } } }) }));
  assert.equal(w.find(".rv__badges, .rv__sub, .rv__reason").exists(), false);
  assert.doesNotMatch(w.text(), /никто не смотрел|с ответом|1\/3/);
  const head = w.find(".rv__head").element;
  assert.deepEqual(
    [...head.children].map((el) => el.className),
    ["rv__title", "row-anchor", "rv__side"],
  );
  const meta = w.find(".rv__meta");
  assert.match(meta.text(), /r #\d+/);
  assert.match(meta.text(), /alice/);
  assert.match(meta.text(), /ждёт 10 ч/);
  assert.equal(meta.find(".rv__side").exists(), false);
  assert.doesNotMatch(meta.text(), /ре-ревью/);
});

test("line 2 says «ре-ревью» before the wait only for a re-review", () => {
  const again = pr({ myLastReviewAt: hoursAgo(50), firstCommitAfterMyReview: hoursAgo(20) });
  const { w } = mountTab(view({ queue: [again] }));
  const tip = w.find(".rv__meta .rv__tip");
  assert.equal(tip.text(), "ре-ревью");
  const next = tip.element.nextElementSibling as HTMLElement;
  assert.ok(next.classList.contains("wait"));
  assert.equal(next.textContent, "ждёт 20 ч");

  const { w: first } = mountTab(view({ queue: [pr()] }));
  assert.equal(first.find(".rv__tip").exists(), false);
  assert.doesNotMatch(first.find(".rv__meta").text(), /ре-ревью/);
});

test("«ре-ревью» tells when the review was asked again and when you last reviewed", () => {
  const asked = pr({ myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(3) });
  const { w } = mountTab(view({ queue: [asked] }));
  assert.equal(w.find(".rv__tip").attributes("title"), "Перезапросили 3 ч назад · ваше прошлое ревью 2 дня назад");

  const pushed = pr({ myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(60), firstCommitAfterMyReview: hoursAgo(20) });
  const { w: w2 } = mountTab(view({ queue: [pushed] }));
  assert.equal(w2.find(".rv__tip").attributes("title"), "Новые коммиты после вашего ревью: 20 ч назад · ваше прошлое ревью 2 дня назад");
});

test("queue rows carry no reason line under any sort", () => {
  const queue = [pr({ additions: 1, deletions: 1, reviewedByOthers: false }), pr({ reviewDecision: "APPROVED" }), pr()];
  for (const sort of ["need", "oldest"]) {
    const { w } = mountTab(view({ queue, s: showApproved, u: ui({ sort }) }));
    assert.equal(w.find(".rv__reason").exists(), false, sort);
    assert.doesNotMatch(w.text(), /[↑↓]/, sort);
  }
});

test("rows show GitHub data as text and carry size, wait and the hover actions", () => {
  const p = pr({
    title: "<img src=x onerror=alert(1)>",
    author: "a&b",
    additions: 3,
    deletions: 2,
    changedFiles: 1,
    requestedAt: hoursAgo(130),
  });
  const { w } = mountTab(view({ queue: [p] }));
  assert.equal(w.find("img").exists(), false);
  assert.equal(w.find(".rv__title").text(), "<img src=x onerror=alert(1)>");
  assert.equal(w.find(".rv__cover").attributes("aria-label"), "<img src=x onerror=alert(1)>");
  assert.equal(w.find(".author .trunc").text(), "a&b");
  const size = w.find(".size");
  assert.equal(size.attributes("title"), "+3 −2, 1 файл");
  assert.equal(size.text(), "XS");
  const wait = w.find(".wait");
  assert.ok(wait.classes("wait--late"));
  assert.equal(wait.text(), "ждёт 5 д");
  const actions = w.findAll(".row-actions .act");
  assert.deepEqual(
    actions.map((a) => [a.attributes("title"), a.attributes("aria-label")]),
    [
      ["Скопировать ссылку", `Скопировать ссылку на #${p.number}`],
      ["Открыть в Claude", `Открыть #${p.number} в Claude`],
      ["Скрыть", `Скрыть #${p.number}`],
    ],
  );
});

test("under «need» dividers open «Хватает апрувов» and «Запрошены изменения» with their counts", () => {
  const mine = pr();
  const ok1 = pr({ approvedBy: ["bob"] });
  const ok2 = pr({ reviewDecision: "APPROVED" });
  const blocked = pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const both = pr({ approvedBy: ["bob"], changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const { w } = mountTab(view({ queue: [blocked, ok1, both, mine, ok2], s: showApproved }));
  const dividers = w.findAll(".divider");
  assert.equal(dividers.length, 2);
  const [approved, changes] = dividers.map((d) => ({
    label: d.element.firstChild?.textContent?.trim(),
    n: d.find(".divider__n").text(),
    title: d.attributes("title"),
  }));
  assert.deepEqual(approved, { label: "Хватает апрувов", n: "2", title: undefined });
  assert.deepEqual(changes, { label: "Запрошены изменения", n: "2", title: "Кто-то попросил изменения, автор ещё не ответил" });

  const order = w.findAll(".queue > li").map((li) => li.attributes("data-key") ?? li.element.firstChild?.textContent?.trim());
  const at = (x: string) => order.indexOf(x);
  assert.ok(at(mine.key) < at("Хватает апрувов"));
  assert.ok(at("Хватает апрувов") < Math.min(at(ok1.key), at(ok2.key)));
  assert.ok(Math.max(at(ok1.key), at(ok2.key)) < at("Запрошены изменения"));
  assert.ok(at("Запрошены изменения") < Math.min(at(blocked.key), at(both.key)));
  assert.doesNotMatch(w.text(), /Ход не за вами/);
});

test("without showApproved only the «Запрошены изменения» divider is left", () => {
  const blocked = pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const { w } = mountTab(view({ queue: [pr(), pr({ approvedBy: ["bob"] }), blocked] }));
  assert.doesNotMatch(w.text(), /Хватает апрувов/);
  const dividers = w.findAll(".divider");
  assert.equal(dividers.length, 1);
  assert.match(dividers[0]!.text(), /^Запрошены изменения/);
  assert.equal(dividers[0]!.find(".divider__n").text(), "1");
});

test("other sorts show no dividers", () => {
  const queue = [pr(), pr({ reviewDecision: "APPROVED" }), pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true })];
  for (const sort of ["oldest", "newest", "unreviewed", "smallest"]) {
    const { w } = mountTab(view({ queue, s: showApproved, u: ui({ sort }) }));
    assert.equal(w.find(".divider").exists(), false, sort);
  }
});

test("empty states use the spec texts", async () => {
  const { w: noRepos, stub } = mountTab(view({ s: withDefaults({ token: "t" }) }));
  assert.equal(noRepos.find(".empty p").text(), "Выберите репозитории для ревью в настройках");
  const button = noRepos.find(".empty button");
  assert.equal(button.text(), "Открыть настройки");
  await button.trigger("click");
  assert.deepEqual(stub.sent.at(-1), { type: "openSettings", section: "review" }, "missing review repos open Review");
  assert.equal(vi.mocked(window.close).mock.calls.length, 1);

  const { w: noToken } = mountTab(view({ s: withDefaults({ review: { repos: ["o/r"] } }) }));
  assert.equal(noToken.find(".empty p").text(), "Добавьте токен GitHub в настройках.");

  const { w: loading } = mountTab(view({ state: { lastCheck: null } }));
  assert.equal(loading.find(".empty").text(), "Загружаю…");

  const { w: done } = mountTab(view());
  assert.equal(done.find(".empty--done").text(), "Нет PR, где ждут вашего ревью");
  assert.ok(done.find(".empty--done svg.icon").exists());

  const { w: all } = mountTab(view({ queue: [pr()], u: ui({ filter: "rerequest" }) }));
  assert.equal(all.find("[data-filter]").exists(), false);
  assert.doesNotMatch(all.text(), /Показать все|Нет PR на/);

  const { w: error } = mountTab(view({ state: { lastCheck: null, lastError: { kind: "auth", message: "x" } } }));
  assert.equal(error.text(), "");
  assert.equal(error.find("li, .empty").exists(), false);
});

test("sections show counts, keep their open state and offer «Вернуть»", () => {
  const w = pr({ myLastReviewAt: hoursAgo(30), myLastReviewState: "CHANGES_REQUESTED" });
  const h1 = pr();
  const h2 = pr();
  const ignored = { [h1.key]: ignoredEntry(h1, hoursAgo(1)), [h2.key]: ignoredEntry(h2, hoursAgo(2)) };
  const { w: closed } = mountTab(view({ queue: [h1, h2], waiting: [w], ignored }));
  const waiting = closed.find('[data-section="waiting"]');
  const hidden = closed.find('[data-section="hidden"]');
  assert.equal((waiting.element as HTMLDetailsElement).open, false);
  assert.equal((hidden.element as HTMLDetailsElement).open, false);
  assert.equal(waiting.find(".repo__name").text(), "Ждут автора");
  assert.equal(waiting.find(".repo__n").text(), "1");
  assert.equal(waiting.find(".section__hint").text(), "Вы уже ревьюили, сейчас ход за автором.");
  assert.equal(hidden.find(".repo__n").text(), "2");
  assert.match(waiting.text(), /вы просили изменения 1 день назад/);
  assert.deepEqual(texts(closed, ".hid .text-button"), ["Вернуть", "Вернуть"]);
  assert.equal(hidden.find(".section__hint .text-button").text(), "Вернуть все");
  assert.equal(closed.find(".empty--done").text(), "Нет PR, где ждут вашего ревью");

  const { w: open } = mountTab(view({ waiting: [w], ignored, u: ui({ openSections: new Set(["hidden"]) }) }));
  assert.equal((open.find('[data-section="hidden"]').element as HTMLDetailsElement).open, true);
  assert.equal((open.find('[data-section="waiting"]').element as HTMLDetailsElement).open, false);
});

test("no sections are rendered when they would be empty", () => {
  const { w } = mountTab(view({ queue: [pr()] }));
  assert.equal(w.find("[data-section]").exists(), false);
});

test("hidden PRs link to GitHub and «Вернуть» returns them", async () => {
  const h = pr({ number: 77 });
  const { w, actions, stub } = mountTab(view({ ignored: { [h.key]: ignoredEntry(h, hoursAgo(1)) } }));
  const link = w.find("a.hid__link");
  assert.equal(link.attributes("href"), h.url);
  assert.equal(link.find(".hid__ref").text(), "r #77");
  assert.equal(link.find(".hid__title").text(), h.title);
  await link.trigger("click", { ctrlKey: true });
  assert.deepEqual(stub.sent.at(-1), { type: "openReview", url: h.url, active: false });
  await w.find(".hid .text-button").trigger("click");
  assert.deepEqual(actions.setHidden.mock.calls[0], [h.key, false]);
});

test("in English, rows, tooltips and empty states read in English", () => {
  setLanguage("en");
  const p = pr({ number: 7, author: "bob", additions: 3, deletions: 2, changedFiles: 1, requestedAt: hoursAgo(130) });
  const { w } = mountTab(view({ queue: [p] }));
  assert.equal(w.find("button.author").attributes("title"), "Hide all PRs by bob");
  assert.equal(w.find(".rv__cover").attributes("title"), "Open on GitHub");
  assert.equal(w.find(".size").attributes("title"), "+3 −2, 1 file");
  assert.equal(w.find(".wait").text(), "waiting 5d");
  assert.equal(w.find(".wait").attributes("title"), "Waiting for your review");
  assert.deepEqual(
    w.findAll(".row-actions .act").map((a) => [a.attributes("title"), a.attributes("aria-label")]),
    [
      ["Copy link", "Copy link to #7"],
      ["Open in Claude", "Open #7 in Claude"],
      ["Hide", "Hide #7"],
    ],
  );

  const { w: noRepos } = mountTab(view({ s: withDefaults({ token: "t" }) }));
  assert.equal(noRepos.find(".empty p").text(), "Choose repositories to review in the settings");
  assert.equal(noRepos.find(".empty button").text(), "Open settings");
  const { w: done } = mountTab(view());
  assert.equal(done.find(".empty--done").text(), "No PRs are waiting for your review");
});

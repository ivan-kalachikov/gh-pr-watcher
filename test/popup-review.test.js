import { test } from "node:test";
import assert from "node:assert/strict";
import { withDefaults } from "../lib/settings.js";
import {
  esc,
  readReviewUi,
  saveReviewUi,
  effectiveIgnored,
  effectiveHiddenAuthors,
  reviewTabCount,
  claudeLinkFor,
  ownClaudeLink,
  reviewStatusSource,
  reviewView,
  sideHtml,
  reviewListHtml,
  sortPickerHtml,
  SORTS,
} from "../popup-review.js";

const NOW = Date.parse("2026-11-12T12:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3600 * 1000).toISOString();

let seq = 0;
function pr(o = {}) {
  seq++;
  const repo = o.repo ?? "o/r";
  const number = o.number ?? seq;
  return {
    key: `${repo}#${number}`,
    id: `PR_${seq}`,
    repo,
    number,
    title: `PR ${seq}`,
    url: `https://github.com/${repo}/pull/${number}`,
    author: "alice",
    createdAt: hoursAgo(100),
    updatedAt: hoursAgo(1),
    isDraft: false,
    reviewDecision: null,
    additions: 50,
    deletions: 50,
    changedFiles: 3,
    ci: null,
    requestedAt: hoursAgo(10),
    myLastReviewAt: null,
    myLastReviewState: null,
    firstCommitAfterMyReview: null,
    approvedBy: [],
    changesRequestedBy: [],
    changesPendingAuthor: false,
    reviewedByOthers: true,
    threads: { resolved: 0, unresolved: 0, unanswered: 0, answered: 0 },
    ...o,
  };
}

const byKey = (...prs) => Object.fromEntries(prs.map((p) => [p.key, p]));
const settings = (o = {}) => withDefaults({ token: "t", review: { repos: ["o/r"] }, ...o });
const showApproved = settings({ review: { repos: ["o/r"], showApproved: true } });
const ui = (o = {}) => ({ sort: "need", openSections: new Set(), overrides: new Map(), ...o });
const view = ({ queue = [], waiting = [], ignored = {}, hiddenAuthors = {}, s = settings(), u = ui(), state = {} } = {}) =>
  reviewView({
    settings: s,
    reviewState: { queue: byKey(...queue), waiting: byKey(...waiting), lastCheck: hoursAgo(0), ...state },
    ignored,
    hiddenAuthors,
    ui: u,
    now: NOW,
  });

function memoryStorage(init = {}) {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

test("esc escapes HTML specials", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(esc(null), "");
});

test("readReviewUi falls back to defaults for missing, invalid or unreadable values", () => {
  const d = readReviewUi(memoryStorage());
  assert.deepEqual(Object.keys(d).sort(), ["openSections", "sort"]);
  assert.equal(d.sort, "need");
  assert.deepEqual([...d.openSections], []);

  const bad = readReviewUi(memoryStorage({ reviewFilter: "rerequest", reviewSort: "y", reviewSections: "{oops" }));
  assert.equal("filter" in bad, false);
  assert.equal(bad.sort, "need");
  assert.deepEqual([...bad.openSections], []);

  const throwing = { getItem: () => { throw new Error("denied"); } };
  assert.equal(readReviewUi(throwing).sort, "need");
  assert.equal(readReviewUi(undefined).sort, "need");
});

test("saveReviewUi round-trips through readReviewUi and survives a throwing storage", () => {
  const storage = memoryStorage();
  saveReviewUi({ sort: "smallest", openSections: new Set(["hidden"]) }, storage);
  assert.deepEqual(Object.keys(storage.data).sort(), ["reviewSections", "reviewSort"]);
  const back = readReviewUi(storage);
  assert.equal(back.sort, "smallest");
  assert.deepEqual([...back.openSections], ["hidden"]);

  const unknown = readReviewUi(memoryStorage({ reviewSections: JSON.stringify(["hidden", "bogus"]) }));
  assert.deepEqual([...unknown.openSections], ["hidden"]);

  assert.doesNotThrow(() =>
    saveReviewUi(ui(), { setItem: () => { throw new Error("quota"); } }),
  );
});

test("effectiveIgnored applies pending hides and un-hides", () => {
  const a = pr();
  const b = pr();
  const stored = { [b.key]: { ignoredAt: hoursAgo(1), title: b.title, url: b.url, repo: b.repo, number: b.number } };
  const out = effectiveIgnored(stored, new Map([[a.key, true], [b.key, false]]), { queue: byKey(a, b), waiting: {} });
  assert.deepEqual(Object.keys(out), [a.key]);
  assert.equal(out[a.key].title, a.title);
  assert.equal(out[a.key].ignoredAt, null);
  // An override for a PR that is gone is ignored.
  assert.deepEqual(effectiveIgnored({}, new Map([["x#1", true]]), { queue: {}, waiting: {} }), {});
});

test("approved PRs are left out of the queue and the tab count unless showApproved is on", () => {
  const ok = pr({ reviewDecision: "APPROVED" });
  const open = pr();
  const hiddenView = view({ queue: [ok, open] });
  assert.deepEqual(hiddenView.items.map((i) => i.pr.key), [open.key]);
  assert.equal(reviewTabCount({ queue: byKey(ok, open) }, {}, settings()), 1);

  assert.equal(view({ queue: [ok, open], s: showApproved }).items.length, 2);
  assert.equal(reviewTabCount({ queue: byKey(ok, open) }, {}, showApproved), 2);
});

test("one approval is enough where the repo has no rule, unless the repo asks for more", () => {
  const one = pr({ approvedBy: ["bob"] });
  const open = pr();
  assert.deepEqual(view({ queue: [one, open] }).items.map((i) => i.pr.key), [open.key]);
  assert.equal(reviewTabCount({ queue: byKey(one, open) }, {}, settings()), 1);
  const two = settings({ review: { repos: ["o/r"], approvals: { "O/R": 2 } } });
  assert.equal(view({ queue: [one, open], s: two }).items.length, 2);
  assert.equal(reviewTabCount({ queue: byKey(one, open) }, {}, two), 2);
});

test("reviewTabCount counts queued PRs that are not hidden", () => {
  const a = pr();
  const b = pr();
  assert.equal(reviewTabCount({ queue: byKey(a, b) }, {}), 2);
  assert.equal(reviewTabCount({ queue: byKey(a, b) }, { [a.key]: {} }), 1);
  assert.equal(reviewTabCount(undefined, {}), 0);
});

test("claudeLinkFor uses the review or own prompt and the repo folder", () => {
  const s = settings({
    claude: { reviewPrompt: "R {url}", ownPrompt: "O {number}", folders: { "O/R": "/src/r" } },
  });
  const p = pr({ number: 7 });
  assert.equal(
    claudeLinkFor(s, p),
    `claude://code/new?q=${encodeURIComponent(`R ${p.url}`)}&folder=${encodeURIComponent("/src/r")}`,
  );
  assert.equal(claudeLinkFor(s, p, "own"), `claude://code/new?q=${encodeURIComponent("O 7")}&folder=%2Fsrc%2Fr`);
  assert.equal(claudeLinkFor(settings(), pr({ repo: "x/y" })).includes("folder="), false);
});

test("claudeLinkFor uses the re-review prompt for PRs I already reviewed", () => {
  const s = settings({ claude: { reviewPrompt: "R {url}", rereviewPrompt: "RR {number}" } });
  const again = pr({ number: 9, myLastReviewAt: "2026-11-01T00:00:00Z", myLastReviewState: "CHANGES_REQUESTED" });
  assert.equal(claudeLinkFor(s, again), `claude://code/new?q=${encodeURIComponent("RR 9")}`);
  assert.equal(claudeLinkFor(s, pr({ number: 9 })), `claude://code/new?q=${encodeURIComponent(`R ${pr({ number: 9 }).url}`)}`);
});

test("ownClaudeLink fills {author} with the viewer", () => {
  const s = settings({ claude: { ownPrompt: "{author}: {url}" } });
  const mine = { key: "o/r#3", repo: "o/r", number: 3, title: "T", url: "https://github.com/o/r/pull/3" };
  assert.equal(ownClaudeLink(s, mine, "ivan"), `claude://code/new?q=${encodeURIComponent(`ivan: ${mine.url}`)}`);
  assert.equal(ownClaudeLink(s, mine, null), `claude://code/new?q=${encodeURIComponent(`: ${mine.url}`)}`);
});

test("reviewStatusSource keeps the status bar neutral while the empty state explains the setup", () => {
  const setup = { lastError: { kind: "setup", message: "Выберите репозитории для ревью в настройках" }, lastCheck: null };
  assert.equal(reviewStatusSource(withDefaults({ token: "t" }), setup).lastError, null);
  assert.equal(reviewStatusSource(withDefaults({ review: { repos: ["o/r"] } }), setup).lastError, null);
  const auth = { lastError: { kind: "auth", message: "Токен отклонён" } };
  assert.deepEqual(reviewStatusSource(settings(), auth).lastError, auth.lastError);
});

const line2 = (html) => html.match(/class="rv__meta">([\s\S]*?)<\/div>/)?.[1] ?? "";

test("«Ждут автора» rows end line 2 with my last review and «новые коммиты» after repo and author", () => {
  const w = pr({
    number: 42,
    author: "hedgehog",
    myLastReviewAt: hoursAgo(50),
    myLastReviewState: "CHANGES_REQUESTED",
    firstCommitAfterMyReview: hoursAgo(5),
  });
  const html = reviewListHtml(view({ waiting: [w] }));
  const meta = line2(html);
  const order = ["r #42", "hedgehog", "вы просили изменения 2 дня назад", "новые коммиты"];
  let at = -1;
  for (const part of order) {
    const i = meta.indexOf(part);
    assert.ok(i > at, `${part} should come after the previous part of line 2`);
    at = i;
  }
  assert.doesNotMatch(html, /rv__sub|rv__badges/);
  assert.doesNotMatch(html, /ждёт/);

  const quiet = line2(reviewListHtml(view({ waiting: [pr({ myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" })] })));
  assert.match(quiet, /вы комментировали 1 день назад/);
  assert.doesNotMatch(quiet, /новые коммиты/);
});

test("reviewView reports setup and loading states", () => {
  assert.equal(view({ s: withDefaults({ review: { repos: ["o/r"] } }) }).status, "no-token");
  assert.equal(view({ s: withDefaults({ token: "t" }) }).status, "no-repos");
  assert.equal(view({ state: { lastCheck: null } }).status, "loading");
  assert.equal(view({ state: { lastCheck: null, lastError: { kind: "api", message: "x" } } }).status, "error");
  assert.equal(view().status, "ready");
});

test("hidden PRs leave the queue and «Ждут автора» and show up only under «Скрытые»", () => {
  const q = pr();
  const w = pr({ myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" });
  const keep = pr();
  const ignored = {
    [q.key]: { ignoredAt: hoursAgo(2), title: q.title, url: q.url, repo: q.repo, number: q.number },
    [w.key]: { ignoredAt: hoursAgo(1), title: w.title, url: w.url, repo: w.repo, number: w.number },
  };
  const v = view({ queue: [q, keep], waiting: [w], ignored });
  assert.deepEqual(v.items.map((i) => i.pr.key), [keep.key]);
  assert.equal(v.waiting.length, 0);
  assert.deepEqual(v.hidden.map((h) => h.key), [w.key, q.key]); // newest hide first
});

test("PRs of a hidden author leave the queue, «Ждут автора» and the tab count", () => {
  const bob1 = pr({ author: "Bob" });
  const bob2 = pr({ author: "bob", myLastReviewAt: hoursAgo(30), myLastReviewState: "COMMENTED" });
  const keep = pr();
  const hiddenAuthors = { bob: { login: "Bob", hiddenAt: hoursAgo(1) } };
  const v = view({ queue: [bob1, keep], waiting: [bob2], hiddenAuthors });
  assert.deepEqual(v.items.map((i) => i.pr.key), [keep.key]);
  assert.equal(v.waiting.length, 0);
  assert.deepEqual(v.hiddenAuthors, [{ key: "bob", login: "Bob", hiddenAt: hoursAgo(1), count: 2 }]);
  assert.equal(reviewTabCount({ queue: byKey(bob1, keep) }, {}, settings(), hiddenAuthors), 1);
});

test("effectiveHiddenAuthors applies pending hides and un-hides", () => {
  const stored = { bob: { login: "bob", hiddenAt: hoursAgo(1) } };
  const overrides = new Map([
    ["carol", { hidden: true, login: "Carol" }],
    ["bob", { hidden: false, login: "bob" }],
  ]);
  assert.deepEqual(effectiveHiddenAuthors(stored, overrides), { carol: { login: "Carol", hiddenAt: null } });
  assert.deepEqual(effectiveHiddenAuthors(undefined, undefined), {});
});

test("the author in a row is a button that hides all their PRs, outside the GitHub link", () => {
  const html = reviewListHtml(view({ queue: [pr({ author: "a&b" })] }));
  assert.match(html, /data-action="hide-author" data-author="a&amp;b"/);
  assert.match(html, /title="Скрыть все PR от a&amp;b"/);
  assert.match(html, /<a class="rv__cover"[^>]*><\/a>/, "the link that covers the row holds no controls");
  assert.doesNotMatch(html, /<a class="rv__link"/);
  assert.doesNotMatch(reviewListHtml(view({ queue: [pr({ author: null })] })), /hide-author/);
});

test("hidden authors are listed under «Скрытые» with «Вернуть»", () => {
  const bob = pr({ author: "bob" });
  const one = reviewListHtml(view({ queue: [bob], hiddenAuthors: { bob: { login: "bob", hiddenAt: hoursAgo(1) } } }));
  assert.match(one, /Скрытые<\/span>[\s\S]*?class="repo__n">1</);
  assert.match(one, /data-action="unhide-author" data-author="bob"/);
  assert.match(one, /bob<\/span><span class="hid__n">1 PR</);
  assert.match(one, /пока вы их не вернёте/);
  assert.doesNotMatch(one, /вернутся сами/);
  assert.doesNotMatch(one, /unhide-all/);

  const h = pr();
  const ignored = { [h.key]: { ignoredAt: hoursAgo(2), title: h.title, url: h.url, repo: h.repo, number: h.number } };
  const both = reviewListHtml(
    view({ queue: [h], ignored, hiddenAuthors: { carol: { login: "carol", hiddenAt: hoursAgo(1) } } }),
  );
  assert.match(both, /Скрытые<\/span>[\s\S]*?class="repo__n">2</);
  assert.match(both, /carol<\/span><span class="hid__n">нет открытых PR</);
  assert.match(both, /PR вернутся сами/);
  assert.match(both, /data-action="unhide-all"/);
  assert.ok(both.indexOf('data-author="carol"') < both.indexOf(`data-key="${h.key}"`), "authors come first");
});

test("reviewView lists first reviews and re-reviews together", () => {
  const first = pr();
  const again = pr({ myLastReviewAt: hoursAgo(50), firstCommitAfterMyReview: hoursAgo(20) });
  const v = view({ queue: [first, again], u: ui({ filter: "rerequest" }) });
  assert.deepEqual(new Set(v.items.map((i) => i.pr.key)), new Set([first.key, again.key]));
  assert.equal("filter" in v, false);
  assert.equal("counts" in v, false);
});

test("«Ждут автора» lists PRs with new commits first", () => {
  const old = pr({ myLastReviewAt: hoursAgo(40), updatedAt: hoursAgo(1) });
  const pushed = pr({ myLastReviewAt: hoursAgo(40), firstCommitAfterMyReview: hoursAgo(5), updatedAt: hoursAgo(5) });
  const v = view({ waiting: [old, pushed] });
  assert.deepEqual(v.waiting.map((p) => p.key), [pushed.key, old.key]);
});

test("owners are shown only when PRs come from more than one owner", () => {
  assert.equal(view({ queue: [pr(), pr()] }).showOwner, false);
  assert.equal(view({ queue: [pr(), pr({ repo: "acme/r" })] }).showOwner, true);
  const html = reviewListHtml(view({ queue: [pr({ number: 5 })] }));
  assert.match(html, /title="o\/r">r #5</);
});

test("the right side holds only the size letter when nothing else is going on", () => {
  const html = sideHtml(pr({ additions: 300, deletions: 50, changedFiles: 4 }));
  assert.match(html, /^<span class="rv__side">/);
  assert.match(html, /<span class="size" title="\+300 −50, 4 файла">M<\/span>/);
  assert.doesNotMatch(html, /class="st |rv__threads|pill/);
});

test("the right side shows ✕ over ✓, with the logins in the tooltip", () => {
  const both = sideHtml(pr({ approvedBy: ["bob", "carol"], changesRequestedBy: ["dave"] }));
  assert.match(both, /<span class="st st--red" title="Просят изменения: dave">/);
  assert.doesNotMatch(both, /Апрув|st--green/);

  const approved = sideHtml(pr({ approvedBy: ["bob", "carol"] }));
  assert.match(approved, /<span class="st st--green" title="Апрув: bob, carol">/);
  assert.doesNotMatch(approved, /st--red/);

  assert.match(sideHtml(pr({ approvedBy: ['x"><b>'] })), /Апрув: x&quot;&gt;&lt;b&gt;/);
});

test("the right side counts threads only while some wait for the author", () => {
  const waiting = sideHtml(pr({ threads: { resolved: 2, unresolved: 3, unanswered: 1, answered: 2 } }));
  assert.match(waiting, /<span class="rv__threads" title="Треды: решено 2 из 5, без ответа автора 1">[\s\S]*?1<\/span>/);
  assert.doesNotMatch(waiting, /с ответом|2\/5/);

  for (const threads of [{ resolved: 2, unresolved: 2, unanswered: 0, answered: 2 }, { resolved: 4, unresolved: 0, unanswered: 0, answered: 0 }, undefined]) {
    assert.doesNotMatch(sideHtml(pr({ threads })), /rv__threads|Треды/);
  }
});

test("the right side shows a CI dot only for red and yellow CI", () => {
  const dot = { FAILURE: ["red", "CI упал"], ERROR: ["red", "CI: ошибка"], PENDING: ["yellow", "CI выполняется"], EXPECTED: ["yellow", "CI ожидает запуска"] };
  for (const [ci, [color, title]] of Object.entries(dot)) {
    assert.match(sideHtml(pr({ ci })), new RegExp(`class="st st--${color}" title="${title}"`), ci);
  }
  for (const ci of ["SUCCESS", null, "WHATEVER"]) {
    assert.doesNotMatch(sideHtml(pr({ ci })), /class="st /, String(ci));
  }
});

test("the right side keeps size, review state, threads and CI in that order", () => {
  const html = sideHtml(
    pr({ additions: 900, deletions: 200, changesRequestedBy: ["dave"], threads: { resolved: 0, unresolved: 2, unanswered: 2, answered: 0 }, ci: "FAILURE" }),
  );
  const order = [">XL<", "Просят изменения", "rv__threads", "CI упал"];
  let at = -1;
  for (const part of order) {
    const i = html.indexOf(part);
    assert.ok(i > at, `${part} should come after the previous item`);
    at = i;
  }
});

test("a queue row is two lines: title with the right side, then repo, author and the wait", () => {
  const busy = pr({
    reviewedByOthers: false,
    approvedBy: ["bob"],
    threads: { resolved: 1, unresolved: 2, unanswered: 1, answered: 1 },
  });
  const html = reviewListHtml(view({ queue: [busy], s: settings({ review: { repos: ["o/r"], approvals: { "o/r": 2 } } }) }));
  assert.doesNotMatch(html, /rv__badges|rv__sub|rv__reason/);
  assert.doesNotMatch(html, /никто не смотрел|с ответом|1\/3/);
  assert.match(html, /<span class="rv__head"><span class="rv__title">[^<]*<\/span><span class="rv__side">/);
  const meta = line2(html);
  assert.match(meta, /r #\d+/);
  assert.match(meta, /alice/);
  assert.match(meta, /ждёт 10 ч/);
  assert.doesNotMatch(meta, /rv__side|ре-ревью/);
});

test("line 2 says «ре-ревью» before the wait only for a re-review", () => {
  const again = pr({ myLastReviewAt: hoursAgo(50), firstCommitAfterMyReview: hoursAgo(20) });
  const meta = line2(reviewListHtml(view({ queue: [again] })));
  assert.match(meta, /<span class="rv__tip"[^>]*>ре-ревью<\/span><span class="wait[^"]*"[^>]*>ждёт 20 ч</);
  assert.doesNotMatch(line2(reviewListHtml(view({ queue: [pr()] }))), /ре-ревью/);
});

test("«ре-ревью» tells when the review was asked again and when you last reviewed", () => {
  const asked = pr({ myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(3) });
  assert.match(
    line2(reviewListHtml(view({ queue: [asked] }))),
    /<span class="rv__tip" title="Перезапросили 3 ч назад · ваше прошлое ревью 2 дня назад">ре-ревью<\/span>/,
  );
  const pushed = pr({ myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(60), firstCommitAfterMyReview: hoursAgo(20) });
  assert.match(
    line2(reviewListHtml(view({ queue: [pushed] }))),
    /title="Новые коммиты после вашего ревью: 20 ч назад · ваше прошлое ревью 2 дня назад"/,
  );
});

test("queue rows carry no reason line under any sort", () => {
  const queue = [pr({ additions: 1, deletions: 1, reviewedByOthers: false }), pr({ reviewDecision: "APPROVED" }), pr()];
  for (const sort of ["need", "oldest"]) {
    const html = reviewListHtml(view({ queue, s: showApproved, u: ui({ sort }) }));
    assert.doesNotMatch(html, /rv__reason|[↑↓]/, sort);
  }
});

test("rows escape GitHub data and carry size and wait", () => {
  const p = pr({
    title: "<img src=x onerror=alert(1)>",
    author: "a&b",
    additions: 3,
    deletions: 2,
    changedFiles: 1,
    requestedAt: hoursAgo(130),
  });
  const html = reviewListHtml(view({ queue: [p] }));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /a&amp;b/);
  assert.match(html, /class="size" title="\+3 −2, 1 файл">XS</);
  assert.match(html, /class="wait wait--late"[^>]*>ждёт 5 д/);
  assert.match(html, /data-action="claude"/);
  assert.match(html, /data-action="hide"/);
});

test("under «need» dividers open «Хватает апрувов» and «Запрошены изменения» with their counts", () => {
  const mine = pr();
  const ok1 = pr({ approvedBy: ["bob"] });
  const ok2 = pr({ reviewDecision: "APPROVED" });
  const blocked = pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const both = pr({ approvedBy: ["bob"], changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const html = reviewListHtml(view({ queue: [blocked, ok1, both, mine, ok2], s: showApproved }));
  const row = (p) => html.indexOf(`data-key="${p.key}"`);
  const approved = html.indexOf(">Хватает апрувов<");
  const changes = html.indexOf(">Запрошены изменения<");
  assert.match(html, /<li class="divider">Хватает апрувов<span class="divider__n">2<\/span><\/li>/);
  assert.match(
    html,
    /<li class="divider" title="Кто-то попросил изменения, автор ещё не ответил">Запрошены изменения<span class="divider__n">2<\/span><\/li>/,
  );
  assert.equal((html.match(/class="divider"/g) ?? []).length, 2);
  assert.ok(row(mine) < approved);
  assert.ok(approved < Math.min(row(ok1), row(ok2)));
  assert.ok(Math.max(row(ok1), row(ok2)) < changes);
  assert.ok(changes < Math.min(row(blocked), row(both)));
  assert.doesNotMatch(html, /Ход не за вами/);
});

test("without showApproved only the «Запрошены изменения» divider is left", () => {
  const blocked = pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true });
  const html = reviewListHtml(view({ queue: [pr(), pr({ approvedBy: ["bob"] }), blocked] }));
  assert.doesNotMatch(html, /Хватает апрувов/);
  assert.match(html, /Запрошены изменения<span class="divider__n">1</);
});

test("other sorts show no dividers", () => {
  const queue = [pr(), pr({ reviewDecision: "APPROVED" }), pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true })];
  for (const sort of ["oldest", "newest", "unreviewed", "smallest"]) {
    assert.doesNotMatch(reviewListHtml(view({ queue, s: showApproved, u: ui({ sort }) })), /class="divider"/, sort);
  }
});

test("empty states use the spec texts", () => {
  assert.match(reviewListHtml(view({ s: withDefaults({ token: "t" }) })), /Выберите репозитории для ревью в настройках/);
  assert.match(reviewListHtml(view({ s: withDefaults({ token: "t" }) })), /data-open-options/);
  assert.match(reviewListHtml(view()), /Нет PR, где ждут вашего ревью/);
  const all = reviewListHtml(view({ queue: [pr()], u: ui({ filter: "rerequest" }) }));
  assert.doesNotMatch(all, /data-filter|Показать все|Нет PR на/);
  assert.equal(reviewListHtml(view({ state: { lastCheck: null, lastError: { kind: "auth", message: "x" } } })), "");
});

test("sections show counts, remember open state and offer «Вернуть»", () => {
  const w = pr({ myLastReviewAt: hoursAgo(30), myLastReviewState: "CHANGES_REQUESTED" });
  const h1 = pr();
  const h2 = pr();
  const entry = (p, at) => ({ ignoredAt: at, title: p.title, url: p.url, repo: p.repo, number: p.number });
  const ignored = { [h1.key]: entry(h1, hoursAgo(1)), [h2.key]: entry(h2, hoursAgo(2)) };
  const closed = reviewListHtml(view({ queue: [h1, h2], waiting: [w], ignored }));
  assert.match(closed, /data-section="waiting">/);
  assert.match(closed, /Ждут автора<\/span>[\s\S]*?class="repo__n">1</);
  assert.match(closed, /Скрытые<\/span>[\s\S]*?class="repo__n">2</);
  assert.match(closed, /вы просили изменения 1 день назад/);
  assert.equal((closed.match(/data-action="unhide"/g) ?? []).length, 2);
  assert.match(closed, /data-action="unhide-all"/);
  assert.match(closed, /Нет PR, где ждут вашего ревью/);

  const open = reviewListHtml(view({ waiting: [w], ignored, u: ui({ openSections: new Set(["hidden"]) }) }));
  assert.match(open, /data-section="hidden" open>/);
  assert.match(open, /data-section="waiting">/);
});

test("no sections are rendered when they would be empty", () => {
  const html = reviewListHtml(view({ queue: [pr()] }));
  assert.doesNotMatch(html, /data-section/);
});

test("sortPickerHtml renders the review sorts with the chosen one selected", () => {
  const html = sortPickerHtml(SORTS, "smallest", 'data-sort data-focus="sort"');
  assert.match(html, /class="sort__label">Маленькие сначала</);
  assert.match(html, /<select class="sort__select" data-sort data-focus="sort"/);
  assert.match(html, /<option value="smallest" selected>/);
  assert.equal((html.match(/ selected>/g) ?? []).length, 1);
  for (const label of ["Нужнее всего", "Дольше всех ждут", "Новые", "Никто не ревьюил", "Маленькие сначала"]) {
    assert.ok(html.includes(`>${label}</option>`), label);
  }
  assert.match(sortPickerHtml(SORTS, "bogus", "data-sort"), /class="sort__label">Нужнее всего</);
});

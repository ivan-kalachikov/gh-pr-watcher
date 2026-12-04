import { test } from "vitest";
import assert from "node:assert/strict";
import { withDefaults } from "../lib/settings.js";
import {
  readReviewUi,
  saveReviewUi,
  effectiveIgnored,
  effectiveHiddenAuthors,
  reviewTabCount,
  claudeLinkFor,
  ownClaudeLink,
  reviewStatusSource,
  repoRef,
  queueRows,
  queueMeta,
  waitingMeta,
  hiddenHint,
  authorPrCount,
} from "../lib/review-view.js";
import { NOW, hoursAgo, pr, byKey, settings, showApproved, ui, view, memoryStorage } from "./fixtures/review.js";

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
  assert.equal(repoRef("o/r", 5, false), "r #5");
  assert.equal(repoRef("o/r", 5, true), "o/r #5");
});

test("queueRows opens the approved and changes-requested groups with a divider only under «need»", () => {
  const items = view({
    queue: [pr(), pr({ approvedBy: ["bob"] }), pr({ changesRequestedBy: ["erin"], changesPendingAuthor: true })],
    s: showApproved,
  }).items;
  const need = queueRows(items, "need");
  assert.deepEqual(
    need.map((r) => (r.divider ? `${r.label}:${r.count}` : r.item.group)),
    ["rest", "Хватает апрувов:1", "approved", "Запрошены изменения:1", "changes"],
  );
  assert.equal(need.find((r) => r.divider && r.label === "Хватает апрувов").title, "");
  assert.equal(queueRows(items, "oldest").some((r) => r.divider), false);
  assert.equal(new Set(need.map((r) => r.key)).size, need.length, "row keys are unique");
});

test("line 2 of a queue row: «ре-ревью» only for a re-review, then the wait coloured by age", () => {
  const [first] = view({ queue: [pr({ requestedAt: hoursAgo(130) })] }).items;
  assert.deepEqual(queueMeta(first, NOW), [{ kind: "wait", text: "ждёт 5 д", title: "Ждёт вашего ревью", age: "late" }]);
  const [again] = view({ queue: [pr({ myLastReviewAt: hoursAgo(50), requestedAt: hoursAgo(3) })] }).items;
  assert.deepEqual(
    queueMeta(again, NOW).map((p) => [p.kind, p.text]),
    [
      ["rerequest", "ре-ревью"],
      ["wait", "ждёт 3 ч"],
    ],
  );
});

test("line 2 of a «Ждут автора» row: my last review, then «новые коммиты»", () => {
  const pushed = pr({ myLastReviewAt: hoursAgo(50), myLastReviewState: "CHANGES_REQUESTED", firstCommitAfterMyReview: hoursAgo(5) });
  assert.deepEqual(
    waitingMeta(pushed, NOW).map((p) => p.text),
    ["вы просили изменения 2 дня назад", "новые коммиты"],
  );
  assert.deepEqual(waitingMeta(pr({ myLastReviewAt: hoursAgo(30) }), NOW).map((p) => p.text), ["ваше ревью 1 день назад"]);
});

test("the «Скрытые» hint and the count of a hidden author's PRs", () => {
  assert.equal(hiddenHint({ hidden: [{}], hiddenAuthors: [] }), "PR вернутся сами, если ревью запросят снова.");
  assert.equal(hiddenHint({ hidden: [], hiddenAuthors: [{}] }), "Авторы скрыты, пока вы их не вернёте.");
  assert.equal(hiddenHint({ hidden: [{}], hiddenAuthors: [{}] }).split(". ").length, 2);
  assert.equal(authorPrCount(3), "3 PR");
  assert.equal(authorPrCount(0), "нет открытых PR");
});

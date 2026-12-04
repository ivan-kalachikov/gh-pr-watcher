import { icons } from "./lib/icons.js";
import { withDefaults, normalizeRepo, normalizeApprovals, DEFAULT_SETTINGS } from "./lib/settings.js";
import { fetchViewer, checkRepos, fetchRepoSuggestions, fetchReviewRepoSuggestions } from "./lib/github.js";
import { createRepoPicker } from "./repo-picker.js";
import { buildBackup, parseBackup, importPlan, backupFileName } from "./lib/backup.js";

const NOTIFY_KEYS = ["comments", "approvals", "changesRequested", "ciFailure", "ciSuccess"];

const TOKEN_URL = (() => {
  const params = new URLSearchParams({
    name: "PR Watcher",
    description: "Read-only token for the GitHub PR Watcher Chrome extension",
    expires_in: "366",
    pull_requests: "read",
    statuses: "read",
  });
  return `https://github.com/settings/personal-access-tokens/new?${params}`;
})();

const $ = (id) => document.getElementById(id);
const form = $("form");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icons[el.dataset.icon];
$("create-token").href = TOKEN_URL;

const unsaved = () => message("Есть несохранённые изменения", "");

const myPicker = createRepoPicker({
  chipsEl: $("chips"),
  searchEl: $("repo-search"),
  listEl: $("repo-list"),
  statusEl: $("picker-status"),
  loadSuggestions: fetchRepoSuggestions,
  getToken: () => $("token").value.trim(),
  onChange: () => {
    unsaved();
    folderRows.render();
  },
});

const reviewPicker = createRepoPicker({
  chipsEl: $("review-chips"),
  searchEl: $("review-search"),
  listEl: $("review-list"),
  statusEl: $("review-status"),
  loadSuggestions: fetchReviewRepoSuggestions,
  getToken: () => $("token").value.trim(),
  texts: {
    noToken: "Вставьте токен, чтобы увидеть репозитории, где у вас просили ревью. Точное имя owner/name можно ввести и без него.",
    loading: "Загружаю репозитории, где у вас просили или делали ревью…",
    mine: ["на ревью", "на ревью", "на ревью"],
  },
  onChange: () => {
    unsaved();
    folderRows.render();
    approvalRows.render();
  },
});

function message(text, kind = "") {
  $("msg").textContent = text;
  $("msg").className = `msg${kind ? ` msg--${kind}` : ""}`;
}

function readForm() {
  const folders = {};
  for (const [repo, path] of Object.entries(folderRows.values())) if (path.trim()) folders[repo] = path.trim();
  const approvals = Object.entries(approvalRows.values()).map(([repo, n]) => [repo, Number(n)]);
  return {
    token: $("token").value.trim(),
    repos: myPicker.getSelected(),
    intervalMin: Number($("interval").value),
    ignoreBots: $("ignore-bots").checked,
    notify: Object.fromEntries(NOTIFY_KEYS.map((k) => [k, form.elements[k].checked])),
    review: {
      repos: reviewPicker.getSelected(),
      includeTeams: $("review-teams").checked,
      showApproved: $("review-approved").checked,
      approvals: normalizeApprovals(Object.fromEntries(approvals)),
      notify: { requested: $("review-notify-requested").checked, rerequested: $("review-notify-rerequested").checked },
    },
    claude: {
      reviewPrompt: $("prompt-review").value.trim() || DEFAULT_SETTINGS.claude.reviewPrompt,
      rereviewPrompt: $("prompt-rereview").value.trim() || DEFAULT_SETTINGS.claude.rereviewPrompt,
      ownPrompt: $("prompt-own").value.trim() || DEFAULT_SETTINGS.claude.ownPrompt,
      folders,
    },
  };
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const exactRepos = (ids) => ids.filter((id) => !id.endsWith("/*"));

function uniqueRepos(ids) {
  const repos = [];
  for (const id of ids) if (!repos.some((r) => same(r, id))) repos.push(id);
  return repos;
}

function repoLabel(owner, name) {
  return `<span class="repo-owner">${esc(owner)}/</span><span class="repo-name">${esc(name)}</span>`;
}

/**
 * One row per repo with a single input, plus a manual «owner/name» field. Values are kept as typed
 * by repo id; an empty value means "not set". Repos from sources() always get a row; only the
 * other rows can be removed. inputHtml(repo, value) must carry data-repo.
 */
function createRepoRows({ listEl, emptyEl, repoEl, addEl, errorEl, sources, inputHtml }) {
  let values = {};
  const keyOf = (repo) => Object.keys(values).find((k) => same(k, repo));
  const repos = () => uniqueRepos([...sources(), ...Object.keys(values)]);

  function render() {
    const all = repos();
    const fixed = sources();
    listEl.innerHTML = all
      .map((repo) => {
        const key = keyOf(repo);
        const removable = !fixed.some((id) => same(id, repo));
        const [owner, name] = repo.split("/");
        return `<li>
        <span class="folders__repo" title="${esc(repo)}">${repoLabel(owner, name)}</span>
        ${inputHtml(repo, key ? values[key] : "")}
        ${removable ? `<button type="button" class="chip__remove" data-remove-repo="${esc(repo)}" aria-label="Убрать ${esc(repo)}">${icons.x}</button>` : ""}
      </li>`;
      })
      .join("");
    if (emptyEl) emptyEl.hidden = all.length > 0;
  }

  listEl.addEventListener("input", (e) => {
    const input = e.target.closest("input[data-repo]");
    if (!input) return;
    values[keyOf(input.dataset.repo) ?? input.dataset.repo] = input.value;
    unsaved();
  });

  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-repo]");
    if (!btn) return;
    delete values[keyOf(btn.dataset.removeRepo)];
    render();
    unsaved();
  });

  function addRepo() {
    const repo = normalizeRepo(repoEl.value);
    if (!repoEl.value.trim()) return;
    if (!repo || repo.endsWith("/*")) {
      errorEl.textContent = "Нужно точное имя репозитория: owner/name";
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;
    if (!repos().some((r) => same(r, repo))) values[repo] = "";
    repoEl.value = "";
    render();
    const row = [...listEl.querySelectorAll("input[data-repo]")].find((i) => same(i.dataset.repo, repo));
    row?.focus();
  }

  addEl.addEventListener("click", addRepo);
  repoEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addRepo();
    }
  });
  repoEl.addEventListener("input", () => (errorEl.hidden = true));

  return {
    render,
    values: () => ({ ...values }),
    set(next) {
      values = { ...next };
      render();
    },
  };
}

// Folder paths by repo; an empty path means "no folder" and is dropped on save.
const folderRows = createRepoRows({
  listEl: $("folders"),
  emptyEl: $("folders-empty"),
  repoEl: $("folder-repo"),
  addEl: $("folder-add"),
  errorEl: $("folder-error"),
  sources: () => [...exactRepos(reviewPicker.getSelected()), ...exactRepos(myPicker.getSelected())],
  inputHtml: (repo, value) => `<input type="text" data-repo="${esc(repo)}" value="${esc(value)}" autocomplete="off" spellcheck="false"
          placeholder="Без папки" aria-label="Папка для ${esc(repo)}" />`,
});

// Repos of PRs in the review queue and «Ждут автора», read once when the page opens.
let queueRepos = [];

function reviewStateRepos(reviewState) {
  const prs = [...Object.values(reviewState?.queue ?? {}), ...Object.values(reviewState?.waiting ?? {})];
  return uniqueRepos(prs.map((pr) => pr?.repo).filter(Boolean)).sort((a, b) => a.localeCompare(b));
}

// Approvals needed by repo; an empty number means the default rule and is dropped on save.
const approvalRows = createRepoRows({
  listEl: $("approvals"),
  repoEl: $("approvals-repo"),
  addEl: $("approvals-add"),
  errorEl: $("approvals-error"),
  sources: () => [...exactRepos(reviewPicker.getSelected()), ...queueRepos],
  inputHtml: (repo, value) => `<input type="number" min="1" max="10" step="1" data-repo="${esc(repo)}" value="${esc(value)}"
          placeholder="как в GitHub" aria-label="Сколько апрувов нужно для ${esc(repo)}" />`,
});

// Hidden review PRs, kept live from storage.
function renderHidden(ignored) {
  const rows = Object.entries(ignored ?? {}).sort(
    ([, a], [, b]) => (Date.parse(b.ignoredAt) || 0) - (Date.parse(a.ignoredAt) || 0),
  );
  $("hidden-card").hidden = rows.length === 0;
  $("hidden-list").innerHTML = rows
    .map(([key, pr]) => {
      const url = typeof pr.url === "string" && pr.url.startsWith("https://github.com/") ? pr.url : null;
      const label = `<span class="repo-owner">${esc(pr.repo)}#${esc(pr.number)}</span> ${esc(pr.title)}`;
      return `<li>
        ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(pr.title)}">${label}</a>` : `<span>${label}</span>`}
        <button type="button" class="link-button" data-unignore="${esc(key)}">Вернуть</button>
      </li>`;
    })
    .join("");
}

$("hidden-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-unignore]");
  if (btn) chrome.runtime.sendMessage({ type: "unignore", key: btn.dataset.unignore });
});
$("unignore-all").addEventListener("click", () => chrome.runtime.sendMessage({ type: "unignoreAll" }));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.reviewIgnored) renderHidden(changes.reviewIgnored.newValue);
});

function reloadPickers() {
  const token = $("token").value.trim();
  return Promise.all([myPicker.reload(token), reviewPicker.reload(token)]);
}

$("token").addEventListener("change", reloadPickers);
async function fill() {
  const { settings: stored, reviewIgnored, reviewState } = await chrome.storage.local.get([
    "settings",
    "reviewIgnored",
    "reviewState",
  ]);
  const s = withDefaults(stored);
  $("token").value = s.token;
  $("interval").value = String(s.intervalMin);
  $("ignore-bots").checked = s.ignoreBots;
  for (const k of NOTIFY_KEYS) form.elements[k].checked = s.notify[k];
  myPicker.setSelected(s.repos);
  reviewPicker.setSelected(s.review.repos);
  $("review-teams").checked = s.review.includeTeams;
  $("review-approved").checked = s.review.showApproved;
  $("review-notify-requested").checked = s.review.notify.requested;
  $("review-notify-rerequested").checked = s.review.notify.rerequested;
  $("prompt-review").value = s.claude.reviewPrompt;
  $("prompt-rereview").value = s.claude.rereviewPrompt;
  $("prompt-own").value = s.claude.ownPrompt;
  folderRows.set(s.claude.folders);
  queueRepos = reviewStateRepos(reviewState);
  approvalRows.set(s.review.approvals);
  renderHidden(reviewIgnored);
  await reloadPickers();
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  await chrome.storage.local.set({ settings: readForm() });
  message("Сохранено. Первая проверка запомнит текущее состояние, уведомления придут о том, что появится после.", "ok");
});

$("check").addEventListener("click", async () => {
  const settings = readForm();
  const results = $("results");
  results.hidden = true;
  if (!settings.token) return message("Сначала вставьте токен", "error");

  $("check").disabled = true;
  message("Проверяю…");
  try {
    const login = await fetchViewer(settings.token);
    const all = [...settings.repos];
    for (const r of settings.review.repos) if (!all.some((x) => same(x, r))) all.push(r);
    const repos = await checkRepos(settings.token, all);
    const rows = [
      `<li class="ok">${icons.check}токен принят, пользователь ${esc(login)}</li>`,
      ...Object.entries(repos).map(([repo, ok]) =>
        ok
          ? `<li class="ok">${icons.check}${esc(repo)}</li>`
          : `<li class="bad">${icons.x}${esc(repo)} — не найден или нет доступа</li>`,
      ),
    ];
    results.innerHTML = rows.join("");
    results.hidden = false;
    const bad = Object.values(repos).filter((ok) => !ok).length;
    message(bad ? `Недоступно репозиториев: ${bad}` : "Всё доступно", bad ? "error" : "ok");
  } catch (e) {
    message(e.message, "error");
  } finally {
    $("check").disabled = false;
  }
});

$("toggle-token").addEventListener("click", () => {
  const input = $("token");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  $("toggle-token").title = show ? "Скрыть токен" : "Показать токен";
});

fill();

// ---------- settings file ----------

function readLocalStorage() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      out[key] = localStorage.getItem(key);
    }
  } catch {
    // Without localStorage the file simply carries no popup state.
  }
  return out;
}

function backupMessage(text, kind = "") {
  $("backup-msg").textContent = text;
  $("backup-msg").className = `hint${kind ? ` msg--${kind}` : ""}`;
}

$("export").addEventListener("click", async () => {
  const backup = buildBackup(await chrome.storage.local.get(null), readLocalStorage(), { withToken: $("backup-token").checked });
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: backupFileName() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupMessage(backup.storage.settings?.token ? "Файл сохранён, в нём есть токен." : "Файл сохранён, без токена.");
});

$("import").addEventListener("click", () => $("import-file").click());

$("import-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  let backup;
  try {
    backup = parseBackup(await file.text());
  } catch (err) {
    backupMessage(err.message, "error");
    return;
  }
  if (!confirm("Импорт заменит все текущие настройки, скрытые PR и состояние попапа. Продолжить?")) return;
  const { set, remove } = importPlan(await chrome.storage.local.get(null), backup);
  if (remove.length) await chrome.storage.local.remove(remove);
  await chrome.storage.local.set(set);
  try {
    localStorage.clear();
    for (const [key, value] of Object.entries(backup.localStorage)) localStorage.setItem(key, value);
  } catch {
    // Popup state is a convenience; settings are already in place.
  }
  location.reload();
});

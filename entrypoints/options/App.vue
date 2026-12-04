<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import AppIcon from "../../components/AppIcon.vue";
import TokenCard from "../../components/options/TokenCard.vue";
import RepoPicker, { type PickerTexts } from "../../components/options/RepoPicker.vue";
import RepoRows from "../../components/options/RepoRows.vue";
import HiddenPrsCard from "../../components/options/HiddenPrsCard.vue";
import BackupCard from "../../components/options/BackupCard.vue";
import { usePlatform } from "../../composables/usePlatform";
import { useSettingsForm } from "../../composables/useSettingsForm";
import { checkRepos, fetchRepoSuggestions, fetchReviewRepoSuggestions, fetchViewer } from "../../lib/github.js";
import { INTERVALS, accessCheckRepos, accessResults, accessSummary, exactRepos } from "../../lib/options-view.js";

const UNSAVED = "Есть несохранённые изменения";
const SAVED = "Сохранено. Первая проверка запомнит текущее состояние, уведомления придут о том, что появится после.";

const REVIEW_TEXTS: PickerTexts = {
  noToken: "Вставьте токен, чтобы увидеть репозитории, где у вас просили ревью. Точное имя owner/name можно ввести и без него.",
  loading: "Загружаю репозитории, где у вас просили или делали ревью…",
  mine: ["на ревью", "на ревью", "на ревью"],
};

const FOLDER_INPUT = { type: "text", autocomplete: "off", spellcheck: "false", placeholder: "Без папки" };
const APPROVALS_INPUT = { type: "number", min: "1", max: "10", step: "1", placeholder: "как в GitHub" };

const platform = usePlatform();
const { form, queueRepos, appliedToken, loaded, dirty, save, settings, applyToken } = useSettingsForm(platform.storage.local);

const folderSources = computed(() => [...exactRepos(form.review.repos), ...exactRepos(form.repos)]);
const approvalSources = computed(() => [...exactRepos(form.review.repos), ...queueRepos.value]);

const msg = reactive({ text: "", kind: "" });

function message(text: string, kind = "") {
  msg.text = text;
  msg.kind = kind;
}

watch(
  form,
  () => {
    if (dirty.value) message(UNSAVED);
    else if (msg.text === UNSAVED) message("");
  },
  { deep: true },
);

async function submit() {
  await save();
  message(SAVED, "ok");
}

const checking = ref(false);
const results = ref<{ ok: boolean; text: string }[]>([]);

async function check() {
  const current = settings();
  results.value = [];
  if (!current.token) return message("Сначала вставьте токен", "error");
  checking.value = true;
  message("Проверяю…");
  try {
    const login = await fetchViewer(current.token);
    const repos = await checkRepos(current.token, accessCheckRepos(current));
    results.value = accessResults(login, repos);
    const summary = accessSummary(repos);
    message(summary.text, summary.kind);
  } catch (e) {
    message((e as Error).message, "error");
  } finally {
    checking.value = false;
  }
}

const reloadPage = () => window.location.reload();
</script>

<template>
  <main class="page">
    <h1><span class="logo"><AppIcon name="pr" /></span>GitHub PR Watcher</h1>
    <p class="lead">Следит за вашими открытыми pull request'ами и сообщает о новых комментариях, апрувах и статусе CI.</p>

    <form v-if="loaded" id="form" novalidate @submit.prevent="submit">
      <TokenCard v-model="form.token" @commit="applyToken" />

      <section class="card">
        <h2><label for="repo-search">Репозитории</label></h2>
        <RepoPicker
          v-model="form.repos"
          :token="appliedToken"
          :search-token="form.token.trim()"
          :load-suggestions="fetchRepoSuggestions"
          :ids="{ chips: 'chips', search: 'repo-search', list: 'repo-list', status: 'picker-status' }"
          list-label="Репозитории"
        />
      </section>

      <section class="card">
        <h2>Уведомлять о</h2>
        <div class="checks">
          <label><input type="checkbox" name="comments" v-model="form.notify.comments" /> новых комментариях</label>
          <label><input type="checkbox" name="approvals" v-model="form.notify.approvals" /> апрувах</label>
          <label><input type="checkbox" name="changesRequested" v-model="form.notify.changesRequested" /> запросах изменений</label>
          <label><input type="checkbox" name="ciFailure" v-model="form.notify.ciFailure" /> падении CI</label>
          <label><input type="checkbox" name="ciSuccess" v-model="form.notify.ciSuccess" /> успешном CI</label>
        </div>
        <label class="single"><input type="checkbox" id="ignore-bots" v-model="form.ignoreBots" /> Не учитывать комментарии ботов (SonarCloud, Dependabot…)</label>
        <div class="row">
          <label for="interval">Проверять каждые</label>
          <select id="interval" v-model="form.intervalMin">
            <option v-for="n in INTERVALS" :key="n" :value="String(n)">{{ n }} мин</option>
          </select>
        </div>
      </section>

      <section class="card">
        <h2><label for="review-search">Репозитории для ревью</label></h2>
        <p class="hint hint--top">Где искать pull request'ы, ожидающие вашего ревью, для вкладки «На ревью».</p>
        <RepoPicker
          v-model="form.review.repos"
          :token="appliedToken"
          :search-token="form.token.trim()"
          :load-suggestions="fetchReviewRepoSuggestions"
          :texts="REVIEW_TEXTS"
          :ids="{ chips: 'review-chips', search: 'review-search', list: 'review-list', status: 'review-status' }"
          list-label="Репозитории для ревью"
        />
        <label class="single single--spaced"><input type="checkbox" id="review-teams" v-model="form.review.includeTeams" /> Учитывать запросы на мои команды</label>
        <label class="single"><input type="checkbox" id="review-approved" v-model="form.review.showApproved" /> Показывать PR, где уже хватает апрувов</label>

        <h3 class="subhead">Сколько апрувов нужно</h3>
        <p class="hint hint--top">Пусто — по правилам репозитория на GitHub, а если их нет — один апрув.</p>
        <RepoRows
          v-model="form.review.approvals"
          :sources="approvalSources"
          :ids="{ list: 'approvals', repo: 'approvals-repo', add: 'approvals-add', error: 'approvals-error' }"
          list-class="folders folders--approvals"
          :input-attrs="APPROVALS_INPUT"
          input-label="Сколько апрувов нужно для"
        />
      </section>

      <section class="card">
        <h2>Уведомлять о ревью</h2>
        <div class="checks checks--flush">
          <label><input type="checkbox" id="review-notify-requested" v-model="form.review.notify.requested" /> новом запросе ревью</label>
          <label><input type="checkbox" id="review-notify-rerequested" v-model="form.review.notify.rerequested" /> запросе ре-ревью</label>
        </div>
      </section>

      <HiddenPrsCard />

      <section class="card">
        <h2>Открыть в Claude</h2>
        <label class="field">
          <span class="field__label">Промпт для ревью чужого PR</span>
          <textarea id="prompt-review" v-model="form.claude.reviewPrompt" rows="3" spellcheck="false"></textarea>
        </label>
        <label class="field">
          <span class="field__label">Промпт для ре-ревью</span>
          <textarea id="prompt-rereview" v-model="form.claude.rereviewPrompt" rows="3" spellcheck="false"></textarea>
          <span class="hint">Для PR, которые вы уже ревьюили: ре-ревью и «Ждут автора».</span>
        </label>
        <label class="field">
          <span class="field__label">Промпт для своего PR</span>
          <textarea id="prompt-own" v-model="form.claude.ownPrompt" rows="3" spellcheck="false"></textarea>
        </label>
        <p class="hint">
          Подстановки: <code>{url}</code>, <code>{title}</code>, <code>{repo}</code>, <code>{number}</code>, <code>{author}</code>.
          Промпт только вставляется в поле ввода Claude, сам не отправляется.
        </p>

        <h3 class="subhead">Папки репозиториев</h3>
        <p class="hint hint--top">
          Необязательно. Если путь задан, Claude Desktop откроет сессию в этой папке (перед этим попросит подтвердить её).
          Нужен абсолютный путь, например <code>/home/me/src/vc-frontend</code>.
        </p>
        <RepoRows
          v-model="form.claude.folders"
          :sources="folderSources"
          :ids="{ list: 'folders', repo: 'folder-repo', add: 'folder-add', error: 'folder-error', empty: 'folders-empty' }"
          list-class="folders"
          :input-attrs="FOLDER_INPUT"
          input-label="Папка для"
          empty-text="Выберите репозитории для ревью или своих PR выше, либо добавьте репозиторий вручную."
        />
        <p class="hint">
          Без папки Claude Code откроет сессию в папке по умолчанию; ссылка на PR будет в промпте, так что ревью всё равно возможно через gh.
        </p>
        <p class="hint">При первом открытии Chrome спросит «Открыть Claude?» — отметьте «Всегда разрешать».</p>
      </section>

      <BackupCard @imported="reloadPage" />

      <div class="actions">
        <button type="submit" class="button button--primary" id="save">Сохранить</button>
        <button type="button" class="button" id="check" :disabled="checking" @click="check">Проверить доступ</button>
        <span class="msg" :class="msg.kind && `msg--${msg.kind}`" id="msg" role="status">{{ msg.text }}</span>
      </div>
      <ul class="results" id="results" :hidden="!results.length">
        <li v-for="(row, i) in results" :key="i" :class="row.ok ? 'ok' : 'bad'"><AppIcon :name="row.ok ? 'check' : 'x'" />{{ row.text }}</li>
      </ul>
    </form>
  </main>
</template>

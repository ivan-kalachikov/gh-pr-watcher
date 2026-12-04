<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { I18nT, useI18n } from "vue-i18n";
import AppIcon from "../../components/AppIcon.vue";
import OptionsTabs from "../../components/options/OptionsTabs.vue";
import SettingsSection from "../../components/options/SettingsSection.vue";
import SaveBar from "../../components/options/SaveBar.vue";
import TokenCard from "../../components/options/TokenCard.vue";
import RepoPicker, { type PickerTexts } from "../../components/options/RepoPicker.vue";
import RepoRows from "../../components/options/RepoRows.vue";
import HiddenPrsCard from "../../components/options/HiddenPrsCard.vue";
import BackupCard from "../../components/options/BackupCard.vue";
import { usePlatform } from "../../composables/usePlatform";
import { useSettingsForm } from "../../composables/useSettingsForm";
import { checkRepos, fetchRepoSuggestions, fetchReviewRepoSuggestions, fetchViewer } from "../../lib/github.js";
import {
  INTERVALS,
  OPTIONS_TABS,
  accessCheckRepos,
  accessResults,
  accessSummary,
  exactRepos,
  openingTab,
  readOptionsTab,
  saveOptionsTab,
  tabFromHash,
  tabsToSetUp,
} from "../../lib/options-view.js";
import { LANGUAGE_NAMES } from "../../locales/index.js";
import { THEME_SETTINGS } from "../../lib/settings.js";

type Tab = (typeof OPTIONS_TABS)[number];

const PROMPT_PLACEHOLDERS = ["url", "title", "repo", "number", "author"];

const { t } = useI18n();

const UNSAVED = () => t("optionsPage.unsaved");
const SAVED = () => t("optionsPage.saved");

const reviewTexts = computed<PickerTexts>(() => ({ noToken: t("picker.reviewNoToken"), loading: t("picker.reviewLoading") }));
const folderInput = computed(() => ({
  type: "text",
  autocomplete: "off",
  spellcheck: "false",
  placeholder: t("claudeSettings.folderPlaceholder"),
}));
const approvalsInput = computed(() => ({
  type: "number",
  min: "1",
  max: "10",
  step: "1",
  placeholder: t("approvalsSetting.placeholder"),
}));

const platform = usePlatform();
const { form, queueRepos, appliedToken, loaded, ready, dirty, save, settings, applyToken } = useSettingsForm(platform.storage.local);

const folderSources = computed(() => [...exactRepos(form.review.repos), ...exactRepos(form.repos)]);
const approvalSources = computed(() => [...exactRepos(form.review.repos), ...queueRepos.value]);
const toSetUp = computed(() => tabsToSetUp(form));

const tab = ref<Tab>("general");

/** Shows a tab, remembers it for the next visit and puts it in the URL. */
function select(next: Tab) {
  tab.value = next;
  saveOptionsTab(next);
  if (window.location.hash !== `#${next}`) window.history.replaceState(null, "", `#${next}`);
}

void ready.then(() => select(openingTab({ hash: window.location.hash, stored: readOptionsTab(), token: form.token.trim() })));

const onHashChange = () => {
  const named = tabFromHash(window.location.hash);
  if (named) select(named);
};
window.addEventListener("hashchange", onHashChange);
onScopeDispose(() => window.removeEventListener("hashchange", onHashChange));

/** A note on the page; a dictionary one follows a change of language. */
type Note = { text: () => string; kind: string };
const NO_NOTE: Note = { text: () => "", kind: "" };
const note = (text: string | (() => string), kind = ""): Note => ({ text: typeof text === "string" ? () => text : text, kind });

const saveNote = shallowRef<Note>(NO_NOTE);
const checkNote = shallowRef<Note>(NO_NOTE);

watch(
  form,
  () => {
    if (dirty.value) saveNote.value = note(UNSAVED);
    else if (saveNote.value.text === UNSAVED) saveNote.value = NO_NOTE;
  },
  { deep: true },
);

async function submit() {
  await save();
  saveNote.value = note(SAVED, "ok");
}

const checking = ref(false);
const results = ref<{ ok: boolean; text: string }[]>([]);

async function check() {
  const current = settings();
  results.value = [];
  if (!current.token) {
    checkNote.value = note(() => t("optionsPage.tokenFirst"), "error");
    return;
  }
  checking.value = true;
  checkNote.value = note(() => t("optionsPage.checking"));
  try {
    const login = await fetchViewer(current.token);
    const repos = await checkRepos(current.token, accessCheckRepos(current));
    results.value = accessResults(login, repos);
    const summary = accessSummary(repos);
    checkNote.value = note(summary.text, summary.kind);
  } catch (e) {
    checkNote.value = note((e as Error).message, "error");
  } finally {
    checking.value = false;
  }
}

const reloadPage = () => window.location.reload();
</script>

<template>
  <main class="page">
    <h1><span class="logo"><AppIcon name="pr" /></span>GitHub PR Watcher</h1>
    <p class="lead">{{ t("optionsPage.lead") }}</p>

    <form v-if="loaded" id="form" novalidate @submit.prevent="submit">
      <OptionsTabs :tab="tab" :to-set-up="toSetUp" @select="select" />

      <div class="panel" role="tabpanel" id="panel-general" aria-labelledby="tab-general" :hidden="tab !== 'general'">
        <TokenCard
          v-model="form.token"
          :checking="checking"
          :results="results"
          :note="{ text: checkNote.text(), kind: checkNote.kind }"
          @commit="applyToken"
          @check="check"
        />

        <SettingsSection :title="t('languageSetting.label')" :hint="t('languageSetting.hint')" for="language">
          <select id="language" v-model="form.language">
            <option value="auto">{{ t("languageSetting.auto") }}</option>
            <option v-for="(name, code) in LANGUAGE_NAMES" :key="code" :value="code">{{ name }}</option>
          </select>
        </SettingsSection>

        <SettingsSection :title="t('themeSetting.title')" :hint="t('themeSetting.hint')" for="theme">
          <select id="theme" v-model="form.theme">
            <option v-for="theme in THEME_SETTINGS" :key="theme" :value="theme">{{ t(`themeSetting.${theme}`) }}</option>
          </select>
        </SettingsSection>

        <SettingsSection :title="t('intervalSetting.title')" :hint="t('intervalSetting.hint')">
          <div class="row">
            <label for="interval">{{ t("notifySettings.interval") }}</label>
            <select id="interval" v-model="form.intervalMin">
              <option v-for="n in INTERVALS" :key="n" :value="String(n)">{{ t("notifySettings.minutes", { n }) }}</option>
            </select>
          </div>
        </SettingsSection>

        <BackupCard @imported="reloadPage" />
      </div>

      <div class="panel" role="tabpanel" id="panel-mine" aria-labelledby="tab-mine" :hidden="tab !== 'mine'">
        <SettingsSection :title="t('repos.title')" :hint="t('repos.hint')" for="repo-search">
          <RepoPicker
            v-model="form.repos"
            :token="appliedToken"
            :search-token="form.token.trim()"
            :load-suggestions="fetchRepoSuggestions"
            :ids="{ chips: 'chips', search: 'repo-search', list: 'repo-list', status: 'picker-status' }"
            :list-label="t('repos.title')"
          />
        </SettingsSection>

        <SettingsSection :title="t('notifySettings.title')" :hint="t('notifySettings.hint')">
          <div class="checks">
            <label><input type="checkbox" name="comments" v-model="form.notify.comments" /> {{ t("notifySettings.comments") }}</label>
            <label><input type="checkbox" name="approvals" v-model="form.notify.approvals" /> {{ t("notifySettings.approvals") }}</label>
            <label><input type="checkbox" name="changesRequested" v-model="form.notify.changesRequested" /> {{ t("notifySettings.changesRequested") }}</label>
            <label><input type="checkbox" name="ciFailure" v-model="form.notify.ciFailure" /> {{ t("notifySettings.ciFailure") }}</label>
            <label><input type="checkbox" name="ciSuccess" v-model="form.notify.ciSuccess" /> {{ t("notifySettings.ciSuccess") }}</label>
          </div>
          <label class="single"><input type="checkbox" id="ignore-bots" v-model="form.ignoreBots" /> {{ t("notifySettings.ignoreBots") }}</label>
        </SettingsSection>
      </div>

      <div class="panel" role="tabpanel" id="panel-review" aria-labelledby="tab-review" :hidden="tab !== 'review'">
        <SettingsSection :title="t('repos.reviewTitle')" :hint="t('repos.reviewHint')" for="review-search">
          <RepoPicker
            v-model="form.review.repos"
            :token="appliedToken"
            :search-token="form.token.trim()"
            :load-suggestions="fetchReviewRepoSuggestions"
            :texts="reviewTexts"
            counts="review"
            :ids="{ chips: 'review-chips', search: 'review-search', list: 'review-list', status: 'review-status' }"
            :list-label="t('repos.reviewTitle')"
          />
        </SettingsSection>

        <SettingsSection :title="t('reviewList.title')" :hint="t('reviewList.hint')">
          <div class="stack">
            <label><input type="checkbox" id="review-teams" v-model="form.review.includeTeams" /> {{ t("repos.includeTeams") }}</label>
            <label><input type="checkbox" id="review-approved" v-model="form.review.showApproved" /> {{ t("repos.showApproved") }}</label>
          </div>
        </SettingsSection>

        <SettingsSection :title="t('approvalsSetting.title')" :hint="t('approvalsSetting.hint')">
          <RepoRows
            v-model="form.review.approvals"
            :sources="approvalSources"
            :ids="{ list: 'approvals', repo: 'approvals-repo', add: 'approvals-add', error: 'approvals-error' }"
            list-class="folders"
            :input-attrs="approvalsInput"
            :input-label="t('approvalsSetting.inputLabel')"
          />
        </SettingsSection>

        <SettingsSection :title="t('reviewNotify.title')" :hint="t('reviewNotify.hint')">
          <div class="checks">
            <label><input type="checkbox" id="review-notify-requested" v-model="form.review.notify.requested" /> {{ t("reviewNotify.requested") }}</label>
            <label><input type="checkbox" id="review-notify-rerequested" v-model="form.review.notify.rerequested" /> {{ t("reviewNotify.rerequested") }}</label>
          </div>
        </SettingsSection>

        <HiddenPrsCard />
      </div>

      <div class="panel" role="tabpanel" id="panel-claude" aria-labelledby="tab-claude" :hidden="tab !== 'claude'">
        <SettingsSection :title="t('claudeSettings.promptsTitle')" :hint="t('claudeSettings.promptsHint')">
          <label class="field">
            <span class="field__label">{{ t("claudeSettings.reviewPrompt") }}</span>
            <textarea id="prompt-review" v-model="form.claude.reviewPrompt" rows="3" spellcheck="false"></textarea>
          </label>
          <label class="field">
            <span class="field__label">{{ t("claudeSettings.rereviewPrompt") }}</span>
            <textarea id="prompt-rereview" v-model="form.claude.rereviewPrompt" rows="3" spellcheck="false"></textarea>
            <span class="hint">{{ t("claudeSettings.rereviewHint") }}</span>
          </label>
          <label class="field">
            <span class="field__label">{{ t("claudeSettings.ownPrompt") }}</span>
            <textarea id="prompt-own" v-model="form.claude.ownPrompt" rows="3" spellcheck="false"></textarea>
          </label>
          <I18nT keypath="claudeSettings.placeholders" tag="p" class="hint">
            <template v-for="name in PROMPT_PLACEHOLDERS" :key="name" #[name]><code>{{ "{" + name + "}" }}</code></template>
          </I18nT>
          <p class="hint">{{ t("claudeSettings.chromeAsks") }}</p>
        </SettingsSection>

        <SettingsSection :title="t('claudeSettings.foldersTitle')">
          <template #hint>
            <I18nT keypath="claudeSettings.foldersHint" tag="span">
              <template #example><code>/home/me/src/vc-frontend</code></template>
            </I18nT>
          </template>
          <RepoRows
            v-model="form.claude.folders"
            :sources="folderSources"
            :ids="{ list: 'folders', repo: 'folder-repo', add: 'folder-add', error: 'folder-error', empty: 'folders-empty' }"
            list-class="folders"
            :input-attrs="folderInput"
            :input-label="t('claudeSettings.folderLabel')"
            :empty-text="t('claudeSettings.foldersEmpty')"
          />
          <p class="hint">{{ t("claudeSettings.noFolder") }}</p>
        </SettingsSection>
      </div>

      <SaveBar :text="saveNote.text()" :kind="saveNote.kind" :dirty="dirty" />
    </form>
  </main>
</template>

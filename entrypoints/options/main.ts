import "../../assets/theme.css";
import "../../assets/options.css";
import { createApp, watchEffect } from "vue";
import { platform } from "../../platform";
import { PLATFORM } from "../../composables/usePlatform";
import { followLanguage, getLanguage, i18n, t } from "../../lib/i18n.js";
import App from "./App.vue";

await followLanguage(platform.storage.local);
watchEffect(() => {
  document.documentElement.lang = getLanguage();
  document.title = t("optionsPage.title");
});

createApp(App).use(i18n).provide(PLATFORM, platform).mount("#app");

import "../../assets/theme.css";
import "../../assets/popup.css";
import { createApp, watchEffect } from "vue";
import { platform } from "../../platform";
import { PLATFORM } from "../../composables/usePlatform";
import { followLanguage, getLanguage, i18n } from "../../lib/i18n.js";
import { followTheme } from "../../lib/theme.js";
import App from "./App.vue";

await Promise.all([followLanguage(platform.storage.local), followTheme(platform.storage.local)]);
watchEffect(() => {
  document.documentElement.lang = getLanguage();
});

createApp(App).use(i18n).provide(PLATFORM, platform).mount("#app");

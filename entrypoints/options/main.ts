import "../../assets/theme.css";
import "../../assets/options.css";
import { createApp } from "vue";
import { platform } from "../../platform";
import { PLATFORM } from "../../composables/usePlatform";
import App from "./App.vue";

createApp(App).provide(PLATFORM, platform).mount("#app");

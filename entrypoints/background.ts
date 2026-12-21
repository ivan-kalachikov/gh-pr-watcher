import { defineBackground } from "wxt/utils/define-background";
import { platform } from "../platform";
import { startBackground } from "../core/background";

export default defineBackground({
  type: "module",
  main() {
    startBackground(platform, { browserLanguage: () => navigator.language });
  },
});

import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  // gnome/vite.config.ts's build-time flag: tests run the release code paths.
  define: { __GH_PR_WATCHER_DEV__: "false" },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["test/**/*.test.{js,ts}"],
          exclude: ["test/components/**"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "components",
          include: ["test/components/**/*.test.ts"],
          environment: "happy-dom",
          setupFiles: ["test/components/setup.ts"],
        },
      },
    ],
  },
});

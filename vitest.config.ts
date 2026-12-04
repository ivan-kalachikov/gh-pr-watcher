import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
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

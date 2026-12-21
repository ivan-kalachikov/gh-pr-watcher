// GNOME Shell build: `npm run gnome:build` → .output/gnome/<uuid>/ (extension.js, prefs.js, shared
// chunks in lib/, metadata.json, stylesheet.css, icons/). ES modules for GJS 1.88; gi://, resource://
// and GJS built-in modules stay imports. vue-i18n is replaced by the small shim. The web globals
// GJS lacks (fetch, URL, URLSearchParams, structuredClone) are injected as module imports.
//
// `--mode devkit` (npm run gnome:build:devkit, used by gnome/scripts/devkit.sh) is the development
// build: __GH_PR_WATCHER_DEV__ is true, so the GH_PR_WATCHER_DEV_* environment hooks work (token,
// backup file, canned GraphQL), and it goes to .output/gnome-devkit/<uuid>/. Every other build is a
// release build: __GH_PR_WATCHER_DEV__ is false and dead-code elimination drops those hooks, so
// what gnome:install and gnome:pack ship has none of them.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const gnome = resolve(root, "gnome");
const metadata = JSON.parse(readFileSync(resolve(gnome, "metadata.json"), "utf8"));
const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

export const UUID: string = metadata.uuid;

/** Adds metadata.json (version-name from package.json), the stylesheet and the icons to the output. */
function extensionFiles(): Plugin {
  return {
    name: "gnome-extension-files",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "metadata.json",
        source: `${JSON.stringify({ ...metadata, "version-name": version }, null, 2)}\n`,
      });
      // GNOME Shell loads stylesheet-<dark|light>.css for its current style, else stylesheet.css:
      // each is the shared stylesheet plus that style's colours (stylesheet.css gets the dark ones).
      const shared = readFileSync(resolve(gnome, "stylesheet.css"), "utf8");
      const variant = (name: string) => `${shared}\n${readFileSync(resolve(gnome, `stylesheet-${name}.css`), "utf8")}`;
      this.emitFile({ type: "asset", fileName: "stylesheet-dark.css", source: variant("dark") });
      this.emitFile({ type: "asset", fileName: "stylesheet-light.css", source: variant("light") });
      this.emitFile({ type: "asset", fileName: "stylesheet.css", source: variant("dark") });
      for (const name of readdirSync(resolve(gnome, "icons"))) {
        this.emitFile({ type: "asset", fileName: `icons/${name}`, source: readFileSync(resolve(gnome, "icons", name)) });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const dev = mode === "devkit";
  return {
    root,
    publicDir: false,
    logLevel: "warn",
    resolve: {
      alias: { "vue-i18n": resolve(gnome, "src/shims/vue-i18n.js") },
    },
    define: { __GH_PR_WATCHER_DEV__: JSON.stringify(dev) },
    plugins: [extensionFiles()],
    build: {
      outDir: resolve(root, dev ? ".output/gnome-devkit" : ".output/gnome", UUID),
      emptyOutDir: true,
      target: "es2023",
      minify: false,
      sourcemap: false,
      copyPublicDir: false,
      reportCompressedSize: false,
      lib: {
        entry: { extension: resolve(gnome, "src/extension.js"), prefs: resolve(gnome, "src/prefs.js") },
        formats: ["es"],
        fileName: (_format, name) => `${name}.js`,
      },
      rolldownOptions: {
        external: [/^gi:\/\//, /^resource:\/\//, "gettext", "system", "cairo"],
        // Web globals GJS lacks become imports of this bundle's own implementations wherever the
        // code (lib/ included) names them as free variables: nothing is installed on the
        // globalThis that GNOME Shell shares with other extensions.
        transform: {
          inject: {
            structuredClone: [resolve(gnome, "src/prelude.js"), "structuredClone"],
            URLSearchParams: [resolve(gnome, "src/prelude.js"), "URLSearchParams"],
            URL: [resolve(gnome, "src/prelude.js"), "URL"],
            fetch: [resolve(gnome, "src/fetch.js"), "fetch"],
          },
        },
        // Readable output, but with dead-code elimination: drops the code behind a false __GH_PR_WATCHER_DEV__.
        output: { chunkFileNames: "lib/[name].js", minify: "dce-only" },
      },
    },
  };
});

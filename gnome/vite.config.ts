// GNOME Shell build: `npm run gnome:build` → .output/gnome/<uuid>/ (extension.js, prefs.js, shared
// chunks in lib/, metadata.json, stylesheet.css, icons/). ES modules for GJS 1.88; gi://, resource://
// and GJS built-in modules stay imports. vue-i18n is replaced by the small shim.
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

export default defineConfig({
  root,
  publicDir: false,
  logLevel: "warn",
  resolve: {
    alias: { "vue-i18n": resolve(gnome, "src/shims/vue-i18n.js") },
  },
  plugins: [extensionFiles()],
  build: {
    outDir: resolve(root, ".output/gnome", UUID),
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
      output: { chunkFileNames: "lib/[name].js" },
    },
  },
});

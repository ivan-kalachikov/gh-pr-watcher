// The GJS tests run the sources unbundled, without the build's injected imports (gnome/vite.config.ts):
// they put the polyfills on this test process's globalThis instead.
import { installPolyfills } from "../src/prelude.js";

installPolyfills();

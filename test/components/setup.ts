import { afterEach } from "vitest";
import { config } from "@vue/test-utils";
import { i18n, setLanguage } from "../../lib/i18n.js";

config.global.plugins = [...(config.global.plugins ?? []), i18n];

afterEach(() => setLanguage("ru"));

// What the panel shows when the keyring cannot be read. Pure: no gi://.
import { COLOR_ALERT } from "../../lib/badge.js";
import { t } from "../../lib/i18n.js";

/**
 * The localized keyring error for the status line and the tooltip, or null when the keyring works.
 * @param {unknown} secretError lastSecretError() of token-settings.js
 * @returns {string | null}
 */
export function keyringMessage(secretError) {
  return secretError ? t("errors.keyring") : null;
}

/**
 * The core's badge ({ text, color, title } from badgeFor), unless the keyring failed: then an auth
 * error, red with "!", whose tooltip names the keyring. Without the token the core can only say
 * that it is missing.
 */
export function panelBadge(badge, secretError) {
  const message = keyringMessage(secretError);
  if (!message) return badge;
  return { text: "!", color: COLOR_ALERT, title: `GitHub PR Watcher — ${message}` };
}

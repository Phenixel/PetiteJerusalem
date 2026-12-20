/**
 * The version the app's "what's new" video presents (WHATS_NEW_VERSION in
 * src/composables/useWhatsNew.ts), read from the source.
 *
 * Shared by the store screenshots (scripts/store-screenshots.mjs) and the
 * end-to-end tests that render the installed app (e2e/): both mark it seen,
 * or the video would play over the first page. Read from the file rather than
 * imported, since the module pulls in Vue and the app's services.
 */
import { readFileSync } from "node:fs";

/** @returns {string} */
export function whatsNewVersion() {
  const file = new URL("../../src/composables/useWhatsNew.ts", import.meta.url);
  const version = readFileSync(file, "utf8").match(
    /export const WHATS_NEW_VERSION = "([^"]+)"/,
  )?.[1];
  if (!version) {
    throw new Error("WHATS_NEW_VERSION not found in src/composables/useWhatsNew.ts");
  }
  return version;
}

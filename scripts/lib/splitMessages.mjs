/**
 * The French messages, cut in two at build time.
 *
 * French is the fallback language, so it travelled whole in the first load:
 * 42 kB gzipped out of 135, for a home page that reads a third of it.
 * `src/locales/fr.ts` stays one file, the one people edit; this Vite plugin
 * serves it as two modules:
 *
 *   src/locales/fr.ts?part=start   what the shell and the visitor's home page
 *                                  say, in the first load
 *   src/locales/fr.ts?part=rest    everything else, a chunk of its own
 *
 * `src/i18n.ts` loads the second one before any other page is drawn. What
 * belongs to the first is START_MESSAGES below, held by
 * `src/__tests__/startMessages.test.ts`: it follows the imports of the shell
 * and of the home page, and names the key that is missing.
 */
import { readFileSync } from "node:fs";
import { transformWithEsbuild } from "vite";

/** A whole section (`home`), or a part of one (`parcours.wall`). */
export const START_MESSAGES = [
  "accountCta",
  "admin",
  "announcements",
  "appDownload",
  "calendar",
  "common",
  "consent",
  "errors",
  "feedback",
  "footer",
  "help",
  "home",
  "login.errors",
  "login.loginError",
  "login.reset.error",
  "moderation.bannedWord",
  "navbar",
  "notFound",
  "occasions",
  "parcours.aliyot",
  "parcours.lights",
  "parcours.sedarim",
  "parcours.wall",
  "prayerQuiet",
  "readingTable",
  "seo",
  "sidour",
  "study",
  "textReading.kotel.title",
  "textReading.mirror.title",
  "textReading.moon.title",
  "textReading.naanouim.title",
  "textReading.navTop",
  "tips.home",
  "tips.parcours",
  "zmanim",
];

const isGroup = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** The messages named by `paths`, and the others. Together, all of them. */
export function splitMessages(messages, paths = START_MESSAGES) {
  const start = {};
  const rest = {};
  for (const [key, value] of Object.entries(messages)) {
    if (paths.includes(key)) {
      start[key] = value;
      continue;
    }
    const inside = paths.filter((path) => path.startsWith(`${key}.`));
    if (inside.length === 0 || !isGroup(value)) {
      rest[key] = value;
      continue;
    }
    const parts = splitMessages(
      value,
      inside.map((path) => path.slice(key.length + 1)),
    );
    if (Object.keys(parts.start).length) start[key] = parts.start;
    if (Object.keys(parts.rest).length) rest[key] = parts.rest;
  }
  return { start, rest };
}

const PART = /\/locales\/fr\.ts\?part=(start|rest)$/;

/**
 * `whole`: both parts carry every message (the unit tests, which have no routes).
 *
 * @param {{ whole?: boolean }} [options]
 * @returns {import("vite").Plugin}
 */
export function splitFrenchMessages({ whole = false } = {}) {
  return {
    name: "pj-split-french-messages",
    enforce: "pre",
    async load(id) {
      const part = PART.exec(id)?.[1];
      if (!part) return null;
      const file = id.slice(0, id.indexOf("?"));
      this.addWatchFile(file);
      const { code } = await transformWithEsbuild(readFileSync(file, "utf8"), file, {
        format: "cjs",
        sourcemap: false,
      });
      const module = { exports: {} };
      new Function("module", "exports", code)(module, module.exports);
      const messages = module.exports.default;
      const served = whole ? messages : splitMessages(messages)[part];
      return { code: `export default ${JSON.stringify(served)};`, map: null };
    },
  };
}

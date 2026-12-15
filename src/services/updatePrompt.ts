import { daysHavePassedSince, localDayKey } from "./dateService";
import { devicePreference } from "./devicePreference";

/**
 * What the app does when the store has a newer version, by kind of update
 * (the owner's rule, 2026-12-15):
 *
 * - Major (the first number changes, 4.x to 5.0.0): the update is required.
 *   A screen covers the app with only « Mettre à jour » (Google's immediate
 *   flow first on Android). See composables/useUpdatePrompt.ts.
 * - Minor (the second number changes, 4.0.x to 4.1.0): a window at the foot
 *   of the screen offers it when the app opens, « Mettre à jour » or
 *   « Plus tard ». This module holds its rule and its memory.
 * - Patch (only the third number changes, 4.0.3 to 4.0.4): nothing more
 *   than the banner at the head of the app (components/AppUpdateBanner.vue),
 *   which stays as it is for every kind.
 *
 * The store check lives in services/appUpdateService.ts, the moment in
 * composables/useUpdatePrompt.ts, the windows in components/AppUpdateSheet.vue
 * and components/AppUpdateRequired.vue.
 *
 * Pacing of the minor window:
 * - « Plus tard » (or Google's « Non merci ») is remembered: nothing for 3
 *   days, whatever version comes out meanwhile, and a version refused twice
 *   is not offered again (the next one will be).
 * - Never the day the store rating was asked, and the rating does not ask
 *   the day this window showed (services/storeReview.ts): one window a day.
 */

/** After « Plus tard », the window waits this long, new versions included. */
export const UPDATE_SNOOZE_DAYS = 3;
/** A version refused this many times is not offered again. */
export const UPDATE_MAX_REFUSALS_PER_VERSION = 2;

export interface UpdatePromptState {
  /** The store version the window last showed for (semver). */
  version: string | null;
  /** How many times that version was refused. */
  refusals: number;
  /** When the window last showed (ISO), or null. */
  lastShownAt: string | null;
  /** When it was last refused (ISO), or null. */
  lastRefusedAt: string | null;
}

function parseState(raw: string | null): UpdatePromptState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const p = parsed as Record<string, unknown>;
    return {
      version: typeof p.version === "string" ? p.version : null,
      refusals: typeof p.refusals === "number" && p.refusals >= 0 ? p.refusals : 0,
      lastShownAt: typeof p.lastShownAt === "string" ? p.lastShownAt : null,
      lastRefusedAt: typeof p.lastRefusedAt === "string" ? p.lastRefusedAt : null,
    };
  } catch {
    return null;
  }
}

export const updatePromptState = devicePreference<UpdatePromptState>(
  "pj_update_prompt",
  parseState,
  JSON.stringify,
);

/** The numbers of a version, `v` and a `git describe` tail tolerated. */
function versionNumbers(raw: string | null | undefined): number[] | null {
  if (!raw) return null;
  const match = /^\s*v?(\d+(?:\.\d+)*)/.exec(raw);
  return match ? match[1].split(".").map(Number) : null;
}

/**
 * The version a Play `versionCode` stands for. The release workflow derives
 * it from the tag (deploy-android.yml: 4.1.1 gives 4010100), so it can be
 * read back. A smaller code comes from the staging app (twice the build
 * number): no version can be read from it, null.
 */
export function versionFromPlayCode(code: string | number | null | undefined): string | null {
  const value = typeof code === "string" ? Number(code) : code;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1_000_000) return null;
  const major = Math.floor(value / 1_000_000);
  const minor = Math.floor((value % 1_000_000) / 10_000);
  const patch = Math.floor((value % 10_000) / 100);
  return `${major}.${minor}.${patch}`;
}

export type UpdateKind = "major" | "minor" | "patch";

/**
 * The kind of update from `installed` to `latest`: which number changes
 * first. Null when the installed version cannot be read, or when `latest`
 * is a string that is no version. When `latest` is null (the staging app on
 * Android, whose code carries no version), the update counts as minor: the
 * store said there is one, and staging is where the window gets tested.
 */
export function updateKind(installed: string | null, latest: string | null): UpdateKind | null {
  const from = versionNumbers(installed);
  if (!from) return null;
  if (latest === null) return "minor";
  const to = versionNumbers(latest);
  if (!to) return null;
  if ((to[0] ?? 0) !== (from[0] ?? 0)) return "major";
  if ((to[1] ?? 0) !== (from[1] ?? 0)) return "minor";
  return "patch";
}

/** Same day, in the phone's own time zone. */
function sameLocalDay(iso: string | null, now: Date): boolean {
  if (!iso) return false;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return false;
  return localDayKey(at) === localDayKey(now);
}

/**
 * The rule of the minor window: a minor update the store really offers, not refused too often
 * nor too recently, not on a day another window already asked something.
 * `version` is the store's version as semver, or null when it cannot be
 * read (staging on Android); `versionKey` is what the refusals are counted
 * on (the semver, or the store's own identifier).
 */
export function shouldOfferUpdatePrompt(input: {
  native: boolean;
  outdated: boolean;
  installed: string | null;
  version: string | null;
  versionKey: string | null;
  /** The banner was closed for this very version: it was already answered. */
  bannerDismissed: boolean;
  state: UpdatePromptState | null;
  reviewRequestedToday: boolean;
  nudgeShownAt: string | null;
  now: Date;
}): boolean {
  if (!input.native || !input.outdated || !input.versionKey) return false;
  if (input.bannerDismissed) return false;
  if (updateKind(input.installed, input.version) !== "minor") return false;
  if (input.reviewRequestedToday || sameLocalDay(input.nudgeShownAt, input.now)) return false;
  const state = input.state;
  if (!state) return true;
  if (sameLocalDay(state.lastShownAt, input.now)) return false;
  if (!daysHavePassedSince(state.lastRefusedAt, input.now, UPDATE_SNOOZE_DAYS)) return false;
  if (state.version !== input.versionKey) return true;
  return state.refusals < UPDATE_MAX_REFUSALS_PER_VERSION;
}

/** The window shows for `versionKey`: written down before anything else. */
export function noteUpdatePromptShown(versionKey: string, now: Date = new Date()): void {
  const previous = updatePromptState.read();
  updatePromptState.write({
    version: versionKey,
    refusals: previous && previous.version === versionKey ? previous.refusals : 0,
    lastShownAt: now.toISOString(),
    lastRefusedAt: previous?.lastRefusedAt ?? null,
  });
}

/** « Plus tard », or Google's « Non merci ». */
export function noteUpdatePromptRefused(versionKey: string, now: Date = new Date()): void {
  const previous = updatePromptState.read();
  updatePromptState.write({
    version: versionKey,
    refusals: (previous && previous.version === versionKey ? previous.refusals : 0) + 1,
    lastShownAt: previous?.lastShownAt ?? now.toISOString(),
    lastRefusedAt: now.toISOString(),
  });
}

/** True when the window showed today: the store rating then waits. */
export function updatePromptShownToday(now: Date = new Date()): boolean {
  return sameLocalDay(updatePromptState.read()?.lastShownAt ?? null, now);
}

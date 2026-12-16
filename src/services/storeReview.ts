import { isNativeApp } from "../config/platform";
import { analyticsService } from "./analyticsService";
import { daysHavePassedSince, localDayKey } from "./dateService";
import { devicePreference } from "./devicePreference";
import { readNudgeState, usageDayCount } from "./feedbackNudge";
import { updatePromptState } from "./updatePrompt";

/**
 * The store's own rating window (App Store, Google Play), asked from inside
 * the app at a good moment.
 *
 * The system keeps the last word: on iOS the window shows at most three times
 * a year per person, Google applies a quota of its own, and neither says
 * whether it was shown nor whether the person rated. So the app only asks;
 * it never shows a screen of its own before (no « Do you like the app? »:
 * both stores forbid filtering who gets asked), and nothing waits on the
 * answer.
 *
 * When, from PostHog (app users, 60 days to 2026-12-15, see
 * docs/app-native.md, "Store rating"):
 *
 * - someone who has used the app on 5 different days is a regular: 72% of
 *   them come back on 10 days or more, against 50% after 3 days. Asking
 *   earlier asks people who are still trying the app;
 * - the good moment is right after a prayer or a text read for a minute or
 *   more, once back on a calm page (home, the Sidour list, the library):
 *   prayers are read for 73 seconds at the median, and 69% of those
 *   readings end on one of those pages. Never during a reading;
 * - or right after a task of « Mon parcours » is checked as done, the daily
 *   gesture of the most regular users.
 *
 * This module holds the rule and the memory; the moment itself (which page,
 * nothing open on top) is watched by composables/useStoreReviewPrompt.ts.
 */

/** Distinct days of use before the app asks. */
export const REVIEW_USAGE_DAYS_REQUIRED = 5;
/** Between two requests: the system limits them anyway, we stay well below. */
export const REVIEW_RETRY_DAYS = 120;
/** After that, the app never asks again. */
export const REVIEW_MAX_REQUESTS = 3;

/** What makes the moment a good one, sent with the event. */
export type ReviewTrigger = "reading" | "task_done";

export interface StoreReviewState {
  /** Number of requests made to the system. */
  requests: number;
  /** Last request (ISO), or null. */
  lastRequestedAt: string | null;
}

function parseState(raw: string | null): StoreReviewState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const p = parsed as Record<string, unknown>;
    return {
      requests: typeof p.requests === "number" && p.requests >= 0 ? p.requests : 0,
      lastRequestedAt: typeof p.lastRequestedAt === "string" ? p.lastRequestedAt : null,
    };
  } catch {
    return null;
  }
}

const reviewState = devicePreference<StoreReviewState>(
  "pj_store_review",
  parseState,
  JSON.stringify,
);

/** Same day, in the phone's own time zone. */
function sameLocalDay(iso: string | null, now: Date): boolean {
  if (!iso) return false;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return false;
  return localDayKey(at) === localDayKey(now);
}

/**
 * The rule: the app only, enough days of use, not too many requests already,
 * a long enough wait since the last one, and not on a day the « Tout se passe
 * bien ? » card or the update window already asked something (one question
 * a day is enough).
 */
export function shouldRequestStoreReview(input: {
  native: boolean;
  usageDays: number;
  state: StoreReviewState | null;
  nudgeShownAt: string | null;
  /** When the update window last showed (services/updatePrompt.ts). */
  updatePromptShownAt?: string | null;
  now: Date;
}): boolean {
  if (!input.native) return false;
  if (input.usageDays < REVIEW_USAGE_DAYS_REQUIRED) return false;
  if (sameLocalDay(input.nudgeShownAt, input.now)) return false;
  if (sameLocalDay(input.updatePromptShownAt ?? null, input.now)) return false;
  const state = input.state;
  if (!state) return true;
  if (state.requests >= REVIEW_MAX_REQUESTS) return false;
  return daysHavePassedSince(state.lastRequestedAt, input.now, REVIEW_RETRY_DAYS);
}

/** True when the app asked for a rating today: the support card then waits. */
export function storeReviewRequestedToday(now: Date = new Date()): boolean {
  return sameLocalDay(reviewState.read()?.lastRequestedAt ?? null, now);
}

/** The rule applied to this device, now. */
export function storeReviewWanted(now: Date = new Date()): boolean {
  return shouldRequestStoreReview({
    native: isNativeApp,
    usageDays: usageDayCount(),
    state: reviewState.read(),
    nudgeShownAt: readNudgeState()?.lastShownAt ?? null,
    updatePromptShownAt: updatePromptState.read()?.lastShownAt ?? null,
    now,
  });
}

/**
 * Asks the system for its rating window. The request is written down first:
 * on iOS the plugin's promise may never settle (no active window scene), and
 * a request made must count even then. Nothing waits on it.
 */
export async function requestStoreReview(trigger: ReviewTrigger): Promise<void> {
  const previous = reviewState.read();
  const requests = (previous?.requests ?? 0) + 1;
  reviewState.write({ requests, lastRequestedAt: new Date().toISOString() });
  analyticsService.capture("store_review_requested", {
    trigger,
    usage_days: usageDayCount(),
    request_count: requests,
  });
  try {
    // Destructured on the spot: a plugin never goes through a promise
    // (docs/app-native.md).
    const { AppReview } = await import("@capawesome/capacitor-app-review");
    await AppReview.requestReview();
  } catch {
    // Store missing (sideloaded build), old system: nothing to show.
  }
}

/** Restores the memory from the native preferences, as feedbackNudge does. */
export async function restoreStoreReview(): Promise<void> {
  await reviewState.restore();
}

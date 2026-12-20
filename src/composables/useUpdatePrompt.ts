import { shallowRef, watch } from "vue";
import type { Router } from "vue-router";
import { appPlatform, isNativeApp } from "../config/platform";
import { analyticsService } from "../services/analyticsService";
import {
  appUpdateService,
  latestStoreCheck,
  readDismissed,
  updateDownloaded,
} from "../services/appUpdateService";
import { readNudgeState } from "../services/feedbackNudge";
import { storeReviewRequestedToday } from "../services/storeReview";
import {
  noteUpdatePromptRefused,
  noteUpdatePromptShown,
  shouldOfferUpdatePrompt,
  updateKind,
  updatePromptState,
} from "../services/updatePrompt";
import { onConsentChange } from "./useConsent";
import { isFeedbackOpen } from "./useFeedback";
import { isOnboardingOpen } from "./useOnboarding";
import { isQuietMoment, PROMPT_DELAY_MS } from "./useStoreReviewPrompt";
import { isWhatsNewOpen } from "./useWhatsNew";

/**
 * What the app shows when the store has a newer version, by kind of update
 * (services/updatePrompt.ts). A patch keeps the banner alone.
 *
 * A major update is required: as soon as the store has answered, whatever
 * the page, Google's immediate flow on Android (its full screen that
 * installs the update), and where it cannot run or the person backs out of
 * it, the app's own screen (components/AppUpdateRequired.vue) covers the
 * app with only « Mettre à jour », which opens the store. Every launch, no
 * pacing: the app does not go on in that version.
 *
 * A minor update is offered in a window at the foot of the screen:
 *
 * - Android: Google's own sheet for a flexible update (the Play In-App
 *   Updates API), the same family as the rating window. Accepted, the update
 *   downloads in the background while the person goes on; once it is there,
 *   the app's window offers the restart that installs it. Where Google
 *   cannot show its sheet, the app's window takes its place and opens the
 *   Play listing.
 * - iOS: Apple has no such sheet, so the app's window opens the App Store
 *   listing.
 *
 * It waits for a calm page with nothing on top, like the rating window, and
 * a short pause there: never over a reading, the introduction, the consent
 * banner or the « Nouveautés » video.
 */

export type UpdateSheetMode = "available" | "ready";

/** The app's own window: what it offers, or null when closed. */
export const updateSheet = shallowRef<UpdateSheetMode | null>(null);

/** A major update is out: the app's screen covers everything. */
export const updateRequired = shallowRef(false);

/** « Mettre à jour » on the screen of a major update: the store opens. */
export function answerRequiredUpdate(): void {
  analyticsService.capture("app_update_prompt_answered", {
    flow: "required",
    answer: "update",
    store_version: currentKey(),
  });
  appUpdateService.openStore("required");
}

/** The store has a major update for this phone. */
function majorUpdateOut(): boolean {
  const check = latestStoreCheck.value;
  if (!check?.outdated) return false;
  return updateKind(check.installed, check.semver ?? null) === "major";
}

/** The key the refusals are counted on: the store's own identifier. */
function currentKey(): string | null {
  return latestStoreCheck.value?.version ?? null;
}

function ruleHolds(now: Date = new Date()): boolean {
  const check = latestStoreCheck.value;
  if (!check) return false;
  return shouldOfferUpdatePrompt({
    native: isNativeApp,
    // A downloaded update is still one to offer, as its restart.
    outdated: check.outdated || updateDownloaded.value,
    installed: check.installed,
    version: check.semver ?? null,
    versionKey: check.version,
    bannerDismissed: check.version !== null && readDismissed() === check.version,
    state: updatePromptState.read(),
    reviewRequestedToday: storeReviewRequestedToday(now),
    nudgeShownAt: readNudgeState()?.lastShownAt ?? null,
    now,
  });
}

/** « Plus tard », from either window. */
export function answerUpdateLater(): void {
  const mode = updateSheet.value;
  updateSheet.value = null;
  const key = currentKey();
  if (key) noteUpdatePromptRefused(key);
  analyticsService.capture("app_update_prompt_answered", {
    flow: mode === "ready" ? "ready" : "sheet",
    answer: "later",
    store_version: key,
  });
}

/** « Mettre à jour » or « Redémarrer ». */
export function answerUpdateNow(): void {
  const mode = updateSheet.value;
  updateSheet.value = null;
  analyticsService.capture("app_update_prompt_answered", {
    flow: mode === "ready" ? "ready" : "sheet",
    answer: "update",
    store_version: currentKey(),
  });
  if (mode === "ready") appUpdateService.completeFlexibleUpdate();
  else appUpdateService.openStore("sheet");
}

/** Starts watching; gives back what stops it (the app never does, tests do). */
export function useUpdatePrompt(router: Router): () => void {
  if (!isNativeApp) return () => {};
  void updatePromptState.restore();

  let timer: number | null = null;
  /** Google's sheet is on screen: nothing else starts meanwhile. */
  let flowRunning = false;
  /** The person said yes in Google's sheet during this session. */
  let acceptedNow = false;
  /** The restart was offered during this session. */
  let readyOffered = false;
  /** The required update was handled during this session. */
  let requiredHandled = false;

  async function requireUpdate(): Promise<void> {
    requiredHandled = true;
    const check = latestStoreCheck.value;
    if (appPlatform === "android" && check?.immediateAllowed) {
      analyticsService.capture("app_update_prompt_shown", {
        flow: "play_immediate",
        store_version: currentKey(),
        installed_version: check.installed,
      });
      flowRunning = true;
      const answer = await appUpdateService.performImmediateUpdate();
      flowRunning = false;
      // Accepted, Google installs and restarts the app: nothing more to do.
      if (answer === "accepted") return;
    }
    analyticsService.capture("app_update_prompt_shown", {
      flow: "required",
      store_version: currentKey(),
      installed_version: check?.installed ?? null,
    });
    updateSheet.value = null;
    updateRequired.value = true;
  }

  function show(mode: UpdateSheetMode, flow: string): void {
    const key = currentKey();
    if (key) noteUpdatePromptShown(key);
    const check = latestStoreCheck.value;
    analyticsService.capture("app_update_prompt_shown", {
      flow,
      store_version: key,
      installed_version: check?.installed ?? null,
    });
    if (mode === "ready") readyOffered = true;
    if (flow !== "play_flexible") updateSheet.value = mode;
  }

  async function offer(): Promise<void> {
    if (updateDownloaded.value && appPlatform === "android") {
      // Just accepted in Google's sheet: the restart follows, whatever the
      // pacing (the person already said yes).
      if (readyOffered || (!acceptedNow && !ruleHolds())) return;
      show("ready", "ready");
      return;
    }
    if (!ruleHolds()) return;
    const check = latestStoreCheck.value;
    if (appPlatform === "android" && check?.flexibleAllowed) {
      show("available", "play_flexible");
      flowRunning = true;
      const answer = await appUpdateService.startFlexibleUpdate();
      flowRunning = false;
      const key = currentKey();
      if (answer === "accepted") {
        acceptedNow = true;
        analyticsService.capture("app_update_prompt_answered", {
          flow: "play_flexible",
          answer: "update",
          store_version: key,
        });
        return;
      }
      if (answer === "refused") {
        if (key) noteUpdatePromptRefused(key);
        analyticsService.capture("app_update_prompt_answered", {
          flow: "play_flexible",
          answer: "later",
          store_version: key,
        });
        return;
      }
      // Google could not show its sheet: the app's own window instead.
      updateSheet.value = "available";
      return;
    }
    show("available", "sheet");
  }

  function attempt(): void {
    if (flowRunning || updateRequired.value) return;
    if (!latestStoreCheck.value) return;
    if (majorUpdateOut()) {
      if (!requiredHandled) void requireUpdate();
      return;
    }
    if (timer !== null || updateSheet.value) return;
    if (!isQuietMoment(router.currentRoute.value)) return;
    const path = router.currentRoute.value.fullPath;
    timer = window.setTimeout(() => {
      timer = null;
      if (router.currentRoute.value.fullPath !== path) return;
      if (!isQuietMoment(router.currentRoute.value)) return;
      void offer();
    }, PROMPT_DELAY_MS);
  }

  const removeAfterEach = router.afterEach(() => attempt());
  // The store's answer, a finished download, or what stood in the way going
  // away (the introduction, the video, the form, the consent banner).
  const stopWatch = watch(
    [latestStoreCheck, updateDownloaded, isOnboardingOpen, isWhatsNewOpen, isFeedbackOpen],
    () => attempt(),
  );
  const stopConsent = onConsentChange(() => attempt());

  return () => {
    stopWatch();
    stopConsent();
    removeAfterEach();
    if (timer !== null) window.clearTimeout(timer);
  };
}

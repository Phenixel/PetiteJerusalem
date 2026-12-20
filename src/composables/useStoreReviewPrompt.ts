import { watch } from "vue";
import type { RouteLocationNormalized, Router } from "vue-router";
import { isNativeApp } from "../config/platform";
import { isHomeRouteName } from "../router/homeRoute";
import { getConsentChoice } from "./useConsent";
import { isFeedbackOpen } from "./useFeedback";
import { isOnboardingOpen } from "./useOnboarding";
import { hasOpenOverlay } from "./useOverlayStack";
import { isWhatsNewOpen } from "./useWhatsNew";
import { requestStoreReview, restoreStoreReview, storeReviewWanted } from "../services/storeReview";
import { noteReviewMoment, pendingReviewMoment } from "../services/storeReviewMoment";

/**
 * Watches for the good moment to ask for a store rating (the rule itself is
 * in services/storeReview.ts).
 *
 * A moment is noted when a reading of at least a minute ends (time spent with
 * the app in the foreground, consecutive texts added up) or when a task of
 * « Mon parcours » is checked as done. It is honoured on the next calm page:
 * the home page, the Sidour list or the library, after a short pause, with
 * nothing open on top. Leaving for another text keeps it waiting; it is
 * forgotten after a while, or with the app.
 */

/** The pages one reads on: never asked there. */
const READING_ROUTES = new Set([
  "etude-reading",
  "etude-reading-section",
  "text-reading",
  "text-reading-section",
  "session-reading",
  "daily-reading",
  "chnei-mikra",
  "tehilim-day",
]);

/** Where a reading usually ends (PostHog: 69% of them), and where it is calm. */
const CALM_ROUTES = new Set(["study", "study-corpus", "sidour"]);

/** A reading counts from a minute in the foreground. */
export const MIN_READING_MS = 60 * 1000;
/** The time to land on the page before the system window shows. */
export const PROMPT_DELAY_MS = 1500;
/** A moment left unused this long no longer says anything. */
export const MOMENT_TTL_MS = 10 * 60 * 1000;

export function isReadingRoute(route: Pick<RouteLocationNormalized, "name">): boolean {
  return READING_ROUTES.has(String(route.name ?? ""));
}

/** The home page, or one of the calm pages above. */
export function isCalmRoute(route: Pick<RouteLocationNormalized, "name">): boolean {
  return isHomeRouteName(route.name) || CALM_ROUTES.has(String(route.name ?? ""));
}

/**
 * Nothing in the way of a window of the app's own: the app in the
 * foreground, no introduction, no open window, no support form, no
 * « Nouveautés » video, the consent banner answered, on a calm page. The
 * update window (composables/useUpdatePrompt.ts) waits for the same.
 */
export function isQuietMoment(route: Pick<RouteLocationNormalized, "name">): boolean {
  return (
    !document.hidden &&
    !isOnboardingOpen.value &&
    !hasOpenOverlay() &&
    !isFeedbackOpen.value &&
    !isWhatsNewOpen.value &&
    getConsentChoice() !== null &&
    isCalmRoute(route)
  );
}

/** Time spent on reading pages in a row, the app in the foreground only. */
function readingClock() {
  let startedAt: number | null = null;
  let hiddenSince: number | null = null;
  let hiddenMs = 0;

  function onVisibility(): void {
    if (startedAt === null) return;
    if (document.hidden) hiddenSince = Date.now();
    else if (hiddenSince !== null) {
      hiddenMs += Date.now() - hiddenSince;
      hiddenSince = null;
    }
  }
  document.addEventListener("visibilitychange", onVisibility);

  return {
    dispose() {
      document.removeEventListener("visibilitychange", onVisibility);
    },
    start() {
      if (startedAt !== null) return;
      startedAt = Date.now();
      hiddenSince = document.hidden ? startedAt : null;
      hiddenMs = 0;
    },
    /** Stops the clock and gives what it measured. */
    stop(): number {
      if (startedAt === null) return 0;
      const now = Date.now();
      const hidden = hiddenMs + (hiddenSince !== null ? now - hiddenSince : 0);
      const spent = now - startedAt - hidden;
      startedAt = null;
      hiddenSince = null;
      hiddenMs = 0;
      return Math.max(0, spent);
    },
  };
}

/** Starts watching; gives back what stops it (the app never does, tests do). */
export function useStoreReviewPrompt(router: Router): () => void {
  if (!isNativeApp) return () => {};
  void restoreStoreReview();

  const clock = readingClock();
  let timer: number | null = null;

  const quiet = () => isQuietMoment(router.currentRoute.value);

  function attempt(): void {
    const moment = pendingReviewMoment.value;
    if (!moment || timer !== null) return;
    if (Date.now() - moment.at > MOMENT_TTL_MS) {
      pendingReviewMoment.value = null;
      return;
    }
    if (!isCalmRoute(router.currentRoute.value)) return;
    const path = router.currentRoute.value.fullPath;
    timer = window.setTimeout(() => {
      timer = null;
      const current = pendingReviewMoment.value;
      if (!current || router.currentRoute.value.fullPath !== path || !quiet()) return;
      pendingReviewMoment.value = null;
      if (!storeReviewWanted()) return;
      void requestStoreReview(current.trigger);
    }, PROMPT_DELAY_MS);
  }

  const removeAfterEach = router.afterEach((to, from) => {
    if (isReadingRoute(to)) {
      clock.start();
      return;
    }
    if (isReadingRoute(from) && clock.stop() >= MIN_READING_MS) noteReviewMoment("reading");
    attempt();
  });

  // A task checked as done (services/parcours/tracking.ts) notes its moment
  // there; on the home page, it can be honoured right away.
  const stopWatch = watch(pendingReviewMoment, () => attempt());

  return () => {
    stopWatch();
    removeAfterEach();
    clock.dispose();
    if (timer !== null) window.clearTimeout(timer);
  };
}

import { shallowRef, watch } from "vue";
import type { Router } from "vue-router";
import { isNativeApp } from "../config/platform";
import { analyticsService } from "../services/analyticsService";
import { devicePreference } from "../services/devicePreference";
import type { OfflineBook } from "../services/offlineLibraryService";
import { storeReviewRequestedToday } from "../services/storeReview";
import { updatePromptShownToday } from "../services/updatePrompt";
import { onConsentChange } from "./useConsent";
import { isFeedbackOpen } from "./useFeedback";
import { isOnboardingOpen } from "./useOnboarding";
import { isQuietMoment, PROMPT_DELAY_MS } from "./useStoreReviewPrompt";
import { updateRequired } from "./useUpdatePrompt";
import { isWhatsNewOpen } from "./useWhatsNew";

/**
 * « New translations are ready »: a book is downloaded once, and what joins it
 * afterwards (a translation, a commentary) was only seen by those who read
 * online. The app offers it in a window at the foot of the screen
 * (components/AdditionsSheet.vue), to whoever has downloaded such a book.
 *
 * Nothing downloads without a yes. « Plus tard » is remembered with the files
 * it was said about: the window only comes back for others, and the library
 * keeps offering these (LibraryOfflineRow). It waits for the same calm page as
 * the update window, after it, and never on a day the app has already asked
 * for something else.
 */

/** The books whose additions are offered, or null when the window is closed. */
export const additionsSheet = shallowRef<OfflineBook[] | null>(null);

/** The update window goes first, on the same page. */
export const ADDITIONS_DELAY_MS = 2 * PROMPT_DELAY_MS;

function parsePaths(raw: string | null): string[] | null {
  try {
    const paths: unknown = JSON.parse(raw ?? "null");
    return Array.isArray(paths) ? paths.filter((path) => typeof path === "string") : null;
  } catch {
    return null;
  }
}

/** The files « Plus tard » was said about. */
const declinedAdditions = devicePreference<string[]>(
  "pj_offline_additions_declined",
  parsePaths,
  JSON.stringify,
);

/** The library's service, loaded on demand: it carries the whole catalog. */
const library = () => import("../services/offlineLibraryService");

/** « Plus tard », or the window closed any other way. */
export async function declineAdditions(): Promise<void> {
  const books = additionsSheet.value;
  additionsSheet.value = null;
  if (!books) return;
  analyticsService.capture("offline_additions_answered", {
    answer: "later",
    books_count: books.length,
  });
  const { additionPathsOf } = await library();
  declinedAdditions.write(additionPathsOf(books));
}

/** « Télécharger »: the books to complete, the window closed. */
export function acceptAdditions(): OfflineBook[] {
  const books = additionsSheet.value ?? [];
  additionsSheet.value = null;
  analyticsService.capture("offline_additions_answered", {
    answer: "download",
    books_count: books.length,
  });
  return books;
}

/** Starts watching; gives back what stops it (the app never does, tests do). */
export function useAdditionsPrompt(router: Router): () => void {
  if (!isNativeApp) return () => {};

  let timer: number | null = null;
  /** Offered once per session, whatever the answer. */
  let settled = false;
  /** Stops waiting for the downloads under way. */
  let stopWaiting: (() => void) | null = null;
  const restored = declinedAdditions.read() ? null : declinedAdditions.restore();

  const quiet = () => isQuietMoment(router.currentRoute.value) && !updateRequired.value;

  async function offer(): Promise<void> {
    if (!navigator.onLine || storeReviewRequestedToday() || updatePromptShownToday()) return;
    const [
      { additionPathsOf, booksWithAdditions, downloadingPaths, remainingBytesOfBooks },
      store,
    ] = await Promise.all([library(), import("../services/offlineTextStore"), restored]);
    await store.ensureManifestLoaded();
    if (settled) return;
    // A download under way: its books are not whole yet. At launch it is
    // often the corrected texts coming in, so this waits for the end of them.
    if (downloadingPaths.size > 0) {
      stopWaiting?.();
      stopWaiting = watch(
        () => downloadingPaths.size,
        (left) => {
          if (left > 0) return;
          stopWaiting?.();
          stopWaiting = null;
          attempt();
        },
      );
      return;
    }
    const books = booksWithAdditions();
    const declined = new Set(declinedAdditions.read());
    if (additionPathsOf(books).every((path) => declined.has(path))) {
      settled = true;
      return;
    }
    if (!quiet()) return;
    settled = true;
    analyticsService.capture("offline_additions_shown", {
      books_count: books.length,
      size_bytes: remainingBytesOfBooks(books),
    });
    additionsSheet.value = books;
  }

  function attempt(): void {
    if (settled || timer !== null || !quiet()) return;
    const path = router.currentRoute.value.fullPath;
    timer = window.setTimeout(() => {
      timer = null;
      if (router.currentRoute.value.fullPath !== path || !quiet()) return;
      offer().catch((error: unknown) => console.warn("Additions not offered:", error));
    }, ADDITIONS_DELAY_MS);
  }

  const removeAfterEach = router.afterEach(() => attempt());
  // What stood in the way going away: the introduction, the video, the form,
  // the consent banner.
  const stopWatch = watch([isOnboardingOpen, isWhatsNewOpen, isFeedbackOpen], () => attempt());
  const stopConsent = onConsentChange(() => attempt());
  // The page the app opened on: reached before this was listening (main.ts
  // mounts the app once the first route is there).
  attempt();

  return () => {
    stopWatch();
    stopWaiting?.();
    stopConsent();
    removeAfterEach();
    if (timer !== null) window.clearTimeout(timer);
  };
}

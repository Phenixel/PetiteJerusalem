import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactive, type Ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * The window that offers what has joined the downloaded books since: once, on
 * a calm page, never without a connection nor on a day the app asked for
 * something else, and « Plus tard » holds for the files it was said about.
 */

const { capture, state } = vi.hoisted(() => ({
  capture: vi.fn(),
  state: {
    additions: new Map<string, string[]>(),
    reviewToday: false,
    updateToday: false,
  },
}));
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: () => Promise.resolve({ value: null }),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture } }));
vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "ios" }));
vi.mock("../composables/useConsent", () => ({
  getConsentChoice: () => "granted",
  onConsentChange: () => () => {},
}));
vi.mock("../composables/useOnboarding", async () => {
  const { ref } = await import("vue");
  return { isOnboardingOpen: ref(false) };
});
vi.mock("../services/storeReview", async (original) => ({
  ...(await original<object>()),
  storeReviewRequestedToday: () => state.reviewToday,
}));
vi.mock("../services/updatePrompt", async (original) => ({
  ...(await original<object>()),
  updatePromptShownToday: () => state.updateToday,
}));
vi.mock("../services/offlineTextStore", () => ({ ensureManifestLoaded: () => Promise.resolve() }));
const downloading = reactive(new Set<string>());
vi.mock("../services/offlineLibraryService", () => ({
  booksWithAdditions: () => [...state.additions.keys()].map((path) => ({ path })),
  additionPathsOf: (books: { path: string }[]) =>
    books.flatMap(({ path }) => state.additions.get(path) ?? []),
  remainingBytesOfBooks: () => 1024,
  downloadingPaths: downloading,
}));

import {
  acceptAdditions,
  additionsSheet,
  ADDITIONS_DELAY_MS,
  declineAdditions,
  useAdditionsPrompt,
} from "../composables/useAdditionsPrompt";
import { isOnboardingOpen as readonlyOpen } from "../composables/useOnboarding";
import { PROMPT_DELAY_MS } from "../composables/useStoreReviewPrompt";

/** Replaced by a plain ref above. */
const isOnboardingOpen = readonlyOpen as unknown as Ref<boolean>;
const online = vi.spyOn(navigator, "onLine", "get");
let stop = () => {};

/** Opens the app on a page, and lets the pause go by. */
async function launch(path = "/bibliotheque") {
  stop();
  additionsSheet.value = null;
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/bibliotheque", name: "study", component: page },
      { path: "/lecture", name: "text-reading", component: page },
    ],
  });
  // As in main.ts: the app only mounts once its first page is there.
  await router.push(path);
  stop = useAdditionsPrompt(router);
  await vi.advanceTimersByTimeAsync(ADDITIONS_DELAY_MS + 10);
  await vi.dynamicImportSettled();
  return router;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  capture.mockClear();
  online.mockReturnValue(true);
  isOnboardingOpen.value = false;
  Object.assign(state, { reviewToday: false, updateToday: false });
  downloading.clear();
  state.additions = new Map([["/texts/tanakh/264.json", ["/fr/rashi/264.json"]]]);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("the new translations of the downloaded books", () => {
  it("are offered on a calm page, after the update window", async () => {
    expect(ADDITIONS_DELAY_MS).toBeGreaterThan(PROMPT_DELAY_MS);
    await launch();
    expect(additionsSheet.value).toEqual([{ path: "/texts/tanakh/264.json" }]);
    expect(capture).toHaveBeenCalledWith("offline_additions_shown", {
      books_count: 1,
      size_bytes: 1024,
    });
    expect(acceptAdditions()).toHaveLength(1);
    expect(additionsSheet.value).toBeNull();
  });

  it("wait for the end of a reading", async () => {
    const router = await launch("/lecture");
    expect(additionsSheet.value).toBeNull();
    await router.push("/bibliotheque");
    await vi.advanceTimersByTimeAsync(ADDITIONS_DELAY_MS + 10);
    expect(additionsSheet.value).not.toBeNull();
  });

  it.each([
    ["nothing is new", () => state.additions.clear()],
    ["there is no connection", () => online.mockReturnValue(false)],
    ["a download is under way", () => downloading.add("/texts/tanakh/264.json")],
    ["the rating was asked for today", () => (state.reviewToday = true)],
    ["an update was offered today", () => (state.updateToday = true)],
    ["the introduction is open", () => (isOnboardingOpen.value = true)],
  ])("are not offered when %s", async (_, given) => {
    given();
    await launch();
    expect(additionsSheet.value).toBeNull();
  });

  // The corrected texts come in at launch, just when the window would open.
  it("wait for the downloads under way, then are offered on the same page", async () => {
    downloading.add("/texts/tanakh/264.json").add("/texts/tanakh/265.json");
    await launch();
    downloading.delete("/texts/tanakh/264.json");
    await vi.advanceTimersByTimeAsync(ADDITIONS_DELAY_MS + 10);
    expect(additionsSheet.value).toBeNull();
    downloading.delete("/texts/tanakh/265.json");
    await vi.advanceTimersByTimeAsync(ADDITIONS_DELAY_MS + 10);
    expect(additionsSheet.value).not.toBeNull();
  });

  it("« Plus tard » holds at the next launches, until something else joins them", async () => {
    await launch();
    await declineAdditions();
    expect(additionsSheet.value).toBeNull();
    await launch();
    expect(additionsSheet.value).toBeNull();

    state.additions.set("/texts/mishna/avot.json", ["/fr/mishna-meforshim/avot.json"]);
    await launch();
    expect(additionsSheet.value).toHaveLength(2);
  });
});

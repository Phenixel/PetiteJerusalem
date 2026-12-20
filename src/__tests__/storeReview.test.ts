import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * The store's rating window: the rule (regular users only, rare, never the
 * day the support card asked), and the moment (after a reading of a minute
 * or a task done, once back on a calm page, never during a reading).
 */

const { requestReview, capture } = vi.hoisted(() => ({
  requestReview: vi.fn(() => Promise.resolve()),
  capture: vi.fn(),
}));
vi.mock("@capawesome/capacitor-app-review", () => ({
  AppReview: { requestReview: () => requestReview() },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture } }));
vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "ios" }));
vi.mock("../composables/useConsent", () => ({ getConsentChoice: () => "granted" }));
vi.mock("../composables/useOnboarding", () => ({ isOnboardingOpen: { value: false } }));

import {
  requestStoreReview,
  REVIEW_MAX_REQUESTS,
  REVIEW_RETRY_DAYS,
  REVIEW_USAGE_DAYS_REQUIRED,
  shouldRequestStoreReview,
  storeReviewRequestedToday,
} from "../services/storeReview";
import { noteReviewMoment, pendingReviewMoment } from "../services/storeReviewMoment";
import {
  isCalmRoute,
  isReadingRoute,
  MIN_READING_MS,
  MOMENT_TTL_MS,
  PROMPT_DELAY_MS,
  useStoreReviewPrompt,
} from "../composables/useStoreReviewPrompt";
import { recordUsageDay } from "../services/feedbackNudge";
import { localDayKey } from "../services/dateService";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-15T10:00:00");

function rule(over: Partial<Parameters<typeof shouldRequestStoreReview>[0]> = {}) {
  return shouldRequestStoreReview({
    native: true,
    usageDays: REVIEW_USAGE_DAYS_REQUIRED,
    state: null,
    nudgeShownAt: null,
    now,
    ...over,
  });
}

describe("shouldRequestStoreReview", () => {
  it("asks only in the app", () => {
    expect(rule({ native: false })).toBe(false);
    expect(rule()).toBe(true);
  });

  it("waits for regular use, counted in distinct days", () => {
    expect(rule({ usageDays: REVIEW_USAGE_DAYS_REQUIRED - 1 })).toBe(false);
    expect(rule({ usageDays: 10 })).toBe(true);
  });

  it("leaves a long wait between two requests", () => {
    const recent = new Date(now.getTime() - (REVIEW_RETRY_DAYS - 1) * DAY).toISOString();
    const old = new Date(now.getTime() - REVIEW_RETRY_DAYS * DAY).toISOString();
    expect(rule({ state: { requests: 1, lastRequestedAt: recent } })).toBe(false);
    expect(rule({ state: { requests: 1, lastRequestedAt: old } })).toBe(true);
  });

  it("stops for good after a few requests", () => {
    const old = new Date(now.getTime() - 400 * DAY).toISOString();
    expect(rule({ state: { requests: REVIEW_MAX_REQUESTS, lastRequestedAt: old } })).toBe(false);
  });

  it("does not ask the day the support card already asked", () => {
    expect(rule({ nudgeShownAt: now.toISOString() })).toBe(false);
    expect(rule({ nudgeShownAt: new Date(now.getTime() - DAY).toISOString() })).toBe(true);
  });
});

describe("requestStoreReview", () => {
  beforeEach(() => {
    localStorage.clear();
    requestReview.mockClear();
    capture.mockClear();
  });

  it("writes the request down, tells PostHog, then asks the system", async () => {
    for (let d = 1; d <= 6; d++) recordUsageDay(`2026-12-0${d}`);
    await requestStoreReview("reading");
    expect(JSON.parse(localStorage.getItem("pj_store_review") ?? "{}").requests).toBe(1);
    expect(storeReviewRequestedToday()).toBe(true);
    expect(capture).toHaveBeenCalledWith("store_review_requested", {
      trigger: "reading",
      usage_days: 6,
      request_count: 1,
    });
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("counts the request even when the plugin fails", async () => {
    requestReview.mockImplementationOnce(() => Promise.reject(new Error("no store")));
    await requestStoreReview("task_done");
    expect(JSON.parse(localStorage.getItem("pj_store_review") ?? "{}").requests).toBe(1);
  });
});

describe("routes", () => {
  it("never treats a reading page as calm", () => {
    for (const name of ["etude-reading", "text-reading-section", "tehilim-day", "chnei-mikra"]) {
      expect(isReadingRoute({ name })).toBe(true);
      expect(isCalmRoute({ name })).toBe(false);
    }
  });

  it("recognizes where readings end: home, the Sidour list, the library", () => {
    for (const name of ["home", "home-en", "home-he", "sidour", "study", "study-corpus"]) {
      expect(isCalmRoute({ name })).toBe(true);
    }
    expect(isCalmRoute({ name: "zmanim" })).toBe(false);
    expect(isCalmRoute({ name: "homework" })).toBe(false);
  });
});

describe("useStoreReviewPrompt", () => {
  const Empty = { template: "<div />" };

  function makeRouter() {
    return createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", name: "home", component: Empty },
        { path: "/sidour", name: "sidour", component: Empty },
        { path: "/horaires", name: "zmanim", component: Empty },
        { path: "/bibliotheque/:corpus/:slug", name: "etude-reading", component: Empty },
      ],
    });
  }

  let router: ReturnType<typeof makeRouter>;
  let stop: () => void;

  beforeEach(async () => {
    vi.useFakeTimers({ now });
    localStorage.clear();
    // A regular: six days of use.
    for (let d = 0; d < 6; d++) recordUsageDay(localDayKey(new Date(now.getTime() - d * DAY)));
    requestReview.mockClear();
    capture.mockClear();
    pendingReviewMoment.value = null;
    router = makeRouter();
    stop = useStoreReviewPrompt(router);
    await router.push("/");
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  async function read(ms: number, after = "/sidour") {
    await router.push("/bibliotheque/sidour/chaharit");
    vi.advanceTimersByTime(ms);
    await router.push(after);
  }

  it("asks after a prayer read for a minute, once back on the Sidour list", async () => {
    await read(MIN_READING_MS);
    expect(requestReview).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(
      "store_review_requested",
      expect.objectContaining({ trigger: "reading" }),
    );
  });

  it("does not ask after a reading too short", async () => {
    await read(MIN_READING_MS - 1000);
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS * 2);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("adds up texts read one after the other", async () => {
    await router.push("/bibliotheque/tehilim/1");
    vi.advanceTimersByTime(MIN_READING_MS / 2);
    await router.push("/bibliotheque/tehilim/2");
    vi.advanceTimersByTime(MIN_READING_MS / 2);
    await router.push("/");
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("waits for a calm page, and gives up on a moment too old", async () => {
    await read(MIN_READING_MS, "/horaires");
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).not.toHaveBeenCalled();
    vi.advanceTimersByTime(MOMENT_TTL_MS + 1);
    await router.push("/");
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("does not ask if the person left the page before the pause ended", async () => {
    await read(MIN_READING_MS, "/sidour");
    await router.push("/bibliotheque/sidour/minha");
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("asks on the home page right after a task is checked there", async () => {
    noteReviewMoment("task_done");
    await nextTick();
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("asks only once, then waits months", async () => {
    await read(MIN_READING_MS);
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    await read(MIN_READING_MS);
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("never asks someone still discovering the app", async () => {
    localStorage.clear();
    recordUsageDay(localDayKey(now));
    await read(MIN_READING_MS * 5);
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS);
    expect(requestReview).not.toHaveBeenCalled();
  });
});

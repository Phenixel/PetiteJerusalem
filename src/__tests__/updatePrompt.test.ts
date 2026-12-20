import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * What the app shows for a store update, by kind: a major one is required
 * (Google's immediate flow, then the app's screen), a minor one is offered in
 * the window at the foot of the screen (« Plus tard » remembered, one window
 * a day; Google's sheet on Android, the app's window on iOS), a patch keeps
 * the banner alone.
 */

const { capture, platform, plugin } = vi.hoisted(() => ({
  capture: vi.fn(),
  platform: { value: "ios" },
  plugin: {
    startFlexibleUpdate: vi.fn(() => Promise.resolve({ code: 0 })),
    performImmediateUpdate: vi.fn(() => Promise.resolve({ code: 0 })),
    getAppUpdateInfo: vi.fn(() => Promise.resolve({})),
    completeFlexibleUpdate: vi.fn(() => Promise.resolve()),
    openAppStore: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock("@capawesome/capacitor-app-update", () => ({
  AppUpdate: plugin,
  AppUpdateResultCode: { OK: 0, CANCELED: 1, FAILED: 2 },
  AppUpdateAvailability: { UPDATE_AVAILABLE: 2 },
  FlexibleUpdateInstallStatus: { DOWNLOADED: 11 },
}));
// Native preferences: nothing kept between tests, the localStorage does it.
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: () => Promise.resolve({ value: null }),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture } }));
vi.mock("../config/platform", () => ({
  isNativeApp: true,
  get appPlatform() {
    return platform.value;
  },
}));
vi.mock("../composables/useConsent", () => ({
  getConsentChoice: () => "granted",
  onConsentChange: () => () => {},
}));
vi.mock("../composables/useOnboarding", async () => {
  const { ref } = await import("vue");
  return { isOnboardingOpen: ref(false) };
});

import {
  noteUpdatePromptRefused,
  noteUpdatePromptShown,
  shouldOfferUpdatePrompt,
  UPDATE_MAX_REFUSALS_PER_VERSION,
  UPDATE_SNOOZE_DAYS,
  updatePromptShownToday,
  updateKind,
  updatePromptState,
  versionFromPlayCode,
} from "../services/updatePrompt";
import { shouldRequestStoreReview } from "../services/storeReview";
import { latestStoreCheck, updateDownloaded } from "../services/appUpdateService";
import {
  answerRequiredUpdate,
  answerUpdateLater,
  answerUpdateNow,
  updateRequired,
  updateSheet,
  useUpdatePrompt,
} from "../composables/useUpdatePrompt";
import { PROMPT_DELAY_MS } from "../composables/useStoreReviewPrompt";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-15T10:00:00");

describe("versionFromPlayCode", () => {
  it("reads back the version the release workflow encoded", () => {
    // deploy-android.yml: MAJ * 1000000 + MIN * 10000 + PAT * 100.
    expect(versionFromPlayCode("4010100")).toBe("4.1.1");
    expect(versionFromPlayCode(3100900)).toBe("3.10.9");
    expect(versionFromPlayCode("10000000")).toBe("10.0.0");
  });

  it("gives nothing for the staging app's small codes, or for garbage", () => {
    expect(versionFromPlayCode("1284")).toBeNull();
    expect(versionFromPlayCode("abc")).toBeNull();
    expect(versionFromPlayCode(null)).toBeNull();
  });
});

describe("updateKind", () => {
  it("names the first number that changes", () => {
    expect(updateKind("4.1.1", "5.0.0")).toBe("major");
    expect(updateKind("3.10.11", "4.0.0")).toBe("major");
    expect(updateKind("4.0.4", "4.1.0")).toBe("minor");
    expect(updateKind("4.0.3", "4.0.4")).toBe("patch");
    expect(updateKind("v4.1.0-3-gabc1234", "4.1.1")).toBe("patch");
    expect(updateKind("4.1", "4.1.2")).toBe("patch");
  });

  it("counts an unreadable store version as minor (staging), not an unreadable install", () => {
    expect(updateKind("4.1.1", null)).toBe("minor");
    expect(updateKind(null, "4.1.1")).toBeNull();
    expect(updateKind("4.1.1", "latest")).toBeNull();
  });
});

function rule(over: Partial<Parameters<typeof shouldOfferUpdatePrompt>[0]> = {}) {
  return shouldOfferUpdatePrompt({
    native: true,
    outdated: true,
    installed: "4.1.0",
    version: "4.2.0",
    versionKey: "4.2.0",
    bannerDismissed: false,
    state: null,
    reviewRequestedToday: false,
    nudgeShownAt: null,
    now,
    ...over,
  });
}

describe("shouldOfferUpdatePrompt", () => {
  it("offers a minor update the store really has, in the app only", () => {
    expect(rule()).toBe(true);
    expect(rule({ native: false })).toBe(false);
    expect(rule({ outdated: false })).toBe(false);
    expect(rule({ versionKey: null })).toBe(false);
    expect(rule({ version: "5.0.0", versionKey: "5.0.0" })).toBe(false);
    // A patch keeps the banner alone.
    expect(rule({ version: "4.1.1", versionKey: "4.1.1" })).toBe(false);
  });

  it("respects the banner closed for this version", () => {
    expect(rule({ bannerDismissed: true })).toBe(false);
  });

  it("shows once a day at most", () => {
    const state = {
      version: "4.2.0",
      refusals: 0,
      lastShownAt: now.toISOString(),
      lastRefusedAt: null,
    };
    expect(rule({ state })).toBe(false);
    const yesterday = new Date(now.getTime() - DAY).toISOString();
    expect(rule({ state: { ...state, lastShownAt: yesterday } })).toBe(true);
  });

  it("waits a few days after « Plus tard », whatever version comes out", () => {
    const refused = (days: number) => ({
      version: "4.2.0",
      refusals: 1,
      lastShownAt: null,
      lastRefusedAt: new Date(now.getTime() - days * DAY).toISOString(),
    });
    expect(rule({ state: refused(UPDATE_SNOOZE_DAYS - 1) })).toBe(false);
    expect(rule({ state: refused(UPDATE_SNOOZE_DAYS - 1), versionKey: "4.3.0" })).toBe(false);
    expect(rule({ state: refused(UPDATE_SNOOZE_DAYS) })).toBe(true);
  });

  it("stops offering a version refused too often, not the next one", () => {
    const state = {
      version: "4.2.0",
      refusals: UPDATE_MAX_REFUSALS_PER_VERSION,
      lastShownAt: null,
      lastRefusedAt: new Date(now.getTime() - 10 * DAY).toISOString(),
    };
    expect(rule({ state })).toBe(false);
    expect(rule({ state, version: "4.3.0", versionKey: "4.3.0" })).toBe(true);
  });

  it("leaves the day to another window that already asked", () => {
    expect(rule({ reviewRequestedToday: true })).toBe(false);
    expect(rule({ nudgeShownAt: now.toISOString() })).toBe(false);
  });
});

describe("the memory", () => {
  beforeEach(() => localStorage.clear());

  it("counts refusals per version, and starts over with a new one", () => {
    noteUpdatePromptRefused("4.1.1", now);
    noteUpdatePromptRefused("4.1.1", now);
    expect(updatePromptState.read()?.refusals).toBe(2);
    noteUpdatePromptShown("4.2.0", now);
    expect(updatePromptState.read()).toMatchObject({ version: "4.2.0", refusals: 0 });
    // The snooze still runs from the last « Plus tard ».
    expect(updatePromptState.read()?.lastRefusedAt).toBe(now.toISOString());
  });

  it("keeps the store rating away the day the window showed", () => {
    noteUpdatePromptShown("4.1.1");
    expect(updatePromptShownToday()).toBe(true);
    const asked = shouldRequestStoreReview({
      native: true,
      usageDays: 10,
      state: null,
      nudgeShownAt: null,
      updatePromptShownAt: new Date().toISOString(),
      now: new Date(),
    });
    expect(asked).toBe(false);
  });
});

describe("useUpdatePrompt", () => {
  const Empty = { template: "<div />" };
  let stop: (() => void) | null = null;

  function makeRouter() {
    return createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", name: "home", component: Empty },
        { path: "/bibliotheque/:corpus/:slug", name: "etude-reading", component: Empty },
      ],
    });
  }

  function iosCheck(installed: string, store: string) {
    return { outdated: true, version: store, installed, semver: store };
  }

  async function settle(): Promise<void> {
    await nextTick();
    await vi.advanceTimersByTimeAsync(PROMPT_DELAY_MS + 10);
    // The plugin is imported on the spot: let that import and its call land.
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    capture.mockClear();
    plugin.startFlexibleUpdate.mockClear();
    plugin.performImmediateUpdate.mockClear();
    plugin.openAppStore.mockClear();
    updateRequired.value = false;
    plugin.completeFlexibleUpdate.mockClear();
    updateSheet.value = null;
    latestStoreCheck.value = null;
    updateDownloaded.value = false;
  });

  afterEach(() => {
    stop?.();
    stop = null;
    vi.useRealTimers();
  });

  it("iOS: opens the app's window on a calm page, « Plus tard » snoozes it", async () => {
    platform.value = "ios";
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = iosCheck("4.1.0", "4.2.0");
    await settle();
    expect(updateSheet.value).toBe("available");
    answerUpdateLater();
    expect(updateSheet.value).toBeNull();
    expect(updatePromptState.read()).toMatchObject({ version: "4.2.0", refusals: 1 });
  });

  it("never over a reading", async () => {
    platform.value = "ios";
    const router = makeRouter();
    await router.push("/bibliotheque/tehilim/1");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = iosCheck("4.1.0", "4.2.0");
    await settle();
    expect(updateSheet.value).toBeNull();
  });

  it("nothing but the banner for a patch", async () => {
    platform.value = "ios";
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = iosCheck("4.0.3", "4.0.4");
    await settle();
    expect(updateSheet.value).toBeNull();
    expect(updateRequired.value).toBe(false);
  });

  it("iOS: a major update covers the app, even over a reading", async () => {
    platform.value = "ios";
    const router = makeRouter();
    await router.push("/bibliotheque/tehilim/1");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = iosCheck("4.1.1", "5.0.0");
    await settle();
    expect(updateRequired.value).toBe(true);
    expect(updateSheet.value).toBeNull();
    answerRequiredUpdate();
    // No way out: the screen stays until the new version is installed.
    expect(updateRequired.value).toBe(true);
  });

  it("Android: a major update starts Google's immediate flow", async () => {
    platform.value = "android";
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = {
      outdated: true,
      version: "5000000",
      installed: "4.1.1",
      semver: "5.0.0",
      immediateAllowed: true,
    };
    await settle();
    expect(plugin.performImmediateUpdate).toHaveBeenCalledTimes(1);
    expect(updateRequired.value).toBe(false);
  });

  it("Android: backing out of Google's immediate flow leaves the app's screen", async () => {
    platform.value = "android";
    plugin.performImmediateUpdate.mockImplementationOnce(() => Promise.resolve({ code: 1 }));
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = {
      outdated: true,
      version: "5000000",
      installed: "4.1.1",
      semver: "5.0.0",
      immediateAllowed: true,
    };
    await settle();
    expect(updateRequired.value).toBe(true);
    expect(plugin.startFlexibleUpdate).not.toHaveBeenCalled();
  });

  it("Android: Google's sheet first, then the restart once downloaded", async () => {
    platform.value = "android";
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = {
      outdated: true,
      version: "4020000",
      installed: "4.1.0",
      semver: "4.2.0",
      flexibleAllowed: true,
    };
    await settle();
    expect(plugin.startFlexibleUpdate).toHaveBeenCalledTimes(1);
    expect(updateSheet.value).toBeNull();

    updateDownloaded.value = true;
    await settle();
    expect(updateSheet.value).toBe("ready");
    answerUpdateNow();
    await vi.dynamicImportSettled();
    expect(plugin.completeFlexibleUpdate).toHaveBeenCalledTimes(1);
  });

  it("Android: « Non merci » in Google's sheet counts as « Plus tard »", async () => {
    platform.value = "android";
    plugin.startFlexibleUpdate.mockImplementationOnce(() => Promise.resolve({ code: 1 }));
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = {
      outdated: true,
      version: "4020000",
      installed: "4.1.0",
      semver: "4.2.0",
      flexibleAllowed: true,
    };
    await settle();
    expect(updatePromptState.read()).toMatchObject({ version: "4020000", refusals: 1 });
    expect(updateSheet.value).toBeNull();
  });

  it("Android: the app's window when Google cannot show its sheet", async () => {
    platform.value = "android";
    const router = makeRouter();
    await router.push("/");
    stop = useUpdatePrompt(router);
    latestStoreCheck.value = {
      outdated: true,
      version: "4020000",
      installed: "4.1.0",
      semver: "4.2.0",
      flexibleAllowed: false,
    };
    await settle();
    expect(plugin.startFlexibleUpdate).not.toHaveBeenCalled();
    expect(updateSheet.value).toBe("available");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The audience measurement goes through our own domain (docs/tracking-plan.md,
 * "The proxy"): pointing the SDK back at `*.posthog.com` would silently lose
 * everyone whose blocker drops those addresses. And once the host is ours, the
 * SDK cannot guess PostHog's interface anymore: `ui_host` has to say it.
 */

const { posthog } = vi.hoisted(() => ({
  posthog: {
    init: vi.fn(),
    register: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    setPersonProperties: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    reset: vi.fn(),
  },
}));

vi.mock("posthog-js", () => ({ default: posthog }));
vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: () => () => {}, isAuthResolved: () => true },
}));
vi.mock("../composables/useConsent", () => ({
  getConsentChoice: () => "granted",
  onConsentChange: () => () => {},
}));

describe("the PostHog proxy", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("ph_debug", "1");
  });

  it("sends everything to our own domain and keeps PostHog's interface", async () => {
    const { analyticsService } = await import("../services/analyticsService");
    analyticsService.init();
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled());

    const options = posthog.init.mock.calls[0][1];
    expect(new URL(options.api_host).hostname).toMatch(/\.petite-jerusalem\.fr$/);
    expect(options.ui_host).toBe("https://eu.posthog.com");
    // Either would bypass the proxy for part of the traffic.
    expect(options.flags_api_host).toBeUndefined();
    expect(options.asset_host).toBeUndefined();
  });
});

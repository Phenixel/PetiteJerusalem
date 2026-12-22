import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The studio's secret links reached PostHog: nothing was captured on
 * /studio, but every later event of the session repeated the address it was
 * entered by, the previous page and the referrer.
 */
const TOKEN = "0123456789abcdef".repeat(4);
const URL_ = `https://petite-jerusalem.fr/studio/${TOKEN}`;

const { posthog, stored, consent, router } = vi.hoisted(() => {
  const stored: Record<string, unknown> = {};
  const hooks = new Set<() => void>();
  return {
    stored,
    consent: { choice: "granted" },
    router: {
      hooks,
      afterEach(hook: () => void) {
        hooks.add(hook);
        return () => hooks.delete(hook);
      },
    },
    posthog: {
      init: vi.fn(),
      register: vi.fn((props: Record<string, unknown>) => Object.assign(stored, props)),
      get_property: vi.fn((key: string) => stored[key]),
      capture: vi.fn(),
      identify: vi.fn(),
      opt_in_capturing: vi.fn(),
      opt_out_capturing: vi.fn(),
      has_opted_out_capturing: vi.fn(() => false),
      stopSessionRecording: vi.fn(),
      reset: vi.fn(),
    },
  };
});

vi.mock("posthog-js", () => ({ default: posthog }));
vi.mock("../router", () => ({ default: router }));
vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: () => () => {}, isAuthResolved: () => true },
}));
vi.mock("../composables/useConsent", () => ({
  getConsentChoice: () => consent.choice,
  onConsentChange: vi.fn(),
}));

async function start() {
  const { analyticsService } = await import("../services/analyticsService");
  analyticsService.init();
  return analyticsService;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function goTo(path: string) {
  window.history.replaceState(null, "", path);
  for (const hook of [...router.hooks]) hook();
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  router.hooks.clear();
  consent.choice = "granted";
  for (const key of Object.keys(stored)) delete stored[key];
  localStorage.setItem("ph_debug", "1");
  window.history.replaceState(null, "", "/");
});

describe("a studio link and PostHog", () => {
  it("is redacted in every property that copies an address", async () => {
    await start();
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled());
    const beforeSend = posthog.init.mock.calls[0][1].before_send as (event: unknown) => unknown;
    const sent = beforeSend({
      event: "home_viewed",
      properties: {
        $current_url: "https://petite-jerusalem.fr/",
        $session_entry_url: URL_,
        $session_entry_pathname: `/studio/${TOKEN}`,
        $prev_pageview_pathname: `/studio/${TOKEN}`,
        $referrer: URL_,
        $external_click_url: URL_,
        $exception_list: [{ value: `studioUploads/${TOKEN}/a.mp3 refused` }],
        $set: { $current_url: URL_ },
        $set_once: { $initial_current_url: URL_ },
      },
      $set: { $current_url: URL_ },
      $set_once: { $initial_current_url: URL_, $initial_pathname: `/studio/${TOKEN}` },
    });
    expect(sent).not.toBeNull();
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });

  it("is cleaned from what an earlier version left in the SDK's storage", async () => {
    stored.$initial_person_info = { u: URL_, r: "$direct" };
    stored.$client_session_props = { sessionId: "s", props: { u: URL_ } };
    await start();
    await vi.waitFor(() => expect(posthog.register).toHaveBeenCalledTimes(3));
    expect(JSON.stringify(stored)).not.toContain(TOKEN);
    expect(stored.$initial_person_info).toMatchObject({ r: "$direct" });
  });

  it("keeps the SDK from starting until a public page", async () => {
    goTo(`/studio/${TOKEN}`);
    const analytics = await start();
    analytics.capture("studio_opened");
    await settle();
    goTo("/studio/session");
    await settle();
    expect(posthog.init).not.toHaveBeenCalled();
    goTo("/chiourim");
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalledTimes(1));
    await settle();
    expect(posthog.capture).not.toHaveBeenCalledWith("studio_opened", expect.anything());
  });

  it("does not start it if the consent is withdrawn meanwhile", async () => {
    goTo("/admin");
    await start();
    await vi.waitFor(() => expect(router.hooks.size).toBe(1));
    consent.choice = "denied";
    goTo("/");
    await settle();
    expect(posthog.init).not.toHaveBeenCalled();
  });
});

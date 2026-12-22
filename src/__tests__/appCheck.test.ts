import { beforeEach, describe, expect, it, vi } from "vitest";
import { ENVIRONMENTS } from "../../scripts/lib/environments.mjs";

/** App Check: ready for the day a key is set, off until then. */

const { state, initializeAppCheck, plugin } = vi.hoisted(() => ({
  state: { native: false },
  initializeAppCheck: vi.fn(),
  plugin: { initialize: vi.fn(), getToken: vi.fn() },
}));

vi.mock("../config/platform", () => ({
  get isNativeApp() {
    return state.native;
  },
}));
vi.mock("@capacitor-firebase/app-check", () => ({ FirebaseAppCheck: plugin }));
vi.mock("firebase/app-check", () => ({
  initializeAppCheck,
  CustomProvider: class {
    constructor(readonly options: { getToken: () => Promise<unknown> }) {}
  },
  ReCaptchaEnterpriseProvider: class {
    constructor(readonly siteKey: string) {}
  },
}));

const app = {} as import("firebase/app").FirebaseApp;

async function start() {
  vi.resetModules();
  const { startAppCheck } = await import("../firebase/appCheck");
  startAppCheck(app, "site-key");
  return initializeAppCheck.mock.calls[0][1].provider;
}

beforeEach(() => {
  vi.clearAllMocks();
  plugin.initialize.mockResolvedValue(undefined);
  plugin.getToken.mockResolvedValue({ token: "proof", expireTimeMillis: 42 });
});

describe("App Check", () => {
  it("is off in both environments: turning it on is a decision (docs/app-check.md)", () => {
    expect(Object.values(ENVIRONMENTS).map((env) => env.appCheckSiteKey)).toEqual(["", ""]);
  });

  it("proves the site with reCAPTCHA", async () => {
    state.native = false;
    expect((await start()).siteKey).toBe("site-key");
    expect(plugin.initialize).not.toHaveBeenCalled();
  });

  it("proves the app with the service of the phone, set up once", async () => {
    state.native = true;
    const provider = await start();
    expect(await provider.options.getToken()).toEqual({ token: "proof", expireTimeMillis: 42 });
    await provider.options.getToken();
    expect(plugin.initialize).toHaveBeenCalledTimes(1);
  });

  it("tries the service of the phone again after a failure", async () => {
    state.native = true;
    const provider = await start();
    plugin.initialize.mockRejectedValueOnce(new Error("Play Services busy"));
    await expect(provider.options.getToken()).rejects.toThrow("Play Services busy");
    expect(await provider.options.getToken()).toMatchObject({ token: "proof" });
  });
});

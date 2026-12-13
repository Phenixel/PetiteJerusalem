import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Asking for the position in the native app: the approximate one only
 * (docs/app-native.md, "Geolocation"). The app does not declare
 * ACCESS_FINE_LOCATION, so the plugin's `location` alias stays "prompt" for
 * ever on Android: only `coarseLocation` tells what the user answered.
 */

type State = "granted" | "denied" | "prompt" | "prompt-with-rationale";
type Status = { location: State; coarseLocation: State };

const { geolocation } = vi.hoisted(() => ({
  geolocation: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    getCurrentPosition: vi.fn(),
  },
}));

vi.mock("@capacitor/geolocation", () => ({ Geolocation: geolocation }));
vi.mock("../composables/useNativeApp", () => ({ isNativeApp: true }));

const status = (coarseLocation: State, location: State = "prompt"): Status => ({
  location,
  coarseLocation,
});

async function freshComposable() {
  vi.resetModules();
  const { useZmanimLocation } = await import("../composables/useZmanimLocation");
  return useZmanimLocation();
}

describe("the position in the native app", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const fn of Object.values(geolocation)) fn.mockReset();
    geolocation.getCurrentPosition.mockResolvedValue({
      coords: { latitude: 48.8566, longitude: 2.3522 },
    });
  });

  it("asks for the approximate position only", async () => {
    geolocation.checkPermissions.mockResolvedValue(status("prompt"));
    geolocation.requestPermissions.mockResolvedValue(status("granted"));
    const composable = await freshComposable();

    expect(await composable.locateDevice()).toBe(true);
    expect(geolocation.requestPermissions).toHaveBeenCalledWith({
      permissions: ["coarseLocation"],
    });
    expect(geolocation.getCurrentPosition.mock.calls[0][0].enableHighAccuracy).toBe(false);
  });

  it("asks nothing when the approximate position is already granted", async () => {
    // What a phone updated from 4.1.0 answers: coarse kept, fine gone.
    geolocation.checkPermissions.mockResolvedValue(status("granted"));
    const composable = await freshComposable();

    expect(await composable.locateDevice()).toBe(true);
    expect(geolocation.requestPermissions).not.toHaveBeenCalled();
  });

  it.each<State>(["denied", "prompt-with-rationale"])(
    "takes %s for a refusal, without opening the prompt a second time",
    async (answer) => {
      geolocation.checkPermissions.mockResolvedValue(status("prompt"));
      geolocation.requestPermissions.mockResolvedValue(status(answer));
      const composable = await freshComposable();

      expect(await composable.locateDevice()).toBe(false);
      expect(composable.status.value).toBe("denied");
      expect(composable.deniedBefore.value).toBe(true);
      expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    },
  );

  describe("when the plugin fails", () => {
    const webview = { getCurrentPosition: vi.fn() };

    beforeEach(() => {
      webview.getCurrentPosition.mockReset();
      vi.stubGlobal("navigator", { ...navigator, geolocation: webview });
      geolocation.checkPermissions.mockResolvedValue(status("granted"));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("does not call a refusal the automatic no of the webview below Android 12", async () => {
      geolocation.getCurrentPosition.mockRejectedValue({ code: "OS-PLUG-GLOC-0002" });
      webview.getCurrentPosition.mockImplementation((_ok, fail) => fail({ code: 1 }));
      const composable = await freshComposable();

      expect(await composable.locateDevice()).toBe(false);
      expect(composable.status.value).toBe("unavailable");
      expect(composable.deniedBefore.value).toBe(false);
    });

    it("takes the plugin's own refusal for one, without trying the webview", async () => {
      geolocation.getCurrentPosition.mockRejectedValue({ code: "OS-PLUG-GLOC-0003" });
      const composable = await freshComposable();

      expect(await composable.locateDevice()).toBe(false);
      expect(composable.status.value).toBe("denied");
      expect(webview.getCurrentPosition).not.toHaveBeenCalled();
    });

    it("gives the webview a try when the plugin never answers", async () => {
      vi.useFakeTimers();
      geolocation.getCurrentPosition.mockReturnValue(new Promise(() => {}));
      webview.getCurrentPosition.mockImplementation((found) =>
        found({ coords: { latitude: 43.2965, longitude: 5.3698 } }),
      );
      const composable = await freshComposable();

      const located = composable.locateDevice();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await located).toBe(true);
    });
  });
});

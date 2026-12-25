import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, ref, type App } from "vue";
import { useCameraStream } from "../composables/useCameraStream";

/**
 * A window closed while the phone was still opening its camera, or asking for
 * the motion sensors, must leave neither of them on: nothing would turn them
 * off any more until the page is left.
 */

vi.mock("../services/nativeCompassAccuracy", () => ({
  watchNativeCompassAccuracy: () => () => {},
}));
vi.mock("../services/nativeMagnet", () => ({ watchNativeMagnet: () => () => {} }));

let app: App | null = null;
/** Runs a composable in a component, which stops it when it goes. */
function inComponent<T>(use: () => T): T {
  let result!: T;
  app = createApp({
    setup() {
      result = use();
      return () => null;
    },
  });
  app.mount(document.createElement("div"));
  return result;
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 40));

afterEach(() => {
  app?.unmount();
  app = null;
  vi.unstubAllGlobals();
});

describe("the camera", () => {
  /** The cameras the phone was asked for, each with whether it is still on. */
  const cameras: { on: boolean; give: () => void; refuse: (name: string) => void }[] = [];
  beforeEach(() => {
    cameras.length = 0;
    const getUserMedia = () =>
      new Promise((resolve, reject) => {
        const camera = { on: false, give: () => {}, refuse: (name: string): void => void name };
        const track = { stop: () => (camera.on = false), label: "" };
        camera.give = () => {
          camera.on = true;
          resolve({ getTracks: () => [track], getVideoTracks: () => [track] });
        };
        camera.refuse = (name) => reject(Object.assign(new Error(name), { name }));
        cameras.push(camera);
      });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  });
  const lit = () => cameras.map(({ on }) => on);

  it("goes off with the window, closed before or after it came on", async () => {
    const open = ref(true);
    const { start, stop, status } = inComponent(() => useCameraStream({}, () => open.value));
    void start();
    cameras[0].give();
    await settled();
    expect([status.value, lit()]).toEqual(["live", [true]]);
    stop();
    expect(lit()).toEqual([false]);

    void start();
    open.value = false;
    stop();
    cameras[1].give();
    await settled();
    expect([status.value, lit()]).toEqual(["idle", [false, false]]);
  });

  it("is one, for a window closed and opened again while it was starting", async () => {
    const { start, stop, status } = inComponent(() => useCameraStream({}, () => true));
    void start();
    stop();
    void start();
    cameras[0].give();
    cameras[1].give();
    await settled();
    expect([status.value, lit()]).toEqual(["live", [false, true]]);
    stop();
    expect(lit()).toEqual([false, false]);
  });

  it("keeps the picture when the first of two openings fails late", async () => {
    const { start, stop, status } = inComponent(() => useCameraStream({}, () => true));
    void start();
    stop();
    void start();
    cameras[1].give();
    await settled();
    cameras[0].refuse("NotAllowedError");
    await settled();
    expect(status.value).toBe("live");
  });
});

describe("the motion sensors, on an iPhone that asks first", () => {
  let grant!: (answer: string) => void;
  const heard = new Set<string>();
  beforeEach(() => {
    heard.clear();
    vi.stubGlobal(
      "DeviceOrientationEvent",
      class {
        static requestPermission = () => new Promise((resolve) => (grant = resolve));
      },
    );
    const { addEventListener, removeEventListener } = window;
    vi.spyOn(window, "addEventListener").mockImplementation((...args: unknown[]) => {
      heard.add(String(args[0]));
      return Reflect.apply(addEventListener, window, args);
    });
    vi.spyOn(window, "removeEventListener").mockImplementation((...args: unknown[]) => {
      heard.delete(String(args[0]));
      return Reflect.apply(removeEventListener, window, args);
    });
  });
  afterEach(() => vi.restoreAllMocks());
  const listening = () => [...heard].filter((name) => name.startsWith("deviceorientation"));

  // Loaded anew each time: a permission given is remembered by the module
  // (services/orientationPermission), and nothing is asked any more.
  type Sensors = { start: () => Promise<void>; stop: () => void };
  const moonFinder = async (): Promise<Sensors> => {
    const { useDeviceAttitude } = await import("../composables/useDeviceAttitude");
    return inComponent(() => useDeviceAttitude(() => ({ latitude: 48, longitude: 2 })));
  };
  const kotelCompass = async (): Promise<Sensors> => {
    const { useCompassHeading } = await import("../composables/useCompassHeading");
    return inComponent(() => useCompassHeading());
  };

  it.each([
    ["the moon finder", moonFinder],
    ["the Kotel compass", kotelCompass],
  ])("%s, closed meanwhile, does not listen", async (_name, open) => {
    vi.resetModules();
    const sensors = await open();
    const started = sensors.start();
    sensors.stop();
    grant("granted");
    await started;
    expect(listening()).toEqual([]);

    await sensors.start();
    expect(listening()).toHaveLength(2);
    sensors.stop();
    expect(listening()).toEqual([]);
  });
});

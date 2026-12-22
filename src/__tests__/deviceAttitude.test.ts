import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, reactive, type App } from "vue";
import type { EarthField } from "../services/compassFit";
import type { Quaternion, Vec3 } from "../services/moonFinder";
import type { MagnetReading } from "../services/pjCompass";

/**
 * « Trouver la lune » on an Android phone whose compass is 33° off and called
 * calibrated (useDeviceAttitude): the case seen on a foldable on 22 December
 * 2026. The phone is held upright, the camera at the horizon, and turned.
 */

const EARTH: EarthField = { horizontal: 21, down: 44, declination: 0 };
const magnet = vi.hoisted(() => ({
  send: null as ((reading: unknown, earth: unknown) => void) | null,
  started: 0,
}));
vi.mock("../services/nativeMagnet", () => ({
  watchNativeMagnet: (_place: unknown, onReading: (r: unknown, e: unknown) => void) => {
    magnet.send = onReading;
    magnet.started += 1;
    return () => {};
  },
}));
vi.mock("../services/nativeCompassAccuracy", () => ({
  watchNativeCompassAccuracy: (on: (level: string) => void) => {
    on("high");
    return () => {};
  },
}));

import { useDeviceAttitude } from "../composables/useDeviceAttitude";

const RAD = Math.PI / 180;
const OWN: Vec3 = [30, -20, 45];

/** The phone upright, its camera at `heading`; both gyroscopes count from their own zero. */
function hold(heading: number): void {
  const alpha = (360 - heading) % 360;
  const orient = (type: string, a: number, absolute: boolean) => {
    const event = new Event(type);
    Object.assign(event, { alpha: (a + 360) % 360, beta: 90, gamma: 0, absolute });
    window.dispatchEvent(event);
  };
  orient("deviceorientation", alpha + 70, false);
  orient("deviceorientationabsolute", alpha - 33, true);

  // The native gyroscope: a turn about the vertical, then upright.
  const half = ((alpha + 200) * RAD) / 2;
  const [c, s, k] = [Math.cos(half), Math.sin(half), Math.SQRT1_2];
  const attitude: Quaternion = [c * k, s * k, s * k, c * k];
  // North ahead (-z) and to the right (x) of the camera, and the ground at its feet.
  const field: Vec3 = [
    -EARTH.horizontal * Math.sin(heading * RAD) + OWN[0],
    -EARTH.down + OWN[1],
    -EARTH.horizontal * Math.cos(heading * RAD) + OWN[2],
  ];
  const reading: MagnetReading = { attitude, field, bias: OWN };
  magnet.send?.(reading, EARTH);
}

const place = reactive({ latitude: 48.99, longitude: 2.38 });
let app: App;
let held: ReturnType<typeof useDeviceAttitude>;
/** Where the camera is said to look, against where it does. */
const off = (heading: number) =>
  Math.round(((360 - held.attitude.value!.alpha - heading + 540) % 360) - 180);

describe("the north on a phone whose compass lies", () => {
  beforeEach(async () => {
    vi.stubGlobal("DeviceOrientationEvent", class {});
    magnet.started = 0;
    place.latitude = 48.99;
    app = createApp({
      setup() {
        held = useDeviceAttitude(() => place);
        return () => null;
      },
    });
    app.mount(document.createElement("div"));
    await held.start();
  });
  afterEach(() => {
    app.unmount();
    vi.unstubAllGlobals();
  });
  const turn = (from: number, to: number) => {
    for (let h = from; h <= to; h += 1) hold(h);
  };

  it("begins on the device's word, without believing it; a turn sets it right", () => {
    hold(40);
    hold(40);
    expect(off(40)).toBe(33);
    expect(held.proven.value).toBe(false);
    expect(held.spread.value).toBeGreaterThanOrEqual(20);

    turn(40, 160);
    expect(held.proven.value).toBe(true);
    expect(Math.abs(off(160))).toBeLessThanOrEqual(2);
    expect(held.spread.value).toBeLessThanOrEqual(15);
  });

  it("« Calibrer » begins again, and takes only once the phone has turned", () => {
    turn(40, 160);
    held.recalibrate();
    hold(160);
    expect(held.proven.value).toBe(false);
    turn(160, 280);
    expect(held.proven.value).toBe(true);
    expect(Math.abs(off(280))).toBeLessThanOrEqual(2);
  });

  it("back from the background, or elsewhere on the Earth, learns anew", async () => {
    turn(40, 160);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(held.north.value).toBe(false);
    expect(held.proven.value).toBeNull();
    expect(magnet.started).toBe(2);

    turn(40, 160);
    expect(held.proven.value).toBe(true);
    place.latitude = 31.77;
    await nextTick();
    expect(held.proven.value).toBe(false);
    expect(magnet.started).toBe(3);
  });
});

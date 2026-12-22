import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createI18n } from "vue-i18n";
import {
  alphaOffset,
  edgeArrow,
  focalLength,
  litRotation,
  northGap,
  offAxis,
  project,
  screenBasis,
  skyVector,
  type Attitude,
} from "../services/moonFinder";
import { moonSky } from "../services/moonSky";
import { DEFAULT_PLACE } from "../services/zmanimService";

/**
 * « Trouver la lune » (MoonFinder.vue, services/moonFinder.ts): where the
 * camera looks, where the moon falls on the screen, and the arrow on the
 * edge that leads to it while it is off the screen.
 */

/** A unit vector of the sky as a direction (the inverse of skyVector). */
const skyPosition = (v: readonly number[]) => ({
  azimuth: ((((Math.atan2(v[0], v[1]) * 180) / Math.PI) % 360) + 360) % 360,
  altitude: (Math.atan2(v[2], Math.hypot(v[0], v[1])) * 180) / Math.PI,
});

/** The attitude of a phone held upright, its back camera aimed at a direction. */
const aimedAt = (azimuth: number, altitude: number): Attitude => ({
  alpha: (360 - azimuth) % 360,
  beta: 90 + altitude,
  gamma: 0,
});

/** A vector to six decimals, -0 made 0, to compare with toEqual. */
const rounded = (v: readonly number[]) => v.map((x) => Math.round(x * 1e6) / 1e6 + 0);

describe("where the camera looks", () => {
  it("upright, facing north: the camera looks at the northern horizon", () => {
    const basis = screenBasis(aimedAt(0, 0));
    expect(rounded(basis.forward)).toEqual([0, 1, 0]);
    expect(rounded(basis.up)).toEqual([0, 0, 1]);
    expect(rounded(basis.right)).toEqual([1, 0, 0]);
  });

  it("raised by 30° toward the east: the camera looks 30° up, to the east", () => {
    const { forward } = screenBasis(aimedAt(90, 30));
    const looked = skyPosition(forward);
    expect(looked.azimuth).toBeCloseTo(90, 6);
    expect(looked.altitude).toBeCloseTo(30, 6);
  });

  it("in landscape, the top of the drawing is the side of the phone", () => {
    // Turned a quarter to the left (screen angle 90): up is the phone's right side.
    const basis = screenBasis({ alpha: 0, beta: 0, gamma: 0 }, 90);
    expect(rounded(basis.up)).toEqual([1, 0, 0]);
    expect(rounded(basis.right)).toEqual([0, -1, 0]);
  });
});

describe("where the moon falls on the screen", () => {
  const view = { width: 400, height: 800 };
  const focal = focalLength(view, null);

  it("straight ahead: in the middle; to the right and higher: right and up", () => {
    const basis = screenBasis(aimedAt(120, 25));
    const center = project(basis, skyVector({ azimuth: 120, altitude: 25 }), focal, view);
    expect(center?.x).toBeCloseTo(200, 6);
    expect(center?.y).toBeCloseTo(400, 6);
    const offset = project(basis, skyVector({ azimuth: 130, altitude: 30 }), focal, view)!;
    expect(offset.x).toBeGreaterThan(200);
    expect(offset.y).toBeLessThan(400);
    expect(offAxis(basis, skyVector({ azimuth: 130, altitude: 25 }))).toBeCloseTo(9.06, 1);
  });

  it("behind the camera: nowhere on the screen", () => {
    const basis = screenBasis(aimedAt(0, 0));
    expect(project(basis, skyVector({ azimuth: 180, altitude: 10 }), focal, view)).toBeNull();
  });

  it("the field of view: a phone's main camera spans about 70° along its long side", () => {
    expect(focalLength(view, null)).toBeCloseTo(400 / Math.tan((35 * Math.PI) / 180), 6);
    // A 4:3 picture filling a tall screen is cropped at its sides: the
    // focal length follows the picture, not the screen.
    const cropped = focalLength(view, { width: 600, height: 800 });
    expect(cropped).toBeCloseTo(400 / Math.tan((35 * Math.PI) / 180), 6);
  });
});

describe("the arrow on the edge", () => {
  const view = { width: 400, height: 800 };

  it("points to the side to turn to, standing on that edge", () => {
    const basis = screenBasis(aimedAt(0, 20));
    const right = edgeArrow(basis, skyVector({ azimuth: 100, altitude: 20 }), view, 40);
    expect(right.x).toBeCloseTo(360, 6);
    // Right, a little down: the camera is raised, the horizon bends under it.
    expect(Math.abs(right.angle)).toBeLessThan(30);
    const left = edgeArrow(basis, skyVector({ azimuth: 260, altitude: 20 }), view, 40);
    expect(left.x).toBeCloseTo(40, 6);
    expect(Math.abs(left.angle)).toBeGreaterThan(150);
  });

  it("points up to a moon high in the sky, and down to one below the horizon", () => {
    const basis = screenBasis(aimedAt(0, 0));
    const high = edgeArrow(basis, skyVector({ azimuth: 0, altitude: 70 }), view, 40);
    expect(high.y).toBeCloseTo(40, 6);
    expect(high.angle).toBeCloseTo(-90, 6);
    const low = edgeArrow(basis, skyVector({ azimuth: 0, altitude: -60 }), view, 40);
    expect(low.y).toBeCloseTo(760, 6);
    expect(low.angle).toBeCloseTo(90, 6);
  });

  it("dead behind, it says to turn to the right", () => {
    const basis = screenBasis(aimedAt(0, 0));
    const behind = edgeArrow(basis, skyVector({ azimuth: 180, altitude: 0 }), view, 40);
    expect(behind.angle).toBeCloseTo(0, 6);
  });
});

describe("the drawing of the moon, lit toward the sun", () => {
  it("a waxing moon in the evening west, with the sun set below it to its right", () => {
    // Facing west at the moon, the sun below the horizon a little further
    // north (to the right): the drawing, lit from the right, barely turns.
    const basis = screenBasis(aimedAt(250, 20));
    const moon = skyVector({ azimuth: 250, altitude: 20 });
    const sun = skyVector({ azimuth: 280, altitude: -10 });
    const turn = litRotation(basis, moon, sun, true);
    // To the right and down: between 0 and 90 in CSS degrees.
    expect(turn).toBeGreaterThan(0);
    expect(turn).toBeLessThan(90);
    // Waning, the same sun turns a drawing lit from the left half a turn more.
    expect(litRotation(basis, moon, sun, false)).toBeCloseTo((turn + 180) % 360, 6);
  });
});

describe("the north on iOS, learned while the phone is held as one reads", () => {
  it("gives the gap between Safari's alpha and the north", () => {
    // The true alpha is 300 (heading 60); Safari counts from 100 further on.
    expect(alphaOffset({ alpha: 200, beta: 40, gamma: 0 }, 60)).toBeCloseTo(100, 6);
  });

  it("learns nothing once the phone is raised toward the sky, or lies on its back", () => {
    expect(alphaOffset({ alpha: 200, beta: 110, gamma: 0 }, 60)).toBeNull();
    expect(alphaOffset({ alpha: 200, beta: -30, gamma: 0 }, 60)).toBeNull();
  });
});

describe("the north on Android, the turn between two attitudes", () => {
  it("is what separates their alphas, raised or not", () => {
    const steady = { alpha: 20, beta: 100, gamma: 5 };
    expect(northGap(steady, { ...steady, alpha: 299 })).toBeCloseTo(279, 6);
  });

  it("holds upright in landscape, where alpha alone means nothing", () => {
    const steady = { alpha: 10, beta: 0, gamma: -89.9 };
    expect(northGap(steady, { ...steady, alpha: 70 })).toBeCloseTo(60, 6);
  });

  it("reads the quaternion of the fused orientation", () => {
    // Upright (a quarter turn about x), then 40° about the vertical.
    const [a, b] = [(20 * Math.PI) / 180, Math.PI / 4];
    const q = [
      Math.cos(a) * Math.sin(b),
      Math.sin(a) * Math.sin(b),
      Math.sin(a) * Math.cos(b),
      Math.cos(a) * Math.cos(b),
    ] as const;
    expect(northGap({ alpha: 0, beta: 90, gamma: 0 }, q)).toBeCloseTo(40, 6);
  });
});

// --- The window ----------------------------------------------------------------

vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../services/haptics", () => ({ haptic: vi.fn() }));

import fr from "../locales/fr";
import MoonFinder from "../components/MoonFinder.vue";
import { closeMoonFinder, openMoonFinder } from "../composables/useMoonFinder";

let apps: App[] = [];

function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({ render: () => h(MoonFinder) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  apps.push(app);
}

async function settle() {
  for (let i = 0; i < 4; i++) await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await nextTick();
}

/** An orientation event that gives the north, as Chrome and Android do. */
function orient(attitude: Attitude) {
  const event = new Event("deviceorientationabsolute");
  Object.assign(event, { ...attitude, absolute: true });
  window.dispatchEvent(event);
}

describe("the finder window", () => {
  let track: { stop: ReturnType<typeof vi.fn> };
  let getUserMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    closeMoonFinder();
    track = { stop: vi.fn() };
    getUserMedia = vi
      .fn()
      .mockResolvedValue({ getTracks: () => [track], getVideoTracks: () => [track] });
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    vi.stubGlobal("DeviceOrientationEvent", class {});
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) =>
      setTimeout(() => fn(0), 5),
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const app of apps) app.unmount();
    apps = [];
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("asks for the back camera on opening, and gives it back on closing", async () => {
    mount();
    openMoonFinder("title");
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[0][0]).toEqual({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    });
    await settle();
    closeMoonFinder();
    await settle();
    expect(track.stop).toHaveBeenCalled();
  });

  /** Aim at the moon: the view eases toward the new aim over a few frames. */
  async function aimAtMoon(moon: { azimuth: number; altitude: number }) {
    for (let i = 0; i < 6; i++) {
      orient(aimedAt(moon.azimuth, moon.altitude));
      await settle();
    }
  }

  it("aimed elsewhere, an arrow on the edge; aimed at the moon, the moon itself", async () => {
    mount();
    openMoonFinder("sidour");
    await settle();
    const moon = moonSky(new Date(), DEFAULT_PLACE.latitude, DEFAULT_PLACE.longitude);

    orient(aimedAt((moon.azimuth + 150) % 360, 0));
    await settle();
    expect(document.querySelector('[data-testid="moon-arrow"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="moon-marker"]')).toBeNull();
    expect(document.body.textContent).toContain("Suivez la flèche");

    await aimAtMoon(moon);
    expect(document.querySelector('[data-testid="moon-marker"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="moon-arrow"]')).toBeNull();
    expect(document.body.textContent).toContain("La lune est là");
  });

  it("the drawing made see-through by its button, the ring kept, the choice kept on reopening", async () => {
    mount();
    openMoonFinder("title");
    await settle();
    const moon = moonSky(new Date(), DEFAULT_PLACE.latitude, DEFAULT_PLACE.longitude);
    await aimAtMoon(moon);
    const marker = () => document.querySelector('[data-testid="moon-marker"]')!;
    const button = () =>
      document.querySelector<HTMLButtonElement>('[data-testid="moon-see-through"]')!;
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(marker().classList.contains("moon-marker-see-through")).toBe(false);

    button().click();
    await settle();
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(marker().classList.contains("moon-marker-see-through")).toBe(true);
    expect(marker().querySelector(".moon-ring")).not.toBeNull();

    closeMoonFinder();
    await settle();
    openMoonFinder("title");
    await settle();
    await aimAtMoon(moon);
    expect(marker().classList.contains("moon-marker-see-through")).toBe(true);
    button().click();
    await settle();
    expect(marker().classList.contains("moon-marker-see-through")).toBe(false);
  });

  it("the compass unsure: an arc at the moon's height, and how to set it right", async () => {
    mount();
    openMoonFinder("sidour");
    await settle();
    const moon = moonSky(new Date(), DEFAULT_PLACE.latitude, DEFAULT_PLACE.longitude);
    // Safari's way: the heading, and how far off it may be.
    const safari = (accuracy: number) => {
      const event = new Event("deviceorientation");
      Object.assign(event, { alpha: 0, beta: 70, gamma: 0, webkitCompassAccuracy: accuracy });
      Object.assign(event, { webkitCompassHeading: moon.azimuth });
      window.dispatchEvent(event);
    };
    safari(40);
    await settle();
    expect(document.body.textContent).toContain("La direction n'est pas sûre");
    expect(document.body.textContent).toContain("Boussole déviée");
    expect(document.body.textContent).toContain("faible, ±40°");
    document.querySelector<HTMLButtonElement>('[data-testid="moon-calibrate"]')!.click();
    await settle();
    expect(document.body.textContent).toContain("Dessinez des 8");

    for (let i = 0; i < 200; i++) safari(5);
    await settle();
    expect(document.body.textContent).toContain("Boussole calibrée");
    await new Promise((resolve) => setTimeout(resolve, 1150));
    expect(document.querySelector('[data-testid="moon-calibration"]')).toBeNull();
    expect(document.body.textContent).toContain("bonne, ±5°");
    expect(document.body.textContent).not.toContain("La direction n'est pas sûre");
  });

  it("the ultra-wide lens opened by Android is changed for the main one", async () => {
    const wide = { stop: vi.fn(), label: "camera2 2, facing back" };
    const applyConstraints = vi.fn().mockResolvedValue(undefined);
    const main = {
      stop: vi.fn(),
      label: "camera2 0, facing back",
      getCapabilities: () => ({ focusMode: ["manual"], focusDistance: { min: 0.1, max: 5 } }),
      applyConstraints,
    };
    const streamOf = (t: object) => ({ getTracks: () => [t], getVideoTracks: () => [t] });
    getUserMedia.mockResolvedValueOnce(streamOf(wide)).mockResolvedValueOnce(streamOf(main));
    const enumerateDevices = vi.fn().mockResolvedValue([
      { label: "camera2 2, facing back", deviceId: "wide" },
      { label: "camera2 1, facing front", deviceId: "front" },
      { label: "camera2 0, facing back", deviceId: "main" },
    ]);
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia, enumerateDevices } });
    mount();
    openMoonFinder("title");
    await settle();
    expect(wide.stop).toHaveBeenCalled();
    expect(getUserMedia.mock.calls[1][0].video).toMatchObject({
      deviceId: { exact: "main" },
      width: { ideal: 1920 },
    });
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: "manual", focusDistance: 5 }],
    });
  });

  it("without the phone's orientation, says where to look in words", async () => {
    vi.stubGlobal("DeviceOrientationEvent", undefined);
    mount();
    openMoonFinder("menu");
    await settle();
    expect(document.querySelector('[data-testid="moon-arrow"]')).toBeNull();
    expect(document.body.textContent).toContain("Cherchez-la à l'œil nu");
    expect(document.body.textContent).toMatch(/horizon/);
  });
});

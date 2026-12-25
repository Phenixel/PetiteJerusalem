import { onUnmounted, ref, shallowRef, watch, type Ref } from "vue";
import { alphaOffset, northGap, type Attitude, type Vec3 } from "../services/moonFinder";
import { northMemory } from "../services/northMemory";
import { compassFit, fieldError, onGround, type EarthField } from "../services/compassFit";
import { accuracySpread } from "../services/compassReading";
import { watchNativeCompassAccuracy } from "../services/nativeCompassAccuracy";
import { watchNativeMagnet } from "../services/nativeMagnet";
import type { MagnetReading } from "../services/pjCompass";
import { norm360 } from "../services/moonSky";
import { askOrientation, orientationAccess } from "../services/orientationPermission";

/**
 * How the phone is held, the three angles of the orientation event with
 * alpha counted from the north: what « Trouver la lune » needs to know where
 * the camera looks. The Kotel compass only needs a heading
 * (useCompassHeading); here the whole attitude counts, since the camera is
 * raised to the sky.
 *
 * The movement and the north are read apart. The movement comes from the
 * gyroscope and gravity (the plain `deviceorientation`), steady but counted
 * from anywhere; the north, from the compass, which metal pulls about. The
 * gap between the two is learned as the events come, each counted by how far
 * off it may be (northMemory.ts), from the best source the device has:
 * - the Android app reads the raw magnetometer and calibrates it itself
 *   (compassFit.ts), as soon as the phone has turned enough: Android can
 *   call a compass calibrated while it is far off;
 * - Chrome gives a second attitude, `deviceorientationabsolute`. A device
 *   that gives only that one is followed on it;
 * - Safari gives `webkitCompassHeading`: the gap is learned while the phone
 *   is held as one reads, and kept while it is raised (alphaOffset).
 *
 * `spread` is how far off, on either side, the device believes its north may
 * be. It can be tens of degrees, near metal or before calibration, while the
 * height, which comes from gravity, stays good to a degree: the finder draws
 * that difference instead of hiding it.
 *
 * Without the north (a computer, a phone without a magnetometer), the
 * attitude still comes, but `north` stays false: the finder can tell how
 * high to look, not which way to turn.
 *
 * Like the compass, the permission is asked in the very gesture that opens
 * the window (iOS refuses one loop turn later), through the same
 * services/orientationPermission.
 */
export type AttitudeStatus = "idle" | "asking" | "locked" | "live" | "denied" | "unavailable";

interface CompassEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

/** Past this long without any event, the device has no orientation to give. */
const SILENCE_MS = 2000;

/** The error supposed of a north that comes without one (Chrome). */
const UNKNOWN_ERROR = 20;

/** The app's own calibration is taken from this error down, in degrees. */
const PROVEN_ERROR = 15;

/** `place`: where the phone is, for the Earth's magnetic field there. */
export function useDeviceAttitude(place: () => { latitude: number; longitude: number }): {
  attitude: Ref<Attitude | null>;
  north: Ref<boolean>;
  status: Ref<AttitudeStatus>;
  spread: Ref<number | null>;
  proven: Ref<boolean | null>;
  recalibrate: () => void;
  start: (retry?: boolean) => Promise<void>;
  stop: () => void;
} {
  const attitude = shallowRef<Attitude | null>(null);
  const north = ref(false);
  const status = ref<AttitudeStatus>("idle");
  /** The possible error of the north, in degrees; null where nothing tells. */
  const spread = ref<number | null>(null);

  /**
   * The north comes from the app's own calibration; null where it cannot be
   * done, and the device's word is all there is.
   */
  const proven = ref<boolean | null>(null);

  let listening = false;
  /** The latest call to `start`, or to `stop`, which takes back the others. */
  let asked = 0;
  /** The last attitude followed, before the gap to the north. */
  let followed: Attitude | null = null;
  /** The movement comes from the gyroscope, not from the compass. */
  let steady = false;
  /** The app's own calibration, where the raw magnetometer can be read. */
  let fit: ReturnType<typeof compassFit> | null = null;
  /** The level Android gives its compass, as an error in degrees. */
  let level: number | null = null;
  /** What to add to alpha for it to count from the north. */
  let kept = northMemory();
  /** The error the device gives with its north; null: it says nothing. */
  let told: number | null = null;
  let silence: ReturnType<typeof setTimeout> | null = null;
  let unwatch: (() => void)[] = [];

  function learn(sample: number | null): void {
    if (sample === null) return;
    kept.add(sample, told ?? UNKNOWN_ERROR, Date.now());
    spread.value = told === null ? null : Math.round(kept.error());
  }

  function onMagnet({ attitude: held, field, bias }: MagnetReading, earth: EarthField): void {
    if (!listening) return;
    fit ??= compassFit(earth);
    if (proven.value === null) {
      // The device's word, believed until now, is no longer enough.
      proven.value = false;
      kept = northMemory();
    }
    const found = fit.add(held, field) ? fit.solve() : null;
    if (found && followed && (proven.value || found.error <= PROVEN_ERROR)) {
      // What the device's own compass had taught is forgotten.
      if (!proven.value) kept = northMemory();
      proven.value = true;
      told = found.error;
      learn(norm360(northGap(followed, held) + found.turn));
    } else if (!proven.value) {
      const own: Vec3 = [field[0] - bias[0], field[1] - bias[1], field[2] - bias[2]];
      told = Math.max(UNKNOWN_ERROR, level ?? 0, fieldError(onGround(held, own), earth));
    }
  }

  /** The app's own calibration, begun again; without one, nothing changes. */
  function recalibrate(): void {
    if (!fit) return;
    fit = null;
    proven.value = false;
    kept = northMemory();
    told = UNKNOWN_ERROR;
  }

  /** Nothing is known any more: neither how the phone is held, nor the north. */
  function forget(): void {
    followed = null;
    steady = false;
    fit = null;
    level = null;
    proven.value = null;
    kept = northMemory();
    told = null;
    spread.value = null;
    attitude.value = null;
    north.value = false;
  }

  function watchNative(): void {
    for (const end of unwatch) end();
    unwatch = [
      watchNativeMagnet(place(), onMagnet),
      watchNativeCompassAccuracy((accuracy) => {
        level = accuracySpread(accuracy, null);
        if (proven.value === null) told = level;
      }),
    ];
  }

  /**
   * Back from the background, the gyroscope may count from elsewhere: what
   * was learned before no longer holds.
   */
  function onVisibility(): void {
    if (document.visibilityState !== "visible") return;
    forget();
    watchNative();
  }

  // Elsewhere on the Earth, another magnetic field.
  watch(
    () => [place().latitude, place().longitude],
    () => {
      if (!listening) return;
      recalibrate();
      watchNative();
    },
  );

  function onOrientation(event: Event): void {
    const e = event as CompassEvent;
    if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
    const raw: Attitude = { alpha: e.alpha ?? 0, beta: e.beta, gamma: e.gamma };

    if (event.type === "deviceorientationabsolute" || e.absolute === true) {
      if (typeof e.alpha !== "number") return;
      if (!steady) {
        followed = raw;
        if (!proven.value) learn(0);
      } else if (followed && !proven.value) {
        learn(northGap(followed, raw));
      }
    } else {
      // The gap learned on the compass's own attitude is not this one's.
      if (!steady) kept = northMemory();
      steady = true;
      followed = raw;
      if (typeof e.webkitCompassAccuracy === "number") {
        told = e.webkitCompassAccuracy >= 0 ? e.webkitCompassAccuracy : 180;
      }
      if (typeof e.webkitCompassHeading === "number" && e.webkitCompassHeading >= 0) {
        learn(alphaOffset(raw, e.webkitCompassHeading));
      }
    }
    if (!followed) return;
    const gap = kept.gap();
    north.value = gap !== null;
    attitude.value = { ...followed, alpha: norm360(followed.alpha + (gap ?? 0)) };

    if (silence) {
      clearTimeout(silence);
      silence = null;
    }
    status.value = "live";
  }

  function stop(): void {
    asked++;
    if (silence) {
      clearTimeout(silence);
      silence = null;
    }
    for (const end of unwatch) end();
    unwatch = [];
    if (!listening) return;
    window.removeEventListener("deviceorientationabsolute", onOrientation);
    window.removeEventListener("deviceorientation", onOrientation);
    document.removeEventListener("visibilitychange", onVisibility);
    listening = false;
  }

  async function start(retry = false): Promise<void> {
    if (listening) return;
    const mine = ++asked;
    const access = orientationAccess();
    if (access === "unavailable") {
      status.value = "unavailable";
      return;
    }
    if (access === "ask") {
      status.value = "asking";
      const answer = await askOrientation(retry);
      // Closed while iOS was asking: nothing listens for a window gone.
      if (mine !== asked) return;
      if (answer !== "granted") {
        status.value = answer;
        return;
      }
    }
    if (listening) return;
    forget();
    window.addEventListener("deviceorientationabsolute", onOrientation);
    window.addEventListener("deviceorientation", onOrientation);
    listening = true;
    document.addEventListener("visibilitychange", onVisibility);
    watchNative();
    status.value = "asking";
    silence = setTimeout(() => {
      if (attitude.value === null) status.value = "unavailable";
      silence = null;
    }, SILENCE_MS);
  }

  onUnmounted(stop);

  return { attitude, north, status, spread, proven, recalibrate, start, stop };
}

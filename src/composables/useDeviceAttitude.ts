import { onUnmounted, ref, shallowRef, type Ref } from "vue";
import { alphaOffset, easeAngle, type Attitude } from "../services/moonFinder";

/**
 * How the phone is held, the three angles of the orientation event with
 * alpha counted from the north: what « Trouver la lune » needs to know where
 * the camera looks. The Kotel compass only needs a heading
 * (useCompassHeading); here the whole attitude counts, since the camera is
 * raised to the sky.
 *
 * Two sources:
 * - Chrome and the Android app give `deviceorientationabsolute`, alpha
 *   already counted from the north. Its plain `deviceorientation` counts from
 *   anywhere: once an absolute event has come, the plain ones are dropped,
 *   or the two would pull the sky to and fro.
 * - Safari gives alpha from anywhere, and the north apart
 *   (`webkitCompassHeading`): the gap is learned while the phone is held as
 *   one reads, and kept while it is raised (alphaOffset, moonFinder.ts).
 *
 * Without the north (a computer, a phone without a magnetometer), the
 * attitude still comes, but `north` stays false: the finder can tell how
 * high to look, not which way to turn.
 *
 * Like the compass, the permission is asked in the very gesture that opens
 * the window (iOS refuses one loop turn later): `start` calls
 * `requestPermission` before any `await`.
 */
export type AttitudeStatus = "idle" | "asking" | "locked" | "live" | "denied" | "unavailable";

interface OrientationPermission {
  requestPermission?: () => Promise<"granted" | "denied" | "prompt">;
}

interface CompassEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

/** Granted once in this session: iOS does not ask again. */
let granted = false;

/** Past this long without any event, the device has no orientation to give. */
const SILENCE_MS = 2000;

/** How far each compass reading moves the learned gap: the needle trembles. */
const OFFSET_WEIGHT = 0.08;

export function useDeviceAttitude(): {
  attitude: Ref<Attitude | null>;
  north: Ref<boolean>;
  status: Ref<AttitudeStatus>;
  start: (retry?: boolean) => Promise<void>;
  stop: () => void;
} {
  const attitude = shallowRef<Attitude | null>(null);
  const north = ref(false);
  const status = ref<AttitudeStatus>("idle");

  let listening = false;
  let absoluteSeen = false;
  let offset: number | null = null;
  let silence: ReturnType<typeof setTimeout> | null = null;

  function onOrientation(event: Event): void {
    const e = event as CompassEvent;
    if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
    const isAbsoluteEvent = event.type === "deviceorientationabsolute" || e.absolute === true;
    if (absoluteSeen && !isAbsoluteEvent) return;
    const alpha = typeof e.alpha === "number" ? e.alpha : 0;
    const raw: Attitude = { alpha, beta: e.beta, gamma: e.gamma };

    if (isAbsoluteEvent && typeof e.alpha === "number") {
      absoluteSeen = true;
      north.value = true;
      attitude.value = raw;
    } else if (typeof e.webkitCompassHeading === "number" && e.webkitCompassHeading >= 0) {
      const sample = alphaOffset(raw, e.webkitCompassHeading);
      if (sample !== null) {
        offset = offset === null ? sample : easeAngle(offset, sample, OFFSET_WEIGHT);
      }
      north.value = offset !== null;
      attitude.value = offset === null ? raw : { ...raw, alpha: (alpha + offset) % 360 };
    } else {
      north.value = false;
      attitude.value = raw;
    }

    if (silence) {
      clearTimeout(silence);
      silence = null;
    }
    status.value = "live";
  }

  function stop(): void {
    if (silence) {
      clearTimeout(silence);
      silence = null;
    }
    if (!listening) return;
    window.removeEventListener("deviceorientationabsolute", onOrientation);
    window.removeEventListener("deviceorientation", onOrientation);
    listening = false;
  }

  async function start(retry = false): Promise<void> {
    if (listening) return;
    const api = (globalThis as { DeviceOrientationEvent?: OrientationPermission })
      .DeviceOrientationEvent;
    if (!api || typeof window === "undefined") {
      status.value = "unavailable";
      return;
    }
    if (typeof api.requestPermission === "function" && !granted) {
      status.value = "asking";
      try {
        if ((await api.requestPermission()) !== "granted") {
          status.value = "denied";
          return;
        }
        granted = true;
      } catch {
        status.value = retry ? "unavailable" : "locked";
        return;
      }
    }
    if (listening) return;
    absoluteSeen = false;
    offset = null;
    attitude.value = null;
    north.value = false;
    window.addEventListener("deviceorientationabsolute", onOrientation);
    window.addEventListener("deviceorientation", onOrientation);
    listening = true;
    status.value = "asking";
    silence = setTimeout(() => {
      if (attitude.value === null) status.value = "unavailable";
      silence = null;
    }, SILENCE_MS);
  }

  onUnmounted(stop);

  return { attitude, north, status, start, stop };
}

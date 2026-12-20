/**
 * The permission to read the phone's orientation, shared by the Kotel
 * compass (useCompassHeading) and the moon finder (useDeviceAttitude).
 *
 * Only iOS asks (`DeviceOrientationEvent.requestPermission`), and only from
 * a gesture of the user: the request must leave before any `await` of the
 * caller, or Safari refuses without asking anything (docs/design.md, « The
 * compass is requested on opening »). So the question is split in two: a
 * synchronous look at whether there is anything to ask, then the request
 * itself, called right away by the caller when there is.
 *
 * Granted once, the permission holds for the session: iOS does not ask
 * again, and neither window needs a second tap to come back to life.
 */

/** The `requestPermission` of iOS, absent from the DOM types. */
interface OrientationPermission {
  requestPermission?: () => Promise<"granted" | "denied" | "prompt">;
}

let granted = false;

function orientationApi(): OrientationPermission | undefined {
  return (globalThis as { DeviceOrientationEvent?: OrientationPermission }).DeviceOrientationEvent;
}

/**
 * Whether the orientation can be listened to now (`ready`), must be asked
 * first (`ask`), or does not exist on this device (`unavailable`).
 */
export function orientationAccess(): "ready" | "ask" | "unavailable" {
  const api = orientationApi();
  if (!api || typeof window === "undefined") return "unavailable";
  return typeof api.requestPermission === "function" && !granted ? "ask" : "ready";
}

/**
 * Asks for the orientation, in the gesture that calls it. `locked`: the call
 * came outside a gesture, Safari rejected it without asking, and a button
 * must ask again; from that button (`retry`), there is nothing left to wait
 * for.
 */
export async function askOrientation(
  retry: boolean,
): Promise<"granted" | "denied" | "locked" | "unavailable"> {
  try {
    if ((await orientationApi()?.requestPermission?.()) !== "granted") return "denied";
    granted = true;
    return "granted";
  } catch {
    return retry ? "unavailable" : "locked";
  }
}

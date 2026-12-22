import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { appPlatform, isNativeApp } from "../config/platform";
import type { Quaternion, Vec3 } from "./moonFinder";
import type { EarthField } from "./compassFit";

/** One reading of the raw magnetometer, with how the phone was held. */
export interface MagnetReading {
  /** From the gyroscope and gravity: the compass has no part in it. */
  attitude: Quaternion;
  /** Microteslas, in the phone's frame, the phone's own magnets included. */
  field: Vec3;
  /** What Android takes for the phone's own magnets. */
  bias: Vec3;
}

interface PjCompassEvents {
  /** L'étalonnage a changé : le statut de `SensorManager`, de -1 à 3. */
  accuracy: { accuracy: number };
  magnet: MagnetReading;
}

/** The native side: PjCompassPlugin.java (docs/app-native.md). */
interface PjCompassBridge {
  /** Branche le magnétomètre (rien ne remonte sur un appareil qui n'en a pas). */
  start(): Promise<void>;
  stop(): Promise<void>;
  /** The raw readings, and the Earth's field at the place given. */
  startMagnet(place: { latitude: number; longitude: number }): Promise<EarthField>;
  stopMagnet(): Promise<void>;
  addListener<E extends keyof PjCompassEvents>(
    event: E,
    listener: (data: PjCompassEvents[E]) => void,
  ): Promise<PluginListenerHandle>;
}

const PjCompass = registerPlugin<PjCompassBridge>("PjCompass");

/**
 * Follows an event of the plugin, and returns what stops it. `begin` turns the
 * sensor on, `end` turns it off. Nothing happens outside the Android app, nor on a binary older than the plugin, which may fail at
 * once or later: the compass then does without.
 *
 * Only the listener's handle goes through a promise, never the plugin
 * (docs/app-native.md, « A plugin never goes through a promise »).
 */
export function watchPjCompass<E extends keyof PjCompassEvents>(
  event: E,
  onEvent: (data: PjCompassEvents[E]) => void,
  begin: (plugin: PjCompassBridge) => Promise<void>,
  end: (plugin: PjCompassBridge) => Promise<void>,
): () => void {
  if (!isNativeApp || appPlatform !== "android") return () => {};
  let stopped = false;
  let handle: PluginListenerHandle | null = null;
  try {
    PjCompass.addListener(event, (data) => {
      if (!stopped) onEvent(data);
    }).then(
      (listener) => {
        if (stopped) void listener.remove();
        else handle = listener;
      },
      () => {},
    );
    begin(PjCompass).catch(() => {});
  } catch {
    // A binary without the plugin.
  }
  return () => {
    if (stopped) return;
    stopped = true;
    void handle?.remove();
    try {
      end(PjCompass).catch(() => {});
    } catch {
      // Same reason as above.
    }
  };
}

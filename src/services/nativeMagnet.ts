import type { EarthField } from "./compassFit";
import { watchPjCompass, type MagnetReading } from "./pjCompass";

/**
 * The raw magnetometer of the Android app, for the finder's own calibration
 * (compassFit.ts). Returns what stops it. Nothing comes outside the Android
 * app, on a phone without a gyroscope, or on a binary older than the plugin.
 */
export function watchNativeMagnet(
  place: { latitude: number; longitude: number },
  onReading: (reading: MagnetReading, earth: EarthField) => void,
): () => void {
  let earth: EarthField | null = null;
  return watchPjCompass(
    "magnet",
    (reading) => {
      if (earth) onReading(reading, earth);
    },
    async (plugin) => {
      earth = await plugin.startMagnet({ latitude: place.latitude, longitude: place.longitude });
    },
    (plugin) => plugin.stopMagnet(),
  );
}

import { watchPjCompass } from "./pjCompass";
import { accuracyFromAndroidStatus, type CompassAccuracy } from "./compassReading";

/**
 * L'étalonnage du magnétomètre, dans l'app Android.
 *
 * Chrome donne le cap à la page, jamais la précision : la webview Android
 * n'en sait pas plus. Le système, lui, la connaît (c'est elle qui fait dire à
 * Google Maps « précision de la boussole : faible »), et le plugin natif
 * PjCompass la remonte (native/android/, PjCompassPlugin.java). Sur iOS,
 * Safari la donne avec le cap (`webkitCompassAccuracy`) : rien à faire ici.
 */

/**
 * Suit l'étalonnage tant que la boussole écoute ; rend de quoi arrêter. Ne
 * fait rien hors de l'app Android, ni sur un binaire plus ancien que le
 * plugin : la précision reste alors inconnue, et le cadran sert quand même.
 */
export function watchNativeCompassAccuracy(
  onAccuracy: (accuracy: CompassAccuracy) => void,
): () => void {
  return watchPjCompass(
    "accuracy",
    ({ accuracy }) => onAccuracy(accuracyFromAndroidStatus(accuracy)),
    (plugin) => plugin.start(),
    (plugin) => plugin.stop(),
  );
}

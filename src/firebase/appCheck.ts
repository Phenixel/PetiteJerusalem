import type { FirebaseApp } from "firebase/app";
import {
  CustomProvider,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheckToken,
} from "firebase/app-check";
import { isNativeApp } from "../config/platform";

/**
 * Firebase App Check: a proof, sent with every request to Firebase, that it
 * comes from this site or from the app of the stores. OFF as long as
 * `appCheckSiteKey` is empty in scripts/lib/environments.mjs: core.ts then leaves
 * this module out of the bundle. How to turn it on: docs/app-check.md.
 */

/** Without an answer from the phone's service, how long a token is trusted. */
const HOUR_MS = 3_600_000;

/** The provider of the phone, set up once, by the first token asked for. */
let nativeReady: Promise<void> | null = null;

/**
 * In the app, the token comes from Play Integrity (Android) or DeviceCheck
 * (iOS), through the native SDK: a webview has no reCAPTCHA to pass.
 */
async function nativeToken(): Promise<AppCheckToken> {
  // Destructured on the spot: a plugin never goes through a promise
  // (docs/app-native.md).
  const { FirebaseAppCheck } = await import("@capacitor-firebase/app-check");
  nativeReady ??= FirebaseAppCheck.initialize({ isTokenAutoRefreshEnabled: true });
  try {
    await nativeReady;
  } catch (error) {
    nativeReady = null;
    throw error;
  }
  const { token, expireTimeMillis } = await FirebaseAppCheck.getToken();
  return { token, expireTimeMillis: expireTimeMillis ?? Date.now() + HOUR_MS };
}

/** To call before any other Firebase service: the first request carries it. */
export function startAppCheck(app: FirebaseApp, siteKey: string): void {
  initializeAppCheck(app, {
    provider: isNativeApp
      ? new CustomProvider({ getToken: nativeToken })
      : new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

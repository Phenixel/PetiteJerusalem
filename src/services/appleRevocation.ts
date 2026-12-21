import { CapacitorHttp } from "@capacitor/core";
import { withTimeout } from "./withTimeout";

/**
 * Withdrawal of the access given with « Sign in with Apple », when the account
 * is deleted.
 *
 * The Firebase JS SDK only revokes an access token, which the web popup gives
 * and the native sheet does not: the sheet gives an authorization code. The
 * iOS SDK sends that code to the same endpoint, but for a user signed in to
 * the NATIVE layer, and here Auth lives in the webview (skipNativeAuth). So
 * the request of the iOS SDK is made here, with the webview's session.
 *
 * It needs the Apple key (Team ID, Key ID, private key) in the Firebase
 * console, on the Apple provider: without it the server refuses, and the
 * caller deletes the account all the same.
 */
const REVOKE_URL = "https://identitytoolkit.googleapis.com/v2/accounts:revokeToken";
const REVOKE_TIMEOUT_MS = 8000;

export async function revokeAppleAuthorization(
  authorizationCode: string,
  idToken: string,
): Promise<void> {
  const response = await withTimeout(
    CapacitorHttp.post({
      url: `${REVOKE_URL}?key=${encodeURIComponent(__PJ_ENV__.firebase.apiKey)}`,
      headers: {
        "Content-Type": "application/json",
        // The app the code was issued to: Apple only takes it back from that one.
        "X-Ios-Bundle-Identifier": __PJ_ENV__.appId,
      },
      data: {
        providerId: "apple.com",
        tokenType: "CODE",
        token: authorizationCode,
        idToken,
      },
      connectTimeout: REVOKE_TIMEOUT_MS,
      readTimeout: REVOKE_TIMEOUT_MS,
    }),
    REVOKE_TIMEOUT_MS,
    "Apple token revocation",
  );
  if (response.status < 200 || response.status >= 300) {
    // The status and the server's code only: neither the code nor the token.
    const data = response.data as { error?: { message?: unknown } } | undefined;
    const reason = typeof data?.error?.message === "string" ? data.error.message : "unknown";
    throw new Error(`Apple token revocation refused: ${response.status} ${reason}`);
  }
}

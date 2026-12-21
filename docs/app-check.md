# Firebase App Check

App Check makes Firebase ask every request for a proof that it comes from the
website or from the app of the stores, and not from a script that copied the
public configuration. It completes the security rules, it does not replace
them: the rules say what an account may do, App Check says through what.

**It is off.** The code is ready on the three platforms, and stays out of the
bundle as long as `appCheckSiteKey` is empty in
`scripts/lib/environments.mjs`.

| Platform | Proof | Where it is set |
| --- | --- | --- |
| Website | reCAPTCHA Enterprise, invisible | `src/firebase/appCheck.ts` |
| Android | Play Integrity | `@capacitor-firebase/app-check`, called by the same file |
| iOS | DeviceCheck | same |

In the apps the native plugin gives the token to the web SDK, which attaches
it to its requests: the session, Firestore, Storage and the callables all go
through the web SDK (see `docs/app-native.md`).

## Turning it on

Start with staging, let it live a few days, then production. Steps 1 to 3 are
done in the consoles, by the owner of the projects.

1. **Google Cloud console**, project `petite-jerusalem-staging` (then
   `petite-jerusalem-dev`, which is production): enable the reCAPTCHA
   Enterprise API, create a key of type "Website", score based, for the
   domains of the site (`petite-jerusalem.fr`, or
   `petite-jerusalem-staging.web.app`).
2. **Apple Developer**: create a key with the DeviceCheck service, download
   its `.p8`.
3. **Firebase console**, App Check, Apps: register the web app with the key of
   step 1, the Android app with Play Integrity (the SHA-256 is the one of the
   Play signing key, Play Console, App integrity), the iOS app with
   DeviceCheck (the `.p8`, its Key ID, the Team ID).
4. **In the code**: put the site key, which is public, in `appCheckSiteKey` of
   the environment, and update the test that says it is off
   (`src/__tests__/appCheck.test.ts`). From then on the clients send the
   proof, and **nothing is refused yet**.
5. **Privacy**: reCAPTCHA loads a script from Google on every page of the
   website. Name it in the privacy policy before production.
6. **Watch** the App Check metrics of the console, service by service, until
   the unverified requests are only the ones of old versions.
7. **Enforce**, one service at a time, in this order: the callables
   (`enforceAppCheck: true` in `functions/src/`), Storage, Firestore, then
   Authentication.

## Before enforcing

Enforcement refuses **every client that does not send the proof**, at once:

- the versions of the app published before step 4. Nobody can be forced to
  update: wait until PostHog (`app_version`) shows almost none left, and raise
  the "update required" window first (`docs/app-native.md`);
- a phone without Google Play services (some Huawei models): Play Integrity
  has no answer there;
- a local build or an emulator, unless its debug token is registered.

Not concerned: `scripts/admin.mjs`, the Cloud Functions and the MCP server,
which use the Admin SDK. Enforcement is taken back in the console in one
click, and applies within minutes.

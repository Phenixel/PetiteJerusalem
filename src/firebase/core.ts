// Initialisation Firebase minimale, embarquée dans le bundle initial : app +
// auth uniquement (la navbar, App.vue et la garde du routeur ont besoin de
// l'état de connexion dès le premier rendu). Firestore, Storage et Functions
// vivent dans leurs modules dédiés (./firestore, ./storage, ./functions) pour
// que leur poids, Firestore surtout, ~600 kB minifiés, ne pèse pas sur le
// chargement initial du site : ils ne sont tirés que par les écrans qui s'en
// servent. Un module du bundle initial ne doit JAMAIS les importer
// statiquement (voir userPreferencesService pour le motif d'import dynamique).
import { initializeApp } from "firebase/app";
import {
  type Auth,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  connectAuthEmulator,
} from "firebase/auth";
import { isNativeApp } from "../config/platform";
import { startAppCheck } from "./appCheck";
import { onDemandPopup, withoutPolling } from "./authPieces";

// Configuration publique du projet de l'environnement visé (production ou
// staging, voir scripts/lib/environments.mjs). Les clés Web Firebase ne sont
// pas des secrets : la sécurité repose sur les règles Firestore/Storage.
export const app = initializeApp(__PJ_ENV__.firebase);

// Before Auth and Firestore: their first request must already carry the proof.
// Never against the emulators, which do not check it.
if (__PJ_APP_CHECK_KEY__ && !import.meta.env.DEV) startAppCheck(app, __PJ_APP_CHECK_KEY__);

// A class in the browser. The Node build of firebase/auth (the one of the
// tests) exports something else, which initializeAuth refuses.
const popup =
  typeof browserPopupRedirectResolver === "function"
    ? onDemandPopup(browserPopupRedirectResolver)
    : null;

// In the native app, NO getAuth(): it brings browserPopupRedirectResolver,
// which loads an iframe from authDomain. In the iOS WKWebView (origin
// capacitor://localhost) that iframe fails silently and Auth never finishes
// starting; as Firestore waits for Auth's first token, EVERY Firestore read
// then hangs (screens stuck on their skeletons). Native sign-in goes through
// @capacitor-firebase/authentication then signInWithCredential: the popup
// resolver is useless there. This is the setup @capacitor-firebase/authentication
// recommends, minus the polling of IndexedDB (see withoutPolling).
//
// On the site, what getAuth() does, with two differences:
//  - the account is kept in localStorage first, no longer in IndexedDB. The
//    IndexedDB persistence polls its base every 800 ms to follow the other
//    tabs, on every page and for as long as the tab stays open (25
//    transactions in 20 s on the home page at rest); localStorage follows the
//    other tabs through the `storage` event, without polling (except on a
//    mobile browser, where Firebase rereads localStorage every second, a
//    synchronous read much lighter than a transaction). An account already
//    kept in IndexedDB is found there at the next launch and moved to
//    localStorage (Firebase's PersistenceUserManager): nobody is signed out;
//  - the popup's iframe is only loaded by the pages that open one (see
//    onDemandPopup and preloadAuthPopup).
export const auth = startAuth();

function startAuth(): Auth {
  try {
    return initializeAuth(
      app,
      isNativeApp
        ? { persistence: withoutPolling(indexedDBLocalPersistence) }
        : {
            persistence: [
              browserLocalPersistence,
              indexedDBLocalPersistence,
              browserSessionPersistence,
            ],
            ...(popup && { popupRedirectResolver: popup.resolver }),
          },
    );
  } catch (error) {
    // This module evaluated again in the same page (hot reload, tests) builds
    // new pieces, and Firebase refuses a second set: the first one stays.
    if ((error as { code?: string }).code !== "auth/already-initialized") throw error;
    return getAuth(app);
  }
}

/**
 * To call when a page with a « Google » button opens: Safari and mobile
 * browsers block a popup that opens too long after the tap, which happens
 * when its iframe still has to load. Nothing to do in the app, whose sign-in
 * is native.
 */
export function preloadAuthPopup(): void {
  if (!isNativeApp) void popup?.preload(auth);
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({
  prompt: "select_account",
});

// Émulateurs en développement. Plage de ports dédiée à ce projet (8470-8477)
// pour ne pas entrer en conflit avec d'autres projets Firebase tournant en
// parallèle. À garder en phase avec le bloc "emulators" de firebase.json.
if (import.meta.env.DEV) {
  connectAuthEmulator(auth, "http://localhost:8471", { disableWarnings: true });
}

// La mesure d'audience est assurée par PostHog (src/services/analyticsService),
// soumise au consentement (bannière ConsentBanner). Firebase/Google Analytics
// a été retiré : il faisait doublon et partait sans consentement.

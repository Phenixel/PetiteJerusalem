import type { CapacitorConfig } from '@capacitor/cli'
import { ENV } from './scripts/lib/environments.mjs'
import { MIN_WEBVIEW_VERSION, WEBVIEW_PAGE } from './scripts/lib/webview.mjs'

/**
 * Capacitor emballe l'app Vue existante dans un shell natif iOS/Android.
 *
 * `webDir` pointe sur la sortie du build Vite (`npm run app:build`, qui élague
 * ce que seul le site sert). Aucune réécriture : le même bundle que le site.
 *
 * Itération rapide : CAP_SERVER_URL (voir plus bas) charge l'app depuis le
 * serveur de dev (`npm run dev`, port 5473) au lieu de rebuilder à chaque
 * changement.
 */
const config: CapacitorConfig = {
  // Toujours l'identifiant de production, même en staging : c'est aussi le
  // package Java des sources natives (native/android/). L'app de staging
  // reçoit le sien de setup-ios.mjs (bundle id) et setup-android.mjs
  // (applicationId), voir docs/staging.md.
  appId: 'fr.petitejerusalem.app',
  appName: ENV.appName,
  webDir: 'dist',
  // Pas de zoom de webview : il agrandit la page entière (barres comprises) et
  // la laisse décalée. Dans les pages de texte, le pincement règle la taille de
  // lecture (useReadingPinch). C'est déjà le défaut de Capacitor, on l'écrit
  // pour que la règle reste explicite au prochain passage.
  zoomEnabled: false,
  // An Android WebView too old for the app gets a page that says so and leads
  // to the update, instead of an unreadable screen (scripts/lib/webview.mjs).
  // `errorPath` is that page, also shown when index.html does not load. iOS
  // has no use for it, and leaves it out (native/ios/App/PjViewController.swift).
  android: { minWebViewVersion: MIN_WEBVIEW_VERSION },
  // CAP_SERVER_URL : charge l'app depuis un serveur de dev au lieu du bundle
  // (itération rapide, voir docs/app-native.md).
  server: {
    errorPath: WEBVIEW_PAGE,
    ...(process.env.CAP_SERVER_URL ? { url: process.env.CAP_SERVER_URL, cleartext: true } : {}),
  },
  // iOS (Capacitor 8 = Swift Package Manager, plus de CocoaPods) : les
  // plugins @capacitor-firebase déclarent le même identifiant SwiftPM que les
  // paquets Firebase qu'ils embarquent. Sans `symlink`, la résolution échoue
  // sur « package identity collision » (capawesome-team/capacitor-firebase#959).
  experimental: {
    ios: {
      spm: {
        packageOptions: {
          "@capacitor-firebase/app-check": { symlink: true },
          "@capacitor-firebase/authentication": { symlink: true },
          "@capacitor-firebase/messaging": { symlink: true },
        },
      },
    },
  },
  plugins: {
    // Auth native Google/Apple : le plugin ne fait qu'obtenir les credentials
    // (skipNativeAuth), la connexion Firebase elle-même passe par le SDK JS de
    // la webview (signInWithCredential dans authService), indispensable pour
    // le flux Apple sur iOS (rawNonce) et pour que l'état d'auth reste celui
    // de l'app web.
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['google.com', 'apple.com'],
    },
    // iOS : affiche les notifications push même quand l'app est au premier
    // plan (sinon iOS les avale). L'équivalent Android est géré dans
    // pushService via @capacitor/local-notifications.
    FirebaseMessaging: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    // Android : petite icône de toutes les notifications locales (rappels
    // d'horaires, rappel du Chabbat, push rejouées au premier plan). Sans
    // elle, le plugin retombe sur l'icône « i » générique du système. La
    // ressource est versionnée dans native/android/ ; les push reçues app
    // fermée prennent la même par le manifest (scripts/setup-android.mjs).
    LocalNotifications: {
      smallIcon: 'ic_stat_pj',
      iconColor: '#FEA547',
    },
  },
}

export default config

#!/usr/bin/env node
/**
 * Réapplique les ajustements natifs Android après un `npx cap add android`
 * (le dossier android/ est git-ignoré, ce script rend le scaffold reproductible).
 *
 * - android/local.properties : chemin du SDK Android
 * - AndroidManifest.xml: the POST_NOTIFICATIONS permission (reading reminder,
 *   Android 13+), ACCESS_COARSE_LOCATION (times computed for the device's
 *   position, approximate only), READ/WRITE_EXTERNAL_STORAGE (downloading a
 *   book for offline use below Android 11) and
 *   FOREGROUND_SERVICE_MEDIA_PLAYBACK (listening to a chiour in the
 *   background, Android 14+): these plugins ship an incomplete manifest, so
 *   the app has to declare them itself. And the small icon of the push
 *   notifications
 * - android/app/google-services.json : copié depuis la racine s'il s'y trouve
 *   (fichier téléchargé depuis la console Firebase, git-ignoré)
 * - android/app/build.gradle : signingConfigs.release (lit android/keystore.properties,
 *   git-ignoré ; fallback signature debug si absent) + versionName aligné sur le tag git
 * - Minification R8 de la release (minifyEnabled) et règles de conservation
 *   recopiées depuis native/android/app/proguard-rules.pro
 * - Widgets d'écran d'accueil : copie native/android/ (providers Java, layouts)
 *   et déclare les receivers dans le manifest (voir docs/app-widgets.md)
 * - App Links : intent-filter vérifié sur le domaine, un lien du site ouvre
 *   l'app quand elle est installée (voir docs/app-links.md)
 * - Boussole du Kotel : le plugin PjCompass (étalonnage du magnétomètre),
 *   copié avec les widgets et enregistré dans MainActivity
 * - Quiet modes when a tefila opens: the PjQuiet plugin (Do Not Disturb,
 *   silent, vibrate) and its ACCESS_NOTIFICATION_POLICY permission, copied
 *   with the widgets and registered in MainActivity
 * - Montre Wear OS : le module android/wear/ recopié depuis native/wear/,
 *   déclaré dans settings.gradle, ses icônes reprises de l'app et les Tehilim
 *   embarqués dans ses assets (voir docs/app-watch.md)
 *
 * - Backup rules: what Android keeps for the next phone
 *   (native/android/app/src/main/res/xml/pj_backup_rules.xml)
 *
 * Every edit goes through `mustReplace`: the day the Capacitor template no
 * longer has the line it looks for, the script stops, rather than letting an
 * app without its permission or its plugin go to the store.
 *
 * Usage: node scripts/setup-android.mjs [android folder]
 * Icons and splash screens: @capacitor/assets, from assets/logo.png
 * Icône thématique Android 13+ : couche monochrome copiée depuis assets/themed/
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildAndroidIntentFilter, APP_LINK_DOMAIN } from "./lib/app-links.mjs";
import { ENV } from "./lib/environments.mjs";
import { replacer } from "./lib/must-replace.mjs";
import { generateIcons } from "./lib/native-icons.mjs";
import { buildTehilimAsset, TEHILIM_ASSET } from "./lib/watch-tehilim.mjs";
import { ANDROID_DENSITIES, ANDROID_MONOCHROME, withMonochromeLayer } from "./lib/app-icon.mjs";

const root = join(import.meta.dirname, "..");
// The folder can be given: src/__tests__/androidSetup.test.ts runs this script
// on a copy of the Capacitor template.
const androidDir = process.argv[2] ?? join(root, "android");
const mustReplace = replacer(
  "setup-android",
  "node_modules/@capacitor/cli/assets/android-template.tar.gz",
);

if (!existsSync(androidDir)) {
  console.error("setup-android: dossier android/ absent, lancer `npx cap add android` d'abord.");
  process.exit(1);
}

// 1. local.properties (SDK)
const localProps = join(androidDir, "local.properties");
if (!existsSync(localProps)) {
  const sdkDir = process.env.ANDROID_HOME ?? join(homedir(), "Library/Android/sdk");
  writeFileSync(localProps, `sdk.dir=${sdkDir}\n`);
  console.log(`setup-android: local.properties créé (sdk.dir=${sdkDir})`);
}

// 2. Manifest permissions.
//    The manifest of a Capacitor plugin is merged into the app's, but the one
//    of @capacitor/geolocation is empty: without the ACCESS_COARSE_LOCATION
//    line below, requestPermissions() is refused outright and the Horaires
//    page stays on Paris. @capacitor/file-transfer ships the same empty
//    manifest, with the same consequence on the two storage permissions: it is
//    up to the app to declare what its plugins need.
//    ACCESS_FINE_LOCATION is left out on purpose. The zmanim need no more than
//    the neighbourhood, and Google Play asks every app that declares it to
//    justify precise location in the console. Never ask for the `location`
//    alias of the plugin, which needs it: only `coarseLocation`.
//    See src/__tests__/androidLocationPermission.test.ts
const manifestPath = join(androidDir, "app/src/main/AndroidManifest.xml");
let manifest = readFileSync(manifestPath, "utf8");
const PERMISSIONS = [
  {
    name: "android.permission.POST_NOTIFICATIONS",
    comment: "Rappel de lecture quotidien (Android 13+ exige la permission explicite)",
  },
  {
    name: "android.permission.SCHEDULE_EXACT_ALARM",
    comment:
      "Rappels d'horaires à l'heure exacte (sans elle, Android les garde pour ses fenêtres de veille et un rappel de dix minutes avant arrive après l'horaire)",
  },
  {
    name: "android.permission.ACCESS_COARSE_LOCATION",
    comment: "Times of day (zmanim) computed for the device's approximate position",
  },
  {
    name: "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    comment:
      "Écoute des cours en arrière-plan : @capgo/capacitor-media-session tient la notification\n         de lecture dans un service de premier plan de type mediaPlayback. Son manifest ne\n         déclare que FOREGROUND_SERVICE ; depuis Android 14, démarrer ce service sans cette\n         permission-ci lève une SecurityException et ferme l'app à la première lecture.\n         Voir src/__tests__/mediaSessionAndroid.test.ts",
  },
  {
    name: "android.permission.ACCESS_NOTIFICATION_POLICY",
    comment:
      "Quiet modes offered when a tefila opens (PjQuietPlugin): without this line the app\n         is not even listed under Do Not Disturb access, and Do Not Disturb and silent\n         cannot be set from it. See src/__tests__/prayerQuiet.test.ts",
  },
  {
    name: "android.permission.CAMERA",
    comment: "Miroir des téfilines (caméra frontale) et « Trouver la lune » (caméra arrière) : rien n'est enregistré",
  },
  {
    name: "android.permission.READ_EXTERNAL_STORAGE",
    comment:
      "Téléchargement d'un livre hors ligne : sous Android 11, @capacitor/file-transfer\n         exige que ces deux permissions soient déclarées avant tout transfert, et son\n         propre manifest est vide. Sans elles, Capacitor refuse le téléchargement d'office\n         (« Missing the following permissions in AndroidManifest.xml ») et la bibliothèque\n         reste inaccessible hors ligne. maxSdkVersion=29 : à partir d'Android 11 le plugin\n         ne les consulte plus, et les fichiers vivent de toute façon dans l'espace privé de\n         l'app (Directory.Data). Voir src/__tests__/androidStoragePermissions.test.ts",
    attributes: 'android:maxSdkVersion="29"',
  },
  {
    name: "android.permission.WRITE_EXTERNAL_STORAGE",
    attributes: 'android:maxSdkVersion="29"',
  },
];
for (const { name, comment, attributes } of [...PERMISSIONS].reverse()) {
  if (manifest.includes(name)) continue;
  const extra = attributes ? ` ${attributes}` : "";
  const line = `${comment ? `\n    <!-- ${comment} -->` : ""}\n    <uses-permission android:name="${name}"${extra} />`;
  manifest = mustReplace(
    manifest,
    /(<uses-permission android:name="android\.permission\.INTERNET"\s*\/>)/,
    `$1${line}`,
    `permission ${name}`,
  );
  console.log(`setup-android: permission ${name.split(".").pop()} ajoutée au manifest`);
}
// La caméra reste facultative : déclarer la permission suffirait à écarter du
// Play Store les appareils qui n'en ont pas, alors que tout le reste de l'app
// leur va.
const CAMERA_FEATURE =
  '<uses-feature android:name="android.hardware.camera" android:required="false" />';
if (!manifest.includes('android:name="android.hardware.camera"')) {
  manifest = mustReplace(
    manifest,
    /(<uses-permission android:name="android\.permission\.INTERNET"\s*\/>)/,
    `$1\n\n    ${CAMERA_FEATURE}`,
    "optional camera",
  );
  console.log("setup-android: caméra déclarée facultative (uses-feature)");
}


// Petite icône des notifications push. Sans ces deux meta-data, Firebase
// affiche les push reçues app fermée avec l'icône du lanceur, qu'Android réduit
// à sa seule opacité : une pastille pleine, ou l'icône générique du système.
// ic_stat_pj (the logo's star in white, 24 dp, see lib/app-icon.mjs)
// et sa teinte vivent dans native/android/, recopié plus bas avec les widgets.
// Les notifications locales (rappels d'horaires, push rejouées au premier plan)
// prennent la même icône par capacitor.config.ts.
const NOTIFICATION_META = [
  { name: "com.google.firebase.messaging.default_notification_icon", resource: "@drawable/ic_stat_pj" },
  { name: "com.google.firebase.messaging.default_notification_color", resource: "@color/pj_notification" },
];
const missingNotificationMeta = NOTIFICATION_META.filter(({ name }) => !manifest.includes(name));
if (missingNotificationMeta.length > 0) {
  const lines = missingNotificationMeta
    .map(({ name, resource }) => `        <meta-data\n            android:name="${name}"\n            android:resource="${resource}" />`)
    .join("\n");
  manifest = mustReplace(
    manifest,
    /(<application\b[^>]*>)/,
    `$1\n\n        <!-- Small icon of the push notifications (see docs/app-native.md) -->\n${lines}\n`,
    "icon of the push notifications",
  );
  console.log("setup-android: icône des notifications push déclarée dans le manifest");
}

// What Android backs up: the settings, not the texts, the session or the push
// token (the files say why). Two attributes, one per generation of Android.
if (!manifest.includes("android:dataExtractionRules")) {
  manifest = mustReplace(
    manifest,
    /(\n\s*)android:allowBackup="true"/,
    `$&$1android:fullBackupContent="@xml/pj_backup_rules"$1android:dataExtractionRules="@xml/pj_data_extraction_rules"`,
    "backup rules",
  );
  console.log("setup-android: backup rules declared in the manifest");
}

// The service behind the player of the chiourim. Its own manifest exports it,
// so any app of the phone could start it; only the app itself does (the plugin,
// and the receiver of the headset buttons, which looks for it in its package).
if (!manifest.includes("MediaSessionService")) {
  manifest = mustReplace(
    manifest,
    /(<manifest )/,
    `$1xmlns:tools="http://schemas.android.com/tools" `,
    "tools namespace",
  );
  manifest = mustReplace(
    manifest,
    /(\n\s*<\/application>)/,
    `

        <!-- Started and bound by the app alone: exported by the plugin, not here. -->
        <service
            android:name="com.capgo.mediasession.MediaSessionService"
            android:exported="false"
            tools:replace="android:exported" />$1`,
    "MediaSessionService not exported",
  );
  console.log("setup-android: MediaSessionService closed to the other apps");
}

writeFileSync(manifestPath, manifest);

// 3. google-services.json (config Firebase, requis pour auth native + push)
const gsSource = join(root, "google-services.json");
const gsDest = join(androidDir, "app/google-services.json");
if (existsSync(gsSource) && !existsSync(gsDest)) {
  copyFileSync(gsSource, gsDest);
  console.log("setup-android: google-services.json copié dans android/app/");
} else if (!existsSync(gsDest)) {
  console.warn(
    "setup-android: ⚠️ google-services.json introuvable, l'auth native Google et le push ne fonctionneront pas.\n" +
      `  Console Firebase → projet ${ENV.firebase.projectId} → app Android ${ENV.appId} → télécharger google-services.json\n` +
      "  puis le placer à la racine du repo ou dans android/app/.",
  );
}

// 4. Signature release (signingConfigs.release lisant keystore.properties,
//    fallback debug si absent) + versionName aligné sur le tag git
const appBuildGradlePath = join(androidDir, "app/build.gradle");
const appBuildGradle = readFileSync(appBuildGradlePath, "utf8");
if (!appBuildGradle.includes("keystorePropertiesFile")) {
  let patched = mustReplace(
    appBuildGradle,
    "apply plugin: 'com.android.application'\n",
    `apply plugin: 'com.android.application'

// Clé de signature release (android/keystore.properties, git-ignoré, voir
// docs/android-ci-cd.md). Absente sur les autres machines/CI :
// le build de release retombe alors sur la signature debug pour ne pas casser
// \`./gradlew bundleRelease\`/\`assembleRelease\` ailleurs que sur la machine qui
// publie réellement sur le Play Store.
def keystorePropertiesFile = rootProject.file("keystore.properties")
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}
`,
    "reading keystore.properties",
  );
  patched = mustReplace(patched, 'versionName "1.0"', 'versionName "3.0.0"', "versionName");
  patched = mustReplace(
    patched,
    /(\s*)(buildTypes \{\s*\n\s*release \{\s*\n)/,
    `$1signingConfigs {
        release {
            if (keystorePropertiesFile.exists()) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }
$1$2            signingConfig keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug
`,
    "release signature",
  );
  writeFileSync(appBuildGradlePath, patched);
  console.log("setup-android: signingConfigs.release + versionName ajoutés à build.gradle");
}

// 4 bis. Identité de l'app selon l'environnement (PJ_ENV, voir
//    scripts/lib/environments.mjs). `cap add` écrit l'applicationId et le nom
//    de capacitor.config.ts, c'est-à-dire ceux de la production : l'app de
//    staging reçoit ici les siens, pour s'installer à côté de la vraie
//    (docs/staging.md). Le package Java, lui, ne change pas : les sources de
//    native/android/ restent dans fr.petitejerusalem.app.
{
  const gradle = readFileSync(appBuildGradlePath, "utf8");
  if (!gradle.includes(`applicationId "${ENV.appId}"`)) {
    const withId = mustReplace(
      gradle,
      /applicationId "[^"]+"/,
      `applicationId "${ENV.appId}"`,
      "applicationId",
    );
    writeFileSync(appBuildGradlePath, withId);
    console.log(`setup-android: applicationId ${ENV.appId}`);
  }
  const stringsPath = join(androidDir, "app/src/main/res/values/strings.xml");
  if (existsSync(stringsPath)) {
    const strings = readFileSync(stringsPath, "utf8");
    const named = strings.replace(
      /(<string name="(?:app_name|title_activity_main)">)[^<]*(<\/string>)/g,
      `$1${ENV.appName}$2`,
    );
    if (!named.includes(`<string name="app_name">${ENV.appName}</string>`)) {
      console.error("setup-android: app_name is missing from strings.xml, the Capacitor template has changed.");
      process.exit(1);
    }
    if (named !== strings) {
      writeFileSync(stringsPath, named);
      console.log(`setup-android: nom de l'app « ${ENV.appName} »`);
    }
  }
}

// 5. Modèle de keystore.properties (le vrai fichier reste git-ignoré et doit
//    être rempli à la main avec les valeurs du keystore réel)
const keystorePropertiesExample = join(androidDir, "keystore.properties.example");
if (!existsSync(keystorePropertiesExample)) {
  writeFileSync(
    keystorePropertiesExample,
    `storeFile=/Users/phenixel/petite-jerusalem-release.keystore\nstorePassword=***\nkeyAlias=petite-jerusalem\nkeyPassword=***\n`,
  );
  console.log("setup-android: keystore.properties.example créé (à copier en keystore.properties et remplir)");
}

// 6. Icônes launcher + splash générées depuis assets/logo.png. Sans cette
//    étape, un android/ fraîchement scaffoldé garde les icônes par défaut de
//    Capacitor (ou d'anciennes icônes), différentes de la fiche Play Store.
//    Marqueur d'idempotence : le splash-dark n'existe pas dans le scaffold nu.
const generatedMarker = join(androidDir, "app/src/main/res/drawable-port-night-xxxhdpi/splash.png");
if (!existsSync(generatedMarker)) {
  generateIcons("android", root);
}

// 7. Icône adaptative : @capacitor/assets insère la couche de fond avec un
//    inset de 16.7 %, ce qui laisse un anneau autour de l'icône sur le
//    launcher. On remplace le fond par une couleur pleine (le crème du logo),
//    seule la couche avant garde son inset.
//
//    On pose aussi la couche monochrome, celle des « icônes thématiques »
//    d'Android 13+ : quand l'option est activée dans les réglages du
//    téléphone, le lanceur ne montre plus l'icône en couleurs mais cette
//    silhouette, teinte aux couleurs du fond d'écran et du mode clair/sombre.
//    Sans elle, Android n'a rien à teindre et laisse l'app en couleurs au
//    milieu d'un écran d'accueil accordé : c'est le seul moyen, sur Android,
//    d'avoir une icône qui suive le thème de l'appareil.
//    Les PNG sont versionnés dans assets/themed/, dérivés hors du dépôt
//    des PNG de la graphiste (voir lib/app-icon.mjs).
const launcherBgColor = join(androidDir, "app/src/main/res/values/ic_launcher_background.xml");
const anydpiDir = join(androidDir, "app/src/main/res/mipmap-anydpi-v26");
if (existsSync(anydpiDir)) {
  writeFileSync(
    launcherBgColor,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFF9F3</color>\n</resources>`,
  );

  let monochromeCopied = 0;
  for (const { name } of ANDROID_DENSITIES) {
    const source = join(root, `assets/themed/monochrome-${name}.png`);
    if (!existsSync(source)) continue;
    const densityDir = join(androidDir, `app/src/main/res/mipmap-${name}`);
    mkdirSync(densityDir, { recursive: true });
    copyFileSync(source, join(densityDir, `${ANDROID_MONOCHROME}.png`));
    monochromeCopied++;
  }
  if (monochromeCopied) {
    console.log(`setup-android: couche monochrome copiée (${monochromeCopied} densités)`);
  } else {
    console.warn(
      "setup-android: ⚠️ assets/themed/ est vide, pas d'icône thématique.\n" +
        "  Y déposer monochrome-<densité>.png, dérivés du logo (voir lib/app-icon.mjs).",
    );
  }

  for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
    const iconXmlPath = join(anydpiDir, name);
    if (!existsSync(iconXmlPath)) continue;
    const iconXml = readFileSync(iconXmlPath, "utf8");
    const SOLID = `<background android:drawable="@color/ic_launcher_background" />`;
    const solidBackground = /<background android:drawable="@color\/ic_launcher_background"\s*\/>/.test(iconXml)
      ? iconXml
      : mustReplace(iconXml, /<background>[\s\S]*?<\/background>/, SOLID, `solid background of ${name}`);
    const patched = monochromeCopied ? withMonochromeLayer(solidBackground) : solidBackground;
    if (patched !== iconXml) {
      writeFileSync(iconXmlPath, patched);
      console.log(`setup-android: fond plein et couche monochrome appliqués à ${name}`);
    }
  }
}

// 8. Barre système aux couleurs de l'app (statusBarColor est ignoré par les
//    API récentes ; c'est le windowBackground qui colore la bande sous la
//    barre d'état en edge-to-edge). Valeurs synchronisées avec
//    src/assets/main.css (--color-bg-beige et le fond sombre du body) et
//    src/composables/useNativeStatusBar.ts.
const stylesPath = join(androidDir, "app/src/main/res/values/styles.xml");
const styles = readFileSync(stylesPath, "utf8");
const noActionBarMarker =
  '<style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">';
if (!styles.includes("android:windowBackground")) {
  writeFileSync(
    stylesPath,
    mustReplace(
      styles,
      noActionBarMarker,
      `${noActionBarMarker}
        <item name="android:statusBarColor">#FFF9F3</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#FFFFFF</item>
        <item name="android:windowLightNavigationBar">true</item>
        <item name="android:windowBackground">#FFF9F3</item>`,
      "colors of the system bars",
    ),
  );
  console.log("setup-android: couleurs de barre système ajoutées à styles.xml");
}
const nightDir = join(androidDir, "app/src/main/res/values-night");
const nightStyles = join(nightDir, "styles.xml");
if (!existsSync(nightStyles)) {
  mkdirSync(nightDir, { recursive: true });
  writeFileSync(
    nightStyles,
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <!-- Mode sombre : la barre système suit le fond sombre de l'app (main.css). -->
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:statusBarColor">#111827</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:navigationBarColor">#1F2937</item>
        <item name="android:windowLightNavigationBar">false</item>
        <item name="android:windowBackground">#111827</item>
    </style>
</resources>
`,
  );
  console.log("setup-android: values-night/styles.xml créé (barre système sombre)");
}

// 9. Widgets d'écran d'accueil (Horaires, Lecture du jour) : le code natif
//    vit dans native/android/ (versionné) et se recopie ici à chaque setup
//    android/ étant régénéré de zéro par la CI. Les providers lisent les
//    payloads JSON que l'app pousse via le plugin PjWidgets (voir
//    src/services/widgetService.ts et docs/app-widgets.md).
//    Copié AVANT le patch de MainActivity ci-dessous, qui référence la classe
//    PjWidgetsPlugin : un échec de copie doit interrompre avant ce patch,
//    jamais après (android/ resterait incompilable).
const widgetsSource = join(root, "native/android/app/src/main");
cpSync(widgetsSource, join(androidDir, "app/src/main"), { recursive: true });
console.log("setup-android: fichiers widgets copiés depuis native/android/");

//    Enregistrement du plugin + désactivation de l'overscroll (l'étirement
//    d'Android déforme toute la WebView ; le CSS overscroll-behavior ne
//    suffit pas). Patchs ADDITIFS : une MainActivity personnalisée à la main
//    n'est jamais réécrite en entier, chaque insertion est indépendante.
const mainActivityPath = join(
  androidDir,
  "app/src/main/java/fr/petitejerusalem/app/MainActivity.java",
);
if (!existsSync(mainActivityPath)) {
  // Without this file the app would open, but without its widgets, its watch,
  // its compass and its quiet modes.
  console.error(`setup-android: ${mainActivityPath} is missing, the Capacitor template has changed.`);
  process.exit(1);
}
{
  let mainActivity = readFileSync(mainActivityPath, "utf8");
  // Scaffold nu (pas de onCreate) : on pose le squelette complet.
  if (!mainActivity.includes("onCreate")) {
    mainActivity = `package fr.petitejerusalem.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
    }
}
`;
  }
  if (!mainActivity.includes("PjWidgetsPlugin")) {
    // Le plugin doit être connu du bridge avant sa création (avant super.onCreate).
    mainActivity = mustReplace(
      mainActivity,
      /(\n\s*)(super\.onCreate\(savedInstanceState\);)/,
      `$1// Widgets d'écran d'accueil (voir native/android/ et docs/app-widgets.md).$1registerPlugin(PjWidgetsPlugin.class);$1$2`,
      "PjWidgets plugin in MainActivity",
    );
    console.log("setup-android: plugin PjWidgets enregistré dans MainActivity");
  }
  if (!mainActivity.includes("PjWatchPlugin")) {
    // Pont vers la montre (voir native/wear/ et docs/app-watch.md), même
    // règle que ci-dessus : connu du bridge avant sa création.
    mainActivity = mustReplace(
      mainActivity,
      /(\n\s*)(super\.onCreate\(savedInstanceState\);)/,
      `$1// Montre Wear OS (voir native/wear/ et docs/app-watch.md).$1registerPlugin(PjWatchPlugin.class);$1$2`,
      "PjWatch plugin in MainActivity",
    );
    console.log("setup-android: plugin PjWatch enregistré dans MainActivity");
  }
  if (!mainActivity.includes("PjCompassPlugin")) {
    // L'étalonnage du magnétomètre, pour la précision de la boussole du
    // Kotel (src/services/nativeCompassAccuracy.ts), même règle que
    // ci-dessus.
    mainActivity = mustReplace(
      mainActivity,
      /(\n\s*)(super\.onCreate\(savedInstanceState\);)/,
      `$1// Précision de la boussole du Kotel (voir docs/app-native.md).$1registerPlugin(PjCompassPlugin.class);$1$2`,
      "PjCompass plugin in MainActivity",
    );
    console.log("setup-android: plugin PjCompass enregistré dans MainActivity");
  }
  if (!mainActivity.includes("PjQuietPlugin")) {
    // The quiet modes offered when a tefila opens
    // (src/services/prayerQuiet.ts), same rule as above.
    mainActivity = mustReplace(
      mainActivity,
      /(\n\s*)(super\.onCreate\(savedInstanceState\);)/,
      `$1// Quiet modes when a tefila opens (see docs/app-native.md).$1registerPlugin(PjQuietPlugin.class);$1$2`,
      "PjQuiet plugin in MainActivity",
    );
    console.log("setup-android: plugin PjQuiet enregistré dans MainActivity");
  }
  if (!mainActivity.includes("setOverScrollMode")) {
    mainActivity = mustReplace(
      mainActivity,
      /(\n\s*)(super\.onCreate\(savedInstanceState\);)/,
      `$1$2$1// L'étirement d'overscroll d'Android (stretch) déforme toute la$1// WebView, bottom bar comprise ; le CSS overscroll-behavior ne le$1// désactive pas, seul le mode natif de la vue le fait.$1this.bridge.getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);`,
      "overscroll in MainActivity",
    );
    if (!mainActivity.includes("import android.view.View;")) {
      mainActivity = mustReplace(
        mainActivity,
        "import com.getcapacitor.BridgeActivity;",
        "import android.view.View;\nimport com.getcapacitor.BridgeActivity;",
        "import of View in MainActivity",
      );
    }
    console.log("setup-android: overscroll désactivé dans MainActivity");
  }
  writeFileSync(mainActivityPath, mainActivity);
}

// 10. Déclaration des widgets dans le manifest.
//     Un receiver par widget, comme le WidgetBundle côté iOS : les deux
//     plateformes en proposent les mêmes huit (un test le vérifie,
//     src/__tests__/widgetParity.test.ts).
const WIDGET_RECEIVERS = [
  { provider: "HorairesWidgetProvider", label: "horaires", info: "widget_horaires_info" },
  { provider: "EssentialsWidgetProvider", label: "essentials", info: "widget_essentials_info" },
  { provider: "ShemaWidgetProvider", label: "shema", info: "widget_shema_info" },
  { provider: "LectureWidgetProvider", label: "lecture", info: "widget_lecture_info" },
  { provider: "LibraryWidgetProvider", label: "library", info: "widget_library_info" },
  { provider: "SidourWidgetProvider", label: "sidour", info: "widget_sidour_info" },
  { provider: "TehilimWidgetProvider", label: "tehilim", info: "widget_tehilim_info" },
  {
    provider: "ZmanimShortcutWidgetProvider",
    label: "zmanim_shortcut",
    info: "widget_zmanim_shortcut_info",
  },
  {
    provider: "LectureShortcutWidgetProvider",
    label: "lecture_shortcut",
    info: "widget_lecture_shortcut_info",
  },
];

let widgetManifest = readFileSync(manifestPath, "utf8");
const missingReceivers = WIDGET_RECEIVERS.filter(
  ({ provider }) => !widgetManifest.includes(provider),
);
if (missingReceivers.length > 0) {
  const receivers = missingReceivers
    .map(
      ({ provider, label, info }) => `        <receiver
            android:name=".${provider}"
            android:exported="false"
            android:label="@string/pj_widget_${label}_label">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/${info}" />
        </receiver>`,
    )
    .join("\n");
  widgetManifest = mustReplace(
    widgetManifest,
    /(\n\s*<\/application>)/,
    `

        <!-- Widgets d'écran d'accueil (voir native/android/ et docs/app-widgets.md) -->
${receivers}$1`,
    "widget receivers",
  );
  writeFileSync(manifestPath, widgetManifest);
  console.log(
    `setup-android: ${missingReceivers.length} widgets déclarés dans le manifest`,
  );
}

// 11. Connexion Google native : sans ces variables, le plugin
//     @capacitor-firebase/authentication retombe sur androidx.credentials
//     1.2.0-rc01, une release candidate dont le Credential Manager est cassé
//     sur certains appareils (le bouton Google ne fait alors rien du tout,
//     issue capawesome capacitor-firebase#836). On épingle des versions stables.
const variablesGradlePath = join(androidDir, "variables.gradle");
const variablesGradle = readFileSync(variablesGradlePath, "utf8");
if (!variablesGradle.includes("androidxCredentialsVersion")) {
  writeFileSync(
    variablesGradlePath,
    mustReplace(
      variablesGradle,
      /\n\}/,
      `

    // Connexion Google native (@capacitor-firebase/authentication).
    // rgcfaIncludeGoogle embarque les dépendances Google du plugin dans l'app
    // (sinon elles sont compileOnly et le runtime hérite des versions
    // transitives de firebase-auth, dont androidx.credentials 1.2.0-rc01, une
    // release candidate dont le Credential Manager est cassé sur certains
    // appareils : le bouton Google ne fait alors rien du tout, issue capawesome
    // capacitor-firebase#836). On épingle donc des versions stables.
    rgcfaIncludeGoogle = true
    androidxCredentialsVersion = '1.5.0'
    androidxCredentialsPlayServicesAuthVersion = '1.5.0'
    playServicesAuthVersion = '21.3.0'
    librariesIdentityGoogleidVersion = '1.1.1'
}`,
      "versions of androidx.credentials",
    ),
  );
  console.log("setup-android: versions androidx.credentials épinglées dans variables.gradle");
}

// 12. App Links : les liens du site ouvrent l'app installée.
//     `autoVerify` fait vérifier le domaine par le système à l'installation,
//     contre le fichier /.well-known/assetlinks.json servi par le site (écrit
//     par scripts/well-known.mjs). Sans cette vérification, Android afficherait
//     un sélecteur d'application au lieu d'ouvrir l'app ; sans intent-filter du
//     tout, le lien resterait au navigateur.
//     Les chemins couverts viennent de scripts/lib/app-links.mjs : la liste est
//     volontairement positive, `/__/auth/` (redirection Firebase Auth) ne doit
//     surtout pas être capturé.
const linksManifest = readFileSync(manifestPath, "utf8");
if (linksManifest.includes("android:autoVerify")) {
  console.log("setup-android: App Links déjà déclarés dans le manifest");
} else {
  const patched = mustReplace(
    linksManifest,
    /(<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>\s*<\/intent-filter>)/,
    `$1\n\n${buildAndroidIntentFilter()}`,
    "App Links (docs/app-links.md)",
  );
  writeFileSync(manifestPath, patched);
  console.log(`setup-android: App Links déclarés pour ${APP_LINK_DOMAIN}`);
}

// 13. Montre Wear OS.
//     Le pont vers la montre (PjWatchPlugin, copié plus haut avec le reste de
//     native/android/) parle au Data Layer de Google Play services : la
//     dépendance doit être déclarée côté téléphone comme côté montre.
const appGradle = readFileSync(appBuildGradlePath, "utf8");
if (!appGradle.includes("play-services-wearable")) {
  writeFileSync(
    appBuildGradlePath,
    mustReplace(
      appGradle,
      /(\n\s*implementation project\(':capacitor-android'\))/,
      `$1
    // Data Layer : le pont vers la montre (PjWatchPlugin, docs/app-watch.md).
    implementation "com.google.android.gms:play-services-wearable:19.0.0"`,
      "play-services-wearable",
    ),
  );
  console.log("setup-android: play-services-wearable ajouté aux dépendances de l'app");
}

//     Le module de la montre lui-même : code versionné dans native/wear/,
//     recopié ici (android/ est régénéré de zéro par la CI) et déclaré dans
//     settings.gradle. Voir docs/app-watch.md.
const wearDir = join(androidDir, "wear");
cpSync(join(root, "native/wear"), wearDir, { recursive: true });
console.log("setup-android: module Wear OS copié depuis native/wear/");
// La montre et le téléphone doivent partager l'applicationId pour se parler
// (Data Layer) : celle de l'app de staging suit donc la sienne.
{
  const wearGradlePath = join(wearDir, "build.gradle");
  const wearGradle = readFileSync(wearGradlePath, "utf8");
  if (!wearGradle.includes(`applicationId "${ENV.appId}"`)) {
    writeFileSync(
      wearGradlePath,
      mustReplace(wearGradle, /applicationId "[^"]+"/, `applicationId "${ENV.appId}"`, "applicationId of the watch"),
    );
  }
}

const settingsGradlePath = join(androidDir, "settings.gradle");
const settingsGradle = readFileSync(settingsGradlePath, "utf8");
if (!settingsGradle.includes("':wear'")) {
  writeFileSync(settingsGradlePath, `${settingsGradle.trimEnd()}\n\n// App Wear OS (docs/app-watch.md)\ninclude ':wear'\n`);
  console.log("setup-android: module :wear déclaré dans settings.gradle");
}

//     Les icônes : celles de l'app, générées plus haut depuis assets/logo.png.
//     La montre n'a pas de jeu à elle, et n'en veut pas : c'est la même app.
const appResDir = join(androidDir, "app/src/main/res");
const wearResDir = join(wearDir, "src/main/res");
for (const dir of readdirSync(appResDir)) {
  if (!dir.startsWith("mipmap")) continue;
  cpSync(join(appResDir, dir), join(wearResDir, dir), { recursive: true });
}
//     L'icône adaptative référence cette couleur (posée à l'étape 7) : sans
//     elle, le module ne compilerait pas.
const launcherBackground = join(appResDir, "values/ic_launcher_background.xml");
if (existsSync(launcherBackground)) {
  copyFileSync(launcherBackground, join(wearResDir, "values/ic_launcher_background.xml"));
}

//     Les Tehilim embarqués : les 150 psaumes, nettoyés une fois pour toutes
//     (scripts/lib/watch-tehilim.mjs). Ils ne transitent pas par le Data
//     Layer, la montre les lit chez elle, sans téléphone à portée.
const wearAssets = join(wearDir, "src/main/assets");
mkdirSync(wearAssets, { recursive: true });
const tehilim = JSON.parse(readFileSync(join(root, "public/texts/tehilim.json"), "utf8"));
writeFileSync(join(wearAssets, TEHILIM_ASSET), JSON.stringify(buildTehilimAsset(tehilim)));
console.log("setup-android: Tehilim embarqués dans les assets de la montre");

// 14. Minification R8 de la release.
//     Le scaffold Capacitor laisse `minifyEnabled false` : rien n'est ni
//     élagué ni renommé, et la Play Console signale l'AAB comme insuffisamment
//     optimisé (3 % d'obscurcissement sur la 3.9.5, seuil à 25 %, sanction
//     annoncée sur la visibilité de la fiche). R8 supprime le code mort,
//     l'optimise et renomme ce qui n'a pas à garder son nom ; les exceptions
//     vivent dans native/android/app/proguard-rules.pro, recopié ici.
//     Le fichier de règles par défaut passe à sa variante `-optimize` : l'autre
//     porte `-dontoptimize`, qui éteint justement l'optimisation mesurée.
//     Les ressources, elles, ne sont pas élaguées (`shrinkResources` reste
//     absent) : le Play Store ne mesure que le code, et plusieurs plugins
//     Capacitor résolvent leurs drawables par leur nom à l'exécution
//     (AssetUtil.getResourceID), ce qu'un élagage de ressources ne voit pas.
copyFileSync(
  join(root, "native/android/app/proguard-rules.pro"),
  join(androidDir, "app/proguard-rules.pro"),
);
const releaseGradle = readFileSync(appBuildGradlePath, "utf8");
if (!releaseGradle.includes("minifyEnabled true")) {
  writeFileSync(
    appBuildGradlePath,
    mustReplace(
      mustReplace(releaseGradle, "minifyEnabled false", "minifyEnabled true", "R8 minification"),
      "getDefaultProguardFile('proguard-android.txt')",
      "getDefaultProguardFile('proguard-android-optimize.txt')",
      "R8 optimization",
    ),
  );
  console.log("setup-android: minification R8 activée pour la release");
}

console.log("setup-android: terminé.");

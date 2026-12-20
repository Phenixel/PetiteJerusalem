/**
 * The languages of the iOS app, as Xcode knows them.
 *
 * The interface is trilingual through vue-i18n, which iOS cannot see: what it
 * reads is the bundle. Two things depend on it, the language of the system
 * prompts (why the app wants the position, or the camera) and the languages
 * the App Store lists. With only `CFBundleLocalizations` in Info.plist, the
 * prompts were in French for everyone. Each language therefore gets its
 * `<language>.lproj/InfoPlist.strings`, gathered in a variant group of the
 * Xcode project.
 *
 * Like xcode-widgets.mjs, this module does not touch the disk: it takes a
 * pbxproj and returns another, so it can be tested without macOS
 * (src/__tests__/iosLanguages.test.ts).
 */
import { createHash } from "node:crypto";

/** French first: the development region, what iOS falls back on. */
export const IOS_LANGUAGES = ["fr", "en", "he"];

const FILE = "InfoPlist.strings";

/** Why the app asks for a permission: the text iOS puts in its prompt. */
export const PURPOSES = {
  fr: {
    location:
      "Votre position sert à calculer les horaires du jour (zmanim) sur votre appareil. Elle n’est envoyée nulle part.",
    camera:
      "La caméra sert de miroir pour placer les téfilines de la tête, et à trouver la lune dans le ciel pour Birkat Halevana. L’image reste sur votre appareil, rien n’est enregistré ni envoyé.",
  },
  en: {
    location:
      "Your location is used to compute the times of the day (zmanim) on your device. It is never sent anywhere.",
    camera:
      "The camera is used as a mirror to place the head tefillin, and to find the moon in the sky for Birkat Halevana. The picture stays on your device: nothing is recorded or sent.",
  },
  he: {
    location: "המיקום שלכם משמש לחישוב זמני היום במכשיר עצמו. הוא אינו נשלח לשום מקום.",
    camera:
      "המצלמה משמשת כמראה להנחת תפילין של ראש, ולמציאת הלבנה בשמיים לברכת הלבנה. התמונה נשארת במכשיר שלכם, ודבר אינו מוקלט או נשלח.",
  },
};

/** Which Info.plist keys carry which purpose. */
export const PURPOSE_KEYS = {
  NSLocationWhenInUseUsageDescription: "location",
  // Never shown: the app only asks "while using the app". Apple wants the
  // string because a library of @capacitor/geolocation names the "always" API
  // (ITMS-90683 on build 3.7.0).
  NSLocationAlwaysAndWhenInUseUsageDescription: "location",
  NSCameraUsageDescription: "camera",
};

/** The InfoPlist.strings of a language. */
export function infoPlistStrings(language) {
  const purposes = PURPOSES[language];
  return (
    Object.entries(PURPOSE_KEYS)
      .map(([key, purpose]) => `"${key}" = "${purposes[purpose].replaceAll('"', '\\"')}";`)
      .join("\n") + "\n"
  );
}

const objectId = (seed) =>
  createHash("md5").update(`ios-languages#${seed}`).digest("hex").slice(0, 24).toUpperCase();

function insert(pbxproj, anchor, replacement, what) {
  const next = pbxproj.replace(anchor, replacement);
  if (next === pbxproj) throw new Error(`anchor not found in the pbxproj (${what})`);
  return next;
}

/**
 * Registers the InfoPlist.strings of every language in the App target.
 * Idempotent. To call before the widget and watch targets are added: the
 * Resources phase aimed at is the first of the file, the app's.
 */
export function addInfoPlistLanguages(pbxproj) {
  if (pbxproj.includes(`/* ${FILE} */`)) return pbxproj;
  const groupId = objectId("variantGroup");
  const buildId = objectId("buildFile");
  const refs = IOS_LANGUAGES.map((language) => ({ language, id: objectId(`${language}#fileRef`) }));

  let out = insert(
    pbxproj,
    "/* End PBXBuildFile section */",
    (end) =>
      `\t\t${buildId} /* ${FILE} in Resources */ = {isa = PBXBuildFile; fileRef = ${groupId} /* ${FILE} */; };\n${end}`,
    "PBXBuildFile",
  );
  out = insert(
    out,
    "/* End PBXFileReference section */",
    (end) =>
      refs
        .map(
          ({ language, id }) =>
            `\t\t${id} /* ${language} */ = {isa = PBXFileReference; fileEncoding = 4; lastKnownFileType = text.plist.strings; name = ${language}; path = ${language}.lproj/${FILE}; sourceTree = "<group>"; };\n`,
        )
        .join("") + end,
    "PBXFileReference",
  );
  out = insert(
    out,
    "/* End PBXVariantGroup section */",
    (end) =>
      `\t\t${groupId} /* ${FILE} */ = {\n\t\t\tisa = PBXVariantGroup;\n\t\t\tchildren = (\n` +
      refs.map(({ language, id }) => `\t\t\t\t${id} /* ${language} */,\n`).join("") +
      `\t\t\t);\n\t\t\tname = ${FILE};\n\t\t\tsourceTree = "<group>";\n\t\t};\n${end}`,
    "PBXVariantGroup",
  );
  out = insert(
    out,
    /(\/\* App \*\/ = \{\s*isa = PBXGroup;[\s\S]*?children = \(\n)/,
    (head) => `${head}\t\t\t\t${groupId} /* ${FILE} */,\n`,
    "App group",
  );
  out = insert(
    out,
    /(isa = PBXResourcesBuildPhase;[\s\S]*?files = \(\n)/,
    (head) => `${head}\t\t\t\t${buildId} /* ${FILE} in Resources */,\n`,
    "Resources phase",
  );
  return insert(
    out,
    /knownRegions = \([\s\S]*?\);/,
    () =>
      `knownRegions = (\n${[...IOS_LANGUAGES, "Base"].map((region) => `\t\t\t\t${region},\n`).join("")}\t\t\t);`,
    "knownRegions",
  );
}

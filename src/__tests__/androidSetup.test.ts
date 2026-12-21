import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * scripts/setup-android.mjs, run on the template Capacitor really ships.
 *
 * The android/ folder is generated in the run that signs the app: an edit
 * that no longer finds its line used to be skipped in silence, and the app
 * went to the store without its permission, its plugin or its minification.
 */

const root = join(__dirname, "../..");
const TEMPLATE = join(root, "node_modules/@capacitor/cli/assets/android-template.tar.gz");
const folders: string[] = [];

/** The android/ folder `npx cap add android` makes, short of the plugins. */
function scaffold(): string {
  const dir = mkdtempSync(join(tmpdir(), "pj-android-"));
  folders.push(dir);
  execFileSync("tar", ["-xzf", TEMPLATE, "-C", dir]);
  const java = join(dir, "app/src/main/java");
  mkdirSync(join(java, "fr/petitejerusalem/app"), { recursive: true });
  const activity = join(java, "fr/petitejerusalem/app/MainActivity.java");
  renameSync(join(java, "com/getcapacitor/myapp/MainActivity.java"), activity);
  // The icons have their own tool, and take half a minute: this file is what
  // says they are already there.
  const marker = join(dir, "app/src/main/res/drawable-port-night-xxxhdpi");
  mkdirSync(marker, { recursive: true });
  writeFileSync(join(marker, "splash.png"), "");
  return dir;
}

const setup = (dir: string) =>
  spawnSync("node", [join(root, "scripts/setup-android.mjs"), dir], { encoding: "utf8" });

afterAll(() => folders.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe("the android project", () => {
  let dir = "";
  let first: ReturnType<typeof setup>;
  const read = (path: string) => readFileSync(join(dir, path), "utf8");

  beforeAll(() => {
    dir = scaffold();
    first = setup(dir);
  }, 60_000);

  it("takes every edit on the current template", () => {
    expect(first.stderr).not.toMatch(/could not be applied/);
    expect(first.status).toBe(0);
    const manifest = read("app/src/main/AndroidManifest.xml");
    for (const expected of [
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      "default_notification_icon",
      "android:autoVerify",
      ".HorairesWidgetProvider",
    ]) {
      expect(manifest).toContain(expected);
    }
    const gradle = read("app/build.gradle");
    expect(gradle).toContain("minifyEnabled true");
    expect(gradle).toContain("proguard-android-optimize.txt");
    expect(gradle).toContain("signingConfig keystorePropertiesFile.exists()");
    const activity = read("app/src/main/java/fr/petitejerusalem/app/MainActivity.java");
    for (const plugin of ["PjWidgets", "PjWatch", "PjCompass", "PjQuiet"]) {
      expect(activity).toContain(`registerPlugin(${plugin}Plugin.class)`);
    }
  });

  it("changes nothing when run again", () => {
    const files = ["app/src/main/AndroidManifest.xml", "app/build.gradle", "variables.gradle"];
    const before = files.map(read);
    expect(setup(dir).status).toBe(0);
    expect(files.map(read)).toEqual(before);
  }, 60_000);

  it("keeps the texts, the session and the push token out of the backups", () => {
    const manifest = read("app/src/main/AndroidManifest.xml");
    expect(manifest).toContain('android:fullBackupContent="@xml/pj_backup_rules"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/pj_data_extraction_rules"');

    const excluded = (xml: string) => xml.match(/<exclude [^>]*>/g) ?? [];
    const upTo11 = excluded(read("app/src/main/res/xml/pj_backup_rules.xml"));
    const since12 = read("app/src/main/res/xml/pj_data_extraction_rules.xml");
    const [cloud, transfer] = since12.split("</cloud-backup>");
    expect(upTo11.join()).toMatch(/texts\/.*texts-incoming\/.*IndexedDB.*appid/);
    expect(excluded(cloud)).toEqual(upTo11);
    expect(excluded(transfer)).toEqual(upTo11);
  });

  it("does not back up the watch", () => {
    expect(read("wear/src/main/AndroidManifest.xml")).toContain('android:allowBackup="false"');
  });

  it("closes the playback service to the other apps, under its real name", () => {
    const service =
      /<service\s+android:name="([\w.]+MediaSessionService)"\s+android:exported="false"/;
    const name = service.exec(read("app/src/main/AndroidManifest.xml"))?.[1];
    expect(name).toBeDefined();
    const source = `node_modules/@capgo/capacitor-media-session/android/src/main/java/${name!.split(".").join("/")}.java`;
    expect(existsSync(join(root, source))).toBe(true);
  });
});

describe("a template that has changed", () => {
  it.each([
    ["app/build.gradle", "minifyEnabled false", "minifyEnabled = false"],
    [
      "app/src/main/AndroidManifest.xml",
      '<uses-permission android:name="android.permission.INTERNET" />',
      "",
    ],
    ["app/build.gradle", 'versionName "1.0"', 'versionName = "1.0"'],
  ])(
    "stops the build: %s without « %s »",
    (file, from, to) => {
      const dir = scaffold();
      const path = join(dir, file);
      const content = readFileSync(path, "utf8");
      expect(content).toContain(from);
      writeFileSync(path, content.replace(from, to));
      const run = setup(dir);
      expect(run.stderr).toMatch(/could not be applied/);
      expect(run.status).toBe(1);
    },
    60_000,
  );
});

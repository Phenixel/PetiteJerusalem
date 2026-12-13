import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  addInfoPlistLanguages,
  infoPlistStrings,
  IOS_LANGUAGES,
  PURPOSE_KEYS,
  PURPOSES,
} from "../../scripts/lib/ios-languages.mjs";
import { addWidgetExtension } from "../../scripts/lib/xcode-widgets.mjs";

/**
 * The iOS prompts speak the three languages: each one's InfoPlist.strings is
 * written into the project.pbxproj by scripts/lib/ios-languages.mjs, ios/
 * being regenerated on every CI run. As in xcodeWidgets.test.ts, the starting
 * point is Capacitor's real template: an update that moves an anchor fails
 * here rather than in the release build.
 */

const root = join(import.meta.dirname, "../..");

const template = execFileSync(
  "tar",
  [
    "-xzOf",
    join(root, "node_modules/@capacitor/cli/assets/ios-spm-template.tar.gz"),
    "App/App.xcodeproj/project.pbxproj",
  ],
  { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
);

describe("the languages of the iOS app", () => {
  const patched = addInfoPlistLanguages(template);

  it("has a reason for every permission, in every language", () => {
    for (const language of IOS_LANGUAGES) {
      const strings = infoPlistStrings(language);
      for (const key of Object.keys(PURPOSE_KEYS)) expect(strings).toContain(`"${key}" = "`);
      // One `"key" = "value";` per line, no stray quote.
      for (const line of strings.trim().split("\n")) {
        expect(line).toMatch(/^"[A-Za-z]+" = "(?:[^"\\]|\\")+";$/);
      }
    }
    expect(new Set(Object.values(PURPOSES).map(({ location }) => location)).size).toBe(3);
  });

  it("registers each language in the project", () => {
    for (const language of IOS_LANGUAGES) {
      expect(patched).toContain(`path = ${language}.lproj/InfoPlist.strings;`);
    }
    expect(patched).toMatch(/knownRegions = \(\s*fr,\s*en,\s*he,\s*Base,\s*\);/);
  });

  it("leaves no dangling reference", () => {
    const defined = new Set(
      [...patched.matchAll(/^\t\t([0-9A-F]{24})(?: \/\*[^*]*\*\/)? = \{/gm)].map((m) => m[1]),
    );
    const dangling = [...patched.matchAll(/[0-9A-F]{24}/g)].map(([id]) => id);
    expect(dangling.filter((id) => !defined.has(id))).toEqual([]);
  });

  it("puts them in the app, not in the widgets", () => {
    const withWidgets = addWidgetExtension(patched, {
      bundleId: "fr.petitejerusalem.app.PjWidgets",
    });
    const phases = [
      ...withWidgets.matchAll(/isa = PBXResourcesBuildPhase;[\s\S]*?files = \(\n([\s\S]*?)\);/g),
    ].map((m) => m[1]);
    expect(phases.filter((files) => files.includes("InfoPlist.strings"))).toHaveLength(1);
    expect(phases.find((files) => files.includes("InfoPlist.strings"))).toContain(
      "Assets.xcassets",
    );
  });

  it("changes nothing the second time", () => {
    expect(addInfoPlistLanguages(patched)).toBe(patched);
  });
});

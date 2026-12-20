import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  intentionAppIntro,
  intentionSteps,
  tehilimIntentionBySlug,
  tehilimIntentionPages,
  type IntentionStep,
} from "../content/seoPages";
import { entryByCorpusSlug } from "../content/etudeTexts";
import { parseContent, resolveFilePath } from "../services/textService";
import type { TextStudyJsonEntry } from "../models/models";

/**
 * The intention pages (/tehilim/:slug) are readings: each step names a text
 * of the library (TehilimIntentionReading reads it from there). A step that
 * names a text, a block or a mishna that does not exist would show an empty
 * step, or an error, where someone came to pray.
 */
const intentions = [...tehilimIntentionBySlug.values()];

function entryOf(step: Exclude<IntentionStep, { kind: "psalms" }>): TextStudyJsonEntry | null {
  if (step.kind === "psalm119") return entryByCorpusSlug("tehilim", "119");
  const [corpus, slug] = step.text.split("/");
  return entryByCorpusSlug(corpus, slug);
}

function contentOf(entry: TextStudyJsonEntry) {
  const file = resolve(__dirname, "../../public", `.${resolveFilePath(entry)}`);
  return parseContent(entry, JSON.parse(readFileSync(file, "utf8")));
}

/** The first Hebrew letter of a text, vowels left out. */
const firstLetter = (text: string) => text.replace(/[^א-ת]/g, "")[0];

describe("the steps of the intention pages", () => {
  it("has one page per intention, each with at least one step", () => {
    expect(intentions.length).toBe(tehilimIntentionPages.length);
    for (const it of intentions) expect(intentionSteps(it).length).toBeGreaterThan(0);
  });

  it("names psalms that exist", () => {
    for (const it of intentions) {
      for (const step of intentionSteps(it)) {
        if (step.kind !== "psalms") continue;
        for (const n of step.psalms) expect(n >= 1 && n <= 150, `${it.slug}: ${n}`).toBe(true);
      }
    }
  });

  it("names texts of the library, and blocks and mishnayot they hold", () => {
    for (const it of intentions) {
      for (const step of intentionSteps(it)) {
        if (step.kind === "psalms") continue;
        const entry = entryOf(step);
        expect(entry, `${it.slug}: ${step.title}`).not.toBeNull();
        const content = contentOf(entry!);
        if (step.kind === "mishna") {
          const section = content.sections.find((s) => s.index === step.chapter);
          expect(section?.he.length ?? 0, `${it.slug}: ${step.title}`).toBeGreaterThanOrEqual(
            step.to,
          );
        }
        if (step.kind === "tefila") {
          const labels = content.sections.flatMap((s) => s.blocks ?? []).map((b) => b.label);
          const wanted = [...(step.blocks ?? []), ...(step.choices ?? []).flatMap((c) => c.blocks)];
          expect(wanted.length).toBeGreaterThan(0);
          for (const label of wanted) expect(labels, `${it.slug}: ${label}`).toContain(label);
        }
        if (step.kind === "psalm119") {
          expect(content.sections[0].blocks).toHaveLength(22);
        }
      }
    }
  });

  it("gives every page a sentence for the app, without the lead", () => {
    for (const it of intentions) expect(intentionAppIntro(it)).not.toBe("");
    expect(intentionAppIntro(tehilimIntentionBySlug.get("parnassa")!)).toBe(
      "Les Tehilim 23, 24 et 32, à lire les uns après les autres.",
    );
  });
});

describe("what is read for a deceased person (/tehilim/iloui-nechama)", () => {
  const steps = intentionSteps(tehilimIntentionBySlug.get("iloui-nechama")!);

  it("goes from the Tehilim to the hachkava, psalm 119 with the letters of נשמה", () => {
    expect(steps.map((s) => s.kind)).toEqual([
      "tefila", // the blessing of the cemetery
      "psalms",
      "psalm119",
      "tefila", // Kaddish
      "mishna", // Mikvaot 7
      "mishna", // Rabbi Hanania ben Akashia
      "tefila", // Kaddish al Israel
      "tefila", // hachkava
      "psalms", // the shiva, apart
    ]);
    expect(steps[1]).toMatchObject({ psalms: [33, 16, 17, 72, 91, 104, 130] });
    expect(steps[2]).toMatchObject({ suffix: "נשמה" });
  });

  it("studies the mishnayot of Mikvaot that spell נשמה (7:4 to 7:7)", () => {
    // The custom rests on their first letters: checked on the text served.
    const step = steps[4] as Extract<IntentionStep, { kind: "mishna" }>;
    const content = contentOf(entryByCorpusSlug("michna", "mikvaot")!);
    const chapter = content.sections.find((s) => s.index === step.chapter)!;
    const letters = chapter.he.slice(step.from - 1, step.to).map(firstLetter);
    expect(letters.join("")).toBe("נשמה");
  });

  it("closes the study with Rabbi Hanania ben Akashia (Makkot 3:16)", () => {
    const step = steps[5] as Extract<IntentionStep, { kind: "mishna" }>;
    const content = contentOf(entryByCorpusSlug("michna", "makkot")!);
    const text = content.sections.find((s) => s.index === step.chapter)!.he[step.from - 1];
    // Letters only: the order of the vowel marks varies between sources.
    expect(text.replace(/[^א-ת ]/g, "")).toContain("רבי חנניא בן עקשיא");
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The opening of the ark on Hanukkah, in Chaharit
 * (public/texts/tefila/chaharit.json): the congregation repeats "Ner
 * leragli" and the verses after it, as the siddour Patah Eliyahou prints
 * them (the owner's request, December 10, 2026).
 */
type Line = { he: string | (string | { b?: string })[]; when?: string; rubric?: { fr: string } };
type Block = { label?: string; when?: string; unless?: string; lines?: Line[] };

const file = JSON.parse(
  readFileSync(resolve(__dirname, "../../public/texts/tefila/chaharit.json"), "utf8"),
) as { blocks: Block[] };

const strip = (he: Line["he"]) =>
  (Array.isArray(he)
    ? he.map((part) => (typeof part === "string" ? part : "")).join(" ")
    : he
  ).replace(/[\u0591-\u05c7]/g, "");
const isNerLeragli = (line: Line) => strip(line.he).startsWith("נר לרגלי דברך");

describe("the opening of the ark on Hanukkah", () => {
  it("has the verses on the other days of Hanukkah, before the reading", () => {
    const block = file.blocks.find(
      (b) => b.label === "Lecture de la Torah" && b.when === "hanouka" && !!b.lines,
    )!;
    const verses = block.lines!.find(isNerLeragli);
    expect(verses?.rubric?.fr).toContain("En ouvrant le hékhal");
    const text = strip(verses!.he);
    expect(text).toContain("כי בא אורך וכבוד יהוה עליך זרח");
    expect(text).toMatch(/אור זרוע לצדיק ולישרי לב שמחה:$/);
  });

  it("has them on Rosh Hodesh Tevet, before Brikh shmeh", () => {
    const block = file.blocks.find(
      (b) => b.when === "rosh-chodesh" && b.lines?.some(isNerLeragli),
    )!;
    const lines = block.lines!;
    const verses = lines.findIndex(isNerLeragli);
    const brikh = lines.findIndex((line) => strip(line.he).startsWith("בריך שמה"));
    expect(lines[verses]?.when).toBe("hanouka");
    expect(verses).toBeGreaterThanOrEqual(0);
    expect(verses).toBeLessThan(brikh);
  });
});

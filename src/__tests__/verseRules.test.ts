/**
 * Two rules the reader (TextReadingPage) and the book read next to it on the
 * study desk (StudyBeside) share: which verses carry a number, and how the
 * lines of a translation are handed out to the dafim.
 */
import { describe, expect, it } from "vitest";
import type { TextStudyJsonEntry } from "../models/models";
import { linesByDaf, numbersVerses, type TextSection } from "../services/textService";

const entry = (type: string, totalSections = 1) =>
  ({ type, totalSections }) as unknown as TextStudyJsonEntry;
const section = (over: Partial<TextSection> = {}): TextSection => ({
  index: 1,
  label: "1",
  he: [],
  ...over,
});

describe("the number of a verse", () => {
  it("is shown in a book of chapters, in halakha and in a text with divisions", () => {
    expect(numbersVerses(entry("Mishna", 9), section())).toBe(true);
    expect(numbersVerses(entry("Halakha"), section())).toBe(true);
    const aliyot = section({ blocks: [{ label: "1", lines: ["a"], offset: 0 }] });
    expect(numbersVerses(entry("Tanakh"), aliyot)).toBe(true);
  });

  it("is not shown in a psalm, nor in a text of a single piece", () => {
    expect(numbersVerses(entry("Tehilim", 150), section())).toBe(false);
    expect(numbersVerses(entry("Tanakh"), section())).toBe(false);
    expect(numbersVerses(entry("Tanakh"), null)).toBe(false);
  });
});

describe("the translation of a Gemara", () => {
  it("is cut where its dafim are", () => {
    const dafim = section({
      dafBlocks: [
        { daf: "2a", lines: ["א", "ב"] },
        { daf: "2b", lines: ["ג"] },
      ],
    });
    expect([...(linesByDaf(dafim, ["a", "b", "c"]) ?? [])]).toEqual([
      ["2a", ["a", "b"]],
      ["2b", ["c"]],
    ]);
    expect(linesByDaf(dafim, [])).toBeNull();
  });
});

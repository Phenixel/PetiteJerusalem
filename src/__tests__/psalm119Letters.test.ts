import { describe, expect, it } from "vitest";
import { ALEPH_BET, hebrewLetters, stanzasFor } from "../services/psalm119Letters";

/**
 * Psalm 119 read by the letters of a name (intention pages, psalm 119 step):
 * each letter of the name opens its stanza, then each letter of נשמה (or of
 * קרע שטן for a sick person).
 */
describe("psalm 119 by the letters of a name", () => {
  it("has the twenty-two letters, in the order of the stanzas", () => {
    expect(ALEPH_BET).toHaveLength(22);
    expect(ALEPH_BET[0]).toBe("א");
    expect(ALEPH_BET[21]).toBe("ת");
  });

  it("reads a final letter as its ordinary form, and leaves vowels and spaces out", () => {
    expect(hebrewLetters("אַבְרָהָם")).toEqual(["א", "ב", "ר", "ה", "מ"]);
    expect(hebrewLetters("שׁמעון בן שרה")).toEqual([..."שמעונבנשרה"]);
    expect(hebrewLetters("David")).toEqual([]);
  });

  it("gives the stanzas of the name, then of נשמה, a letter that comes back read again", () => {
    const stanzas = stanzasFor("חנה", "נשמה");
    expect(stanzas.map((s) => s.letter)).toEqual(["ח", "נ", "ה", "נ", "ש", "מ", "ה"]);
    expect(stanzas.map((s) => s.part)).toEqual([
      "name",
      "name",
      "name",
      "suffix",
      "suffix",
      "suffix",
      "suffix",
    ]);
    // Noun is the fourteenth stanza (verses 105 to 112).
    expect(stanzas[1].index).toBe(13);
  });

  it("gives only the suffix while no name is typed", () => {
    expect(stanzasFor("", "קרע שטן").map((s) => s.letter)).toEqual(["ק", "ר", "ע", "ש", "ט", "נ"]);
  });
});

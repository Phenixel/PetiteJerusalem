/**
 * The intro over a text is in the language of the interface: it stood in
 * French over the text in the Hebrew and the English ones.
 */
import { describe, expect, it } from "vitest";
import { readingLead } from "../content/etudeTexts";
import { catalogTexts } from "../services/catalog";

const ofType = (type: string) => catalogTexts.find((text) => String(text.type) === type)!;

describe("readingLead", () => {
  it("is in the language of the interface", () => {
    const mishna = ofType("Mishna");
    expect(readingLead(mishna)).toMatch(/^Texte intégral/);
    expect(readingLead(mishna, "en")).toMatch(/^The full Hebrew text/);
    expect(readingLead(mishna, "he")).toMatch(/^הטקסט המלא/);
  });

  it("offers to share only what can be shared, in each language", () => {
    const words = { fr: "partagez", en: "share", he: "לחלק" } as const;
    for (const locale of ["fr", "en", "he"] as const) {
      expect(readingLead(ofType("Mishna"), locale)).toContain(words[locale]);
      expect(readingLead(ofType("Sidour"), locale)).not.toContain(words[locale]);
    }
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { transliterate } from "../services/hebrewTransliteration";
import { markQamatsQatan, unmarkQatanBeforeHatafQamats } from "../services/qamatsQatan";
import { parseContent } from "../services/textService";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../models/models";

const QATAN = "ׇ";

describe("the qamats of כָּל is written as a qamats qatan", () => {
  it("marks כל with its prefixes, with or without maqaf, dagesh or teamim", () => {
    expect(markQamatsQatan("כָּל יִשְׂרָאֵל")).toBe("כׇּל יִשְׂרָאֵל");
    expect(markQamatsQatan("וְכָל הַנְּשָׁמָה")).toBe("וְכׇל הַנְּשָׁמָה");
    expect(markQamatsQatan("בְּכָל לְבָבְךָ")).toBe("בְּכׇל לְבָבְךָ");
    expect(markQamatsQatan("מִכָּל, שֶׁכָּל. וּבְכָל:")).toBe("מִכׇּל, שֶׁכׇּל. וּבְכׇל:");
    expect(markQamatsQatan("אֶת־כָּל־הָאָרֶץ")).toBe("אֶת־כׇּל־הָאָרֶץ");
    expect(markQamatsQatan("דְּכָל עָלְמָא")).toBe("דְּכׇל עָלְמָא");
    // A te'am or a meteg on the kaf or the lamed does not change the word.
    expect(markQamatsQatan("כָּ֥ל עַצְמוֹתַ֨י")).toBe("כׇּ֥ל עַצְמוֹתַ֨י");
    expect(markQamatsQatan("כָּל֙")).toBe("כׇּל֙");
  });

  it("leaves the other words alone", () => {
    for (const word of [
      "כָּלָה", // the lamed has a vowel: another word
      "כָּלוּ",
      "נֶאֱכָל", // נ and א are no prefixes
      "מַאֲכָל",
      "הֵיכָל",
      "כֹּל", // holam, already "kol"
      "כְּלָל",
      "שָׂכַל", // patah under the kaf
      "כׇּל", // already marked
      "הָאֳכָלִין", // a qamats read "a" before a hataf qamats
      "חָכְמָה", // read "o", but not a case this rule knows
    ]) {
      expect(markQamatsQatan(word)).toBe(word);
    }
  });

  it("keeps the length of the line, so offsets into it still hold", () => {
    const line = "וְכָל הַחַיִּים יוֹדוּךָ סֶּלָה, בְּכָל עֵת וּבְכָל שָׁעָה";
    expect(markQamatsQatan(line)).toHaveLength(line.length);
    expect(markQamatsQatan(markQamatsQatan(line))).toBe(markQamatsQatan(line));
  });

  it("gives « kol » to the phonetics", () => {
    expect(transliterate(markQamatsQatan("בְּכָל"))).toBe("bekhol");
    expect(transliterate(markQamatsQatan("כָּל"))).toBe("kol");
  });

  it("reaches the text of a Mishna as the reader loads it", () => {
    const dir = join(import.meta.dirname, "../../public/texts/mishna");
    const file = readdirSync(dir).find((name) =>
      /כ[\u05B8\u05BC]{2}ל /.test(readFileSync(join(dir, name), "utf8")),
    );
    expect(file).toBeDefined();
    const data = JSON.parse(readFileSync(join(dir, file!), "utf8"));
    const content = parseContent(
      { type: "Mishna", name: "Mishna", link: "Mishnah_Test" } as unknown as TextStudyJsonEntry,
      data,
    );
    const lines = content.sections.flatMap((section) => section.he);
    expect(lines.some((line) => new RegExp(`כ[\u05BC${QATAN}]{1,2}ל`).test(line))).toBe(true);
    expect(lines.some((line) => /(^|[\s־])כ[\u05B8\u05BC]{2}ל[\s־,.:]/.test(line))).toBe(false);
  });
});

describe("the qamats before a hataf qamats is read « a », not « o »", () => {
  const QAMATS = "\u05B8";
  const HATAF_QAMATS = "\u05B3";

  it("writes the qatan the source puts there back as a plain qamats", () => {
    // The words users reported (Tehilim 90:16, 91:6, 91:10, 92:5, 95:9 and
    // Vayishlach), as the source writes them, teamim included.
    expect(markQamatsQatan("בְּאׇהֳלֶֽךָ׃")).toBe("בְּאָהֳלֶֽךָ׃");
    expect(markQamatsQatan("צׇהֳרָֽיִם׃")).toBe("צָהֳרָֽיִם׃");
    expect(markQamatsQatan("פׇעֳלֶ֑ךָ")).toBe("פָעֳלֶ֑ךָ");
    expect(markQamatsQatan("בְּפׇעֳלֶ֑ךָ")).toBe("בְּפָעֳלֶ֑ךָ");
    expect(markQamatsQatan("פׇעֳלִֽי׃")).toBe("פָעֳלִֽי׃");
    expect(markQamatsQatan("אׇהֳלִֽיבָמָה֙")).toBe("אָהֳלִֽיבָמָה֙");
    // A dagesh on the letter of the qatan, or a te'am between them.
    expect(markQamatsQatan("מִמׇּחֳרָת")).toBe("מִמָּחֳרָת");
    expect(markQamatsQatan("פׇּ֣עֳלוֹ")).toBe("פָּ֣עֳלוֹ");
    expect(markQamatsQatan("נׇעֳמִי")).toBe("נָעֳמִי");
  });

  it("leaves the other qatanim alone", () => {
    for (const word of [
      "כׇּל", // kol
      "חׇכְמָה", // a closed syllable, no hataf qamats after it
      "קׇדְקֳדוֹ", // the hataf qamats is two letters further
      "אׇזְנְךָ",
      "הָאֳכָלִין", // already a plain qamats
    ]) {
      expect(markQamatsQatan(word)).toBe(word);
    }
    // כָּל still becomes כׇּל in the same line.
    expect(markQamatsQatan("בְּכָל־פׇּעֳלֶךָ")).toBe("בְּכׇל־פָּעֳלֶךָ");
  });

  it("keeps the length of the line and gives « a » then « o » to the phonetics", () => {
    const line = "לֹא־יִקְרַ֥ב בְּאׇהֳלֶֽךָ׃ יָשׁ֥וּד צׇהֳרָֽיִם׃";
    expect(markQamatsQatan(line)).toHaveLength(line.length);
    expect(markQamatsQatan(markQamatsQatan(line))).toBe(markQamatsQatan(line));
    expect(transliterate(markQamatsQatan("נׇעֳמִי"))).toBe("naomi");
    expect(transliterate(markQamatsQatan("צׇהֳרַיִם"))).toBe("tsahorayim");
  });

  it("leaves no qatan before a hataf qamats in the Tehilim as the reader loads them", () => {
    const raw = readFileSync(join(import.meta.dirname, "../../public/texts/tehilim.json"), "utf8");
    const before = new RegExp(
      `${QATAN}[\\u0591-\\u05AF\\u05BC\\u05BD\\u05BF\\u05C1\\u05C2]*[\\u05D0-\\u05EA][\\u0591-\\u05AF\\u05BC\\u05BD\\u05BF\\u05C1\\u05C2]*${HATAF_QAMATS}`,
    );
    // The source does have them (Tehilim 91:10, 91:6...): the test means something.
    expect(before.test(raw)).toBe(true);
    const data = JSON.parse(raw);
    const psalms = (textStudiesJson as TextStudiesJson).textStudies.filter(
      (study) => study.type === "Tehilim",
    );
    expect(psalms).toHaveLength(150);
    const lines = psalms.flatMap((study) => parseContent(study, data).sections[0].he);
    expect(lines.length).toBeGreaterThan(2000);
    expect(lines.some((line) => before.test(line))).toBe(false);
    // Tehilim 91:10, בְּאָהֳלֶךָ: the qamats is back on the alef.
    expect(lines.some((line) => line.includes(`א${QAMATS}ה${HATAF_QAMATS}ל`))).toBe(true);
    expect(unmarkQatanBeforeHatafQamats("")).toBe("");
  });
});

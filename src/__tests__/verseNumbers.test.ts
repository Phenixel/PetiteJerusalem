import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../models/models";

/**
 * A verse keeps its own number wherever blocks cut through a chapter: in the
 * chnei mikra and in the library reader, the verses of an aliyah are
 * numbered by chapter and verse of their book (Exodus 10:12, 13...), not
 * counted again from 1 in each aliyah; the stanzas of psalm 119 run from 1
 * to 176. A parasha's numbers come from the range of its file and the length
 * of the book's chapters (src/content/torahChapters.ts).
 */

const PUBLIC = resolve(__dirname, "../../public");

const { fetchTextResponse } = vi.hoisted(() => ({ fetchTextResponse: vi.fn() }));
vi.mock("../services/offlineTextStore", () => ({ fetchTextResponse }));

async function serve(path: string): Promise<Response> {
  const file = resolve(PUBLIC, `.${path}`);
  if (!existsSync(file)) return new Response("", { status: 404 });
  return new Response(readFileSync(file, "utf8"));
}

const entries = (textStudiesJson as TextStudiesJson).textStudies;
const bo = entries.find((e) => e.id === 278)!;

/** Every entry whose file is a parasha grouped by aliyot. */
const parashot: { entry: TextStudyJsonEntry; range: string }[] = entries.flatMap((entry) => {
  if (String(entry.type) !== "Tanakh") return [];
  const file = resolve(PUBLIC, `texts/tanakh/${entry.id}.json`);
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, "utf8")) as { grouping?: string; range?: string };
  return data.grouping === "aliyot" && data.range ? [{ entry, range: data.range }] : [];
});

describe("parasha verse numbers", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchTextResponse.mockReset();
    fetchTextResponse.mockImplementation(serve);
  });

  it("finds the 54 parashot", () => {
    expect(parashot).toHaveLength(54);
  });

  it("gives every verse of every parasha its chapter and verse, from its range", async () => {
    const { loadText } = await import("../services/textService");
    const found: string[] = [];
    for (const { entry } of parashot) {
      const section = (await loadText(entry)).sections[0]!;
      const verses = section.verses ?? [];
      const first = verses[0];
      const last = verses[verses.length - 1];
      found.push(
        verses.length === section.he.length && first && last
          ? `${entry.name} ${first.chapter}:${first.verse}-${last.chapter}:${last.verse}`
          : `${entry.name} without numbers`,
      );
    }
    expect(found).toEqual(parashot.map(({ entry, range }) => `${entry.name} ${range}`));
  });

  it("numbers Bo's aliyot from their verse in Exodus, with the chapter where it changes", async () => {
    const { loadText, verseNumber } = await import("../services/textService");
    const section = (await loadText(bo)).sections[0]!;
    const numbers = (index: number) => {
      const block = section.blocks![index]!;
      return block.lines.map((_, k) => verseNumber(section, block.offset + k, block.offset));
    };
    // The second aliyah opens on 10:12, not on 1.
    expect(numbers(1).slice(0, 3)).toEqual(["10:12", "13", "14"]);
    // Exodus 10 has 29 verses: the third aliyah runs from 10:24 into 11.
    expect(numbers(2)).toEqual(["10:24", "25", "26", "27", "28", "29", "11:1", "2", "3"]);
  });

  it("names a picked verse by its chapter and verse", async () => {
    const { loadText, placeLabel } = await import("../services/textService");
    const content = await loadText(bo);
    const second = content.sections[0]!.blocks![1]!;
    expect(placeLabel(content.sections, 1, second.offset + 2, (n) => `verset ${n}`)).toBe(
      "2e montée · Chapitre 10 (י) · verset 14",
    );
  });

  it("numbers psalm 119 through its stanzas, from 1 to 176", async () => {
    const { loadText, verseNumber, placeLabel } = await import("../services/textService");
    const psalm = entries.find((e) => e.id === 221)!;
    const content = await loadText(psalm);
    const section = content.sections[0]!;
    const beth = section.blocks![1]!;
    const tav = section.blocks![21]!;
    expect(verseNumber(section, beth.offset, beth.offset)).toBe("9");
    expect(verseNumber(section, tav.offset + 7, tav.offset)).toBe("176");
    expect(placeLabel(content.sections, 1, beth.offset, (n) => `verset ${n}`)).toBe(
      "ב · Beth · verset 9",
    );
  });

  it("keeps counting the lines of a block for other texts", async () => {
    const { verseNumber } = await import("../services/textService");
    const section = { index: 1, label: "", he: ["a", "b", "c", "d"] };
    expect(verseNumber(section, 3, 2)).toBe("2");
  });

  it("finds no numbers for a range the book does not have", async () => {
    const { torahVerseRefs } = await import("../services/textService");
    expect(torahVerseRefs("Exodus", "10:1-10:30")).toBeNull();
    expect(torahVerseRefs("Joshua", "1:1-1:3")).toBeNull();
    expect(torahVerseRefs("Exodus", "10:28-11:2")).toEqual([
      { chapter: 10, verse: 28 },
      { chapter: 10, verse: 29 },
      { chapter: 11, verse: 1 },
      { chapter: 11, verse: 2 },
    ]);
  });
});

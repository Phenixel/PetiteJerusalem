import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogTexts } from "../services/catalog";
import { countedIn, unitLabel } from "../services/parcours/texts";
import { dafIndex, dafLabel, pagesWithoutGemara } from "../services/text/dafNumbering";
import { parseTalmud } from "../services/text/talmud";

const TEXTS = resolve(__dirname, "../../public/texts");
const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(TEXTS, path), "utf8")) as T;
const entryOf = (slug: string) =>
  catalogTexts.find(
    (e) => String(e.type) === "Talmud Bavli" && e.link.toLowerCase().endsWith(`/${slug}`),
  )!;
const tractate = (slug: string) =>
  parseTalmud(
    entryOf(slug),
    read<{ he: unknown[] }>(`talmud/${slug}.json`),
    read("talmud-chapters.json"),
  );

describe("the numbers of the pages", () => {
  it("count from 2a, but in Tamid and at the end of Nazir", () => {
    expect([0, 1, 2].map((i) => dafLabel("berakhot", i))).toEqual(["2a", "2b", "3a"]);
    expect([0, 1, 16].map((i) => dafLabel("tamid", i))).toEqual(["25b", "26a", "33b"]);
    expect([62, 63, 128].map((i) => dafLabel("nazir", i))).toEqual(["33a", "34a", "66b"]);
  });

  it("lead back to the index", () => {
    for (const slug of ["berakhot", "nazir", "tamid"])
      for (let i = 0; i < 129; i++) expect(dafIndex(slug, dafLabel(slug, i))).toBe(i);
    expect(dafIndex("nazir", "33b")).toBeNull();
    expect(dafIndex("tamid", "2a")).toBeNull();
    expect(dafIndex("nazir", "")).toBeNull();
  });

  it("are those of the book in the reader", () => {
    const dafim = (slug: string) =>
      tractate(slug).sections.map((s) => [s.dafBlocks![0].daf, s.dafBlocks!.at(-1)!.daf]);
    expect(dafim("tamid")).toEqual([
      ["25b", "28a"],
      ["28b", "29b"],
      ["30a", "30a"],
      ["30b", "32a"],
      ["32b", "32b"],
      ["33a", "33a"],
      ["33b", "33b"],
    ]);
    expect(dafim("nazir").slice(4)).toEqual([
      ["30b", "33b"],
      ["34a", "46b"],
      ["47a", "56b"],
      ["57a", "60b"],
      ["61a", "66b"],
    ]);
  });

  it("are those of the book in Mon parcours", () => {
    const place = (slug: string, chapter: number, offset: number) =>
      unitLabel({ textId: Number(entryOf(slug).id), chapter, offset }, "fr", false);
    expect(place("tamid", 1, 0)).toBe("25b");
    expect(place("nazir", 5, 5)).toBe("33a");
    expect(place("nazir", 6, 0)).toBe("34a");
  });

  // Their files are cut by chapter: counted as amudim, Middot had a page 2a.
  it("are chapters in Mon parcours for the tractates held by chapter", () => {
    const place = (slug: string, chapter: number, locale = "fr", withText = false) =>
      unitLabel({ textId: Number(entryOf(slug).id), chapter, offset: 0 }, locale, withText);
    const byChapter = Object.entries(
      read<Record<string, { startDaf?: string }[]>>("talmud-chapters.json"),
    )
      .filter(([, chapters]) => !chapters[0].startDaf)
      .map(([slug]) => slug);
    expect(byChapter.sort()).toEqual(["kinnim", "middot", "shekalim"]);
    for (const slug of byChapter) {
      const id = Number(entryOf(slug).id);
      expect(place(slug, 1)).toBe("chap. 1");
      expect(countedIn("talmud", [id])).toBe("chapter");
      expect(countedIn("talmud", [id, Number(entryOf("tamid").id)])).toBe("amud");
    }
    expect(place("middot", 3, "en")).toBe("ch. 3");
    expect(place("middot", 3, "he")).toBe("פרק 3");
    expect(place("kinnim", 2, "fr", true)).toMatch(/^\S+ chap\. 2$/);
  });

  // A chapters file kept from an older version still counts Tamid from 2a.
  it("title the chapters from the index, not from the file", () => {
    type Chapters = Record<string, { startDaf?: string; endDaf?: string }[]>;
    const chapters = read<Chapters>("talmud-chapters.json");
    const headings = (file: unknown, slug: string) =>
      parseTalmud(entryOf(slug), read(`talmud/${slug}.json`), file as never).sections.map(
        (s) => s.heading,
      );
    for (const [slug, ranges] of Object.entries(chapters)) {
      if (!ranges[0].startDaf || !["tamid", "nazir", "berakhot"].includes(slug)) continue;
      const old = { [slug]: ranges.map((r) => ({ ...r, startDaf: "2a", endDaf: "2b" })) };
      expect(headings(old, slug)).toEqual(headings(chapters, slug));
      expect(headings(chapters, slug)).toMatchObject(
        ranges.map((r) => ({ from: r.startDaf, to: r.endDaf })),
      );
    }
  });
});

describe("the page without gemara", () => {
  const chapter = tractate("nazir").sections[4];

  it("ends the fifth chapter of Nazir without moving a line", () => {
    const page = chapter.dafBlocks!.at(-1)!;
    expect(page).toEqual({
      daf: "33b",
      lines: [],
      follows: 62,
      comments: { from: "31b", to: "32b" },
    });
    expect(chapter.he).toHaveLength(chapter.dafBlocks!.reduce((n, b) => n + b.lines.length, 0));
    expect(pagesWithoutGemara("nazir", 61)).toEqual([]);
  });
});

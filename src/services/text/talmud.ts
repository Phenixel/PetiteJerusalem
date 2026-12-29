/**
 * The Talmud: the chapters of a tractate, each cut into its dafim.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { fetchTextResponse } from "../offlineTextStore";
import { dafLabel, pagesWithoutGemara } from "./dafNumbering";
import { alignTranslation, normalizeLines } from "./lines";
import type { DafBlock, SectionHeading, TextContent, TextSection } from "./model";
import { tractateFromLink, tractateSlug } from "./paths";
import { buildSection, chapterLabel } from "./study";

/**
 * Les lignes d'un amoud (passages de Sefaria), avec l'index de chacune parmi
 * les passages de l'amoud : un passage vide n'est pas une ligne, mais il garde
 * sa place dans la numérotation des commentaires.
 */
function amudLines(amud: unknown): { lines: string[]; passages: number[] } {
  if (!Array.isArray(amud)) {
    const lines = normalizeLines(amud);
    return { lines, passages: lines.map(() => 0) };
  }
  const lines: string[] = [];
  const passages: number[] = [];
  amud.forEach((passage, p) => {
    const line = normalizeLines(passage).join(" ");
    if (!line) return;
    lines.push(line);
    passages.push(p);
  });
  return { lines, passages };
}

export interface TalmudChapter {
  chapter: number;
  /** Absents d'un traité rangé par chapitre (voir DafBlock.daf). */
  startDaf?: string;
  endDaf?: string;
  startIdx: number;
  endIdx: number;
}

let talmudChapters: Promise<Record<string, TalmudChapter[]> | null> | null = null;

async function fetchTalmudChapters(): Promise<Record<string, TalmudChapter[]> | null> {
  const res = await fetchTextResponse("/texts/talmud-chapters.json");
  return res.ok ? res.json() : null;
}

/** Chapter → daf-range map, fetched once for all who ask, even at the same time. */
export async function getTalmudChapters(): Promise<Record<string, TalmudChapter[]>> {
  const asked = (talmudChapters ??= fetchTalmudChapters());
  // A failure (network) is not kept: the Talmud would fall back to one daf at a
  // time for the whole session, instead of finding its chapters at the next try.
  const forget = () => {
    if (talmudChapters === asked) talmudChapters = null;
  };
  try {
    const chapters = await asked;
    if (!chapters) forget();
    return chapters ?? {};
  } catch (error) {
    forget();
    throw error;
  }
}

export function parseTalmud(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; he?: unknown[] },
  talmudChapters: Record<string, TalmudChapter[]>,
  tr?: unknown[],
): TextContent {
  const heDaf = data.he ?? [];
  const slug = tractateSlug(tractateFromLink(textStudy.link));
  const chapterRanges = talmudChapters[slug] ?? [];
  const title = data.title ?? textStudy.name;

  if (chapterRanges.length > 0) {
    const sections = chapterRanges.map((range) => {
      // Un traité rangé par chapitre : un seul bloc, sans daf.
      if (!range.startDaf || !range.endDaf) {
        const he = heDaf.slice(range.startIdx, range.endIdx + 1);
        const lines = normalizeLines(he);
        const heading: SectionHeading = { kind: "chapter", n: range.chapter };
        return {
          index: range.chapter,
          label: chapterLabel(range.chapter),
          heading,
          he: lines,
          dafBlocks: lines.length > 0 ? [{ daf: "", lines }] : [],
          ...(tr ? { tr: alignTranslation(he, tr.slice(range.startIdx, range.endIdx + 1)) } : {}),
        };
      }
      const lines: string[] = [];
      const trLines: string[] = [];
      const dafBlocks: DafBlock[] = [];
      // Each index in `he` is one daf side (its number: dafNumbering.ts).
      for (let i = range.startIdx; i <= range.endIdx && i < heDaf.length; i++) {
        const { lines: dafLines, passages } = amudLines(heDaf[i]);
        if (dafLines.length === 0) continue;
        lines.push(...dafLines);
        if (tr) trLines.push(...alignTranslation(heDaf[i], tr[i]));
        dafBlocks.push({
          daf: dafLabel(slug, i),
          lines: dafLines,
          amud: i,
          passages,
        });
        // A page of the book that has only commentaries: no line, so that the
        // lines after it keep their index.
        for (const page of pagesWithoutGemara(slug, i)) {
          const [from, to] = page.comments;
          dafBlocks.push({
            daf: page.daf,
            lines: [],
            follows: i,
            comments: { from: dafLabel(slug, from), to: dafLabel(slug, to) },
          });
        }
      }
      // From the index, not from the file: a copy downloaded with an older
      // version still names the pages of Tamid from 2a.
      const from = dafLabel(slug, range.startIdx);
      const to = pagesWithoutGemara(slug, range.endIdx).at(-1)?.daf ?? dafLabel(slug, range.endIdx);
      const dafRange = from === to ? `Daf ${from}` : `Daf ${from} à ${to}`;
      const label = `${chapterLabel(range.chapter)} · ${dafRange}`;
      const heading: SectionHeading = {
        kind: "chapterDaf",
        n: range.chapter,
        from,
        to,
      };
      return {
        index: range.chapter,
        label,
        heading,
        he: lines,
        dafBlocks,
        ...(tr ? { tr: trLines } : {}),
      };
    });
    return { title, type: "Talmud Bavli", sections };
  }

  // Fallback: daf by daf when no chapter mapping is available.
  const sections: TextSection[] = [];
  for (let i = 0; i < heDaf.length; i++) {
    const he = normalizeLines(heDaf[i]);
    if (he.length === 0) continue;
    const daf = dafLabel(slug, i);
    sections.push({
      ...buildSection(sections.length + 1, `Daf ${daf}`, he),
      heading: { kind: "daf", daf },
      ...(tr ? { tr: alignTranslation(heDaf[i], tr[i]) } : {}),
    });
  }
  return { title, type: "Talmud Bavli", sections };
}

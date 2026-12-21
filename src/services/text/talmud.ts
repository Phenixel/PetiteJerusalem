/**
 * The Talmud: the chapters of a tractate, each cut into its dafim.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { fetchTextResponse } from "../offlineTextStore";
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

let talmudChaptersCache: Record<string, TalmudChapter[]> | null = null;

/** Chapter → daf-range map, fetched once and memoized. */
export async function getTalmudChapters(): Promise<Record<string, TalmudChapter[]>> {
  if (talmudChaptersCache) return talmudChaptersCache;
  const res = await fetchTextResponse("/texts/talmud-chapters.json");
  // Un échec (réseau) ne se mémorise pas : le Talmud retomberait daf par daf
  // pour toute la session au lieu de retrouver ses chapitres à l'essai suivant.
  if (!res.ok) return {};
  talmudChaptersCache = await res.json();
  return talmudChaptersCache!;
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
      // Each index in `he` is one daf side: index 0 = 2a, 1 = 2b, 2 = 3a…
      for (let i = range.startIdx; i <= range.endIdx && i < heDaf.length; i++) {
        const { lines: dafLines, passages } = amudLines(heDaf[i]);
        if (dafLines.length === 0) continue;
        lines.push(...dafLines);
        if (tr) trLines.push(...alignTranslation(heDaf[i], tr[i]));
        dafBlocks.push({
          daf: `${Math.floor(i / 2) + 2}${i % 2 === 0 ? "a" : "b"}`,
          lines: dafLines,
          amud: i,
          passages,
        });
      }
      const dafRange =
        range.startDaf === range.endDaf
          ? `Daf ${range.startDaf}`
          : `Daf ${range.startDaf} à ${range.endDaf}`;
      const label = `${chapterLabel(range.chapter)} · ${dafRange}`;
      const heading: SectionHeading = {
        kind: "chapterDaf",
        n: range.chapter,
        from: range.startDaf,
        to: range.endDaf,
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
    const daf = `${Math.floor(i / 2) + 2}${i % 2 === 0 ? "a" : "b"}`;
    sections.push({
      ...buildSection(sections.length + 1, `Daf ${daf}`, he),
      heading: { kind: "daf", daf },
      ...(tr ? { tr: alignTranslation(heDaf[i], tr[i]) } : {}),
    });
  }
  return { title, type: "Talmud Bavli", sections };
}

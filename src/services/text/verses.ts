/**
 * The numbers of the verses, and the words that say a place in a text.
 */
import { TORAH_VERSES_PER_CHAPTER } from "../../content/torahChapters";
import type { TextStudyJsonEntry } from "../../models/models";
import { formatNumberWithHebrew } from "../hebrewNumerals";
import type { SectionHeading, TextSection } from "./model";

/** A verse's place in its book: chapter and verse, both from 1. */
export interface VerseRef {
  chapter: number;
  verse: number;
}

/** Whether the section's verses run over more than one chapter (a parasha). */
function spansChapters(section: TextSection): boolean {
  const verses = section.verses ?? [];
  return verses.length > 0 && verses[0]!.chapter !== verses[verses.length - 1]!.chapter;
}

/**
 * Do the lines of a chapter carry a number? Not those of a psalm, nor of a
 * text that holds on one page without divisions.
 */
export function numbersVerses(entry: TextStudyJsonEntry, section: TextSection | null): boolean {
  const type = String(entry.type);
  return (
    type !== "Tehilim" &&
    ((entry.totalSections ?? 1) > 1 || type === "Halakha" || (section?.blocks?.length ?? 0) > 0)
  );
}

/** The lines of a translation, cut daf by daf like those of the Gemara; null without any. */
export function linesByDaf(
  section: TextSection | null,
  lines: readonly string[],
): Map<string, string[]> | null {
  if (!lines.length) return null;
  const byDaf = new Map<string, string[]>();
  let offset = 0;
  for (const block of section?.dafBlocks ?? []) {
    byDaf.set(block.daf, lines.slice(offset, offset + block.lines.length));
    offset += block.lines.length;
  }
  return byDaf;
}

/**
 * The number written before a line. A text whose blocks cut through its
 * chapters (the aliyot of a parasha, the stanzas of psalm 119) gives each
 * line its own verse number, never its rank in the block; over several
 * chapters, with the chapter where the reader needs it: at the top of a
 * block and on the first verse of a new chapter (`10:1`, `2`, `3`...).
 * Other texts, whose blocks are whole chapters, count the lines of their
 * block from 1.
 */
export function verseNumber(section: TextSection, line: number, blockOffset: number): string {
  const ref = section.verses?.[line];
  if (!ref) return String(line - blockOffset + 1);
  return spansChapters(section) && (line === blockOffset || ref.verse === 1)
    ? `${ref.chapter}:${ref.verse}`
    : String(ref.verse);
}

/**
 * The chapter and verse of each verse of a parasha, in order, from its range
 * (`10:1-13:16`) and the length of the book's chapters. Null when the book
 * or the range is unknown.
 */
export function torahVerseRefs(
  book: string | undefined,
  range: string | undefined,
): VerseRef[] | null {
  const lengths = book ? TORAH_VERSES_PER_CHAPTER[book] : undefined;
  const match = range?.match(/^(\d+):(\d+)-(\d+):(\d+)$/);
  if (!lengths || !match) return null;
  const [c1, v1, c2, v2] = match.slice(1).map(Number) as [number, number, number, number];
  if (v2 > (lengths[c2 - 1] ?? 0)) return null;
  const refs: VerseRef[] = [];
  let chapter = c1;
  let verse = v1;
  while (chapter < c2 || (chapter === c2 && verse <= v2)) {
    const length = lengths[chapter - 1];
    if (!length || verse > length) return null;
    refs.push({ chapter, verse });
    if (verse === length) {
      chapter += 1;
      verse = 1;
    } else verse += 1;
  }
  return refs;
}

/**
 * "Chapitre 2 (ב) · 3e montée · verset 14" : libellé d'une position (reprise,
 * marque-page). Unique implémentation, partagée par le lecteur de la
 * bibliothèque et la lecture quotidienne, les deux doivent décrire le même
 * verset de la même façon. `verseN` rend le libellé du numéro de verset
 * (i18n, ex. t("textReading.verseN", { n })) ; `headingOf` écrit un titre
 * structuré (chapitre, daf) dans la langue du lecteur, à défaut le libellé
 * français reste.
 */
export function placeLabel(
  sections: TextSection[],
  sectionIndex: number | null,
  line: number,
  verseN: (n: number) => string,
  headingOf: (heading: SectionHeading | undefined, fallback: string) => string = (_, label) =>
    label,
  passageN: (n: number) => string = verseN,
): string {
  const section = sections.find((s) => s.index === (sectionIndex ?? 1)) ?? sections[0] ?? null;
  const parts: string[] = [];
  if (section && sections.length > 1) parts.push(headingOf(section.heading, section.label));
  // Guemara : le chapitre sans sa plage de dafim, le daf, puis le passage
  // dans le daf (« Chapitre 1 · Daf 2a · passage 3 »).
  if (section?.dafBlocks?.length) {
    if (section.heading?.kind === "chapterDaf" && sections.length > 1) {
      parts[parts.length - 1] = headingOf(
        { kind: "chapter", n: section.heading.n },
        `Chapitre ${formatNumberWithHebrew(section.heading.n)}`,
      );
    }
    let offset = 0;
    for (const block of section.dafBlocks) {
      if (line < offset + block.lines.length) {
        parts.push(headingOf({ kind: "daf", daf: block.daf }, `Daf ${block.daf}`));
        parts.push(passageN(line - offset + 1));
        return parts.join(" · ");
      }
      offset += block.lines.length;
    }
  }
  const block = section?.blocks?.length
    ? [...section.blocks].reverse().find((b) => b.offset <= line)
    : undefined;
  // Tefila : les blocs du fil principal n'ont pas de titre, rien à décrire.
  if (block?.label) parts.push(headingOf(block.heading, block.label));
  // The verse's own number, not its rank in the aliyah or the stanza; the
  // chapter too when the text runs over several (a parasha).
  const ref = section?.verses?.[line];
  if (section && ref) {
    if (spansChapters(section))
      parts.push(
        headingOf(
          { kind: "chapter", n: ref.chapter },
          `Chapitre ${formatNumberWithHebrew(ref.chapter)}`,
        ),
      );
    parts.push(verseN(ref.verse));
    return parts.join(" · ");
  }
  const verse = block ? line - block.offset + 1 : line + 1;
  parts.push(verseN(verse));
  return parts.join(" · ");
}

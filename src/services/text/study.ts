/**
 * The other books studied: Tehilim, Tanakh, Mishna, Moussar, Halakha.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { formatNumberWithHebrew } from "../hebrewNumerals";
import { parashaMark, type ParashaMark } from "../pageForm";
import { alignTranslation, cleanHebrew, cleanText, normalizeLines } from "./lines";
import type { SectionHeading, TextBlock, TextContent, TextSection } from "./model";
import { torahVerseRefs, type VerseRef } from "./verses";

export function buildSection(index: number, label: string, he: string[]): TextSection {
  return { index, label, he };
}

/** « Chapitre 2 (ב) », le libellé français d'un chapitre (prérendu compris). */
export const chapterLabel = (n: number): string => `Chapitre ${formatNumberWithHebrew(n)}`;

/** Splits a he[chapter][verse] array into one section per non-empty chapter. */
export function chaptersToSections(heChapters: unknown[], trChapters?: unknown[]): TextSection[] {
  return heChapters
    .map((chapter, i) => ({
      ...buildSection(i + 1, chapterLabel(i + 1), normalizeLines(chapter)),
      heading: { kind: "chapter", n: i + 1 } as SectionHeading,
      ...(trChapters ? { tr: alignTranslation(chapter, trChapters[i]) } : {}),
    }))
    .filter((s) => s.he.length > 0);
}

/**
 * Le psaume 119 est un acrostiche : vingt-deux strophes de huit versets, une
 * par lettre de l'alphabet, dans l'ordre. On y cherche une lettre (celles du
 * nom d'un défunt, pour une ascension de l'âme) : chaque strophe devient un
 * bloc titré par sa lettre.
 */
const ACROSTICHE_119 = [
  ["א", "Aleph"],
  ["ב", "Beth"],
  ["ג", "Guimel"],
  ["ד", "Daleth"],
  ["ה", "Hé"],
  ["ו", "Vav"],
  ["ז", "Zaïn"],
  ["ח", "'Heth"],
  ["ט", "Teth"],
  ["י", "Youd"],
  ["כ", "Kaf"],
  ["ל", "Lamed"],
  ["מ", "Mem"],
  ["נ", "Noun"],
  ["ס", "Samekh"],
  ["ע", "'Ayin"],
  ["פ", "Pé"],
  ["צ", "Tsadi"],
  ["ק", "Qof"],
  ["ר", "Rech"],
  ["ש", "Chin"],
  ["ת", "Tav"],
] as const;

const VERSETS_PAR_LETTRE = 8;

/** Les strophes du psaume 119, ou rien si le texte n'a pas sa forme attendue. */
function acrosticheBlocks(lines: string[]): TextBlock[] | undefined {
  if (lines.length !== ACROSTICHE_119.length * VERSETS_PAR_LETTRE) return undefined;
  return ACROSTICHE_119.map(([letter, name], i) => {
    const offset = i * VERSETS_PAR_LETTRE;
    return {
      label: `${letter} · ${name}`,
      heading: { kind: "letter", letter, name },
      lines: lines.slice(offset, offset + VERSETS_PAR_LETTRE),
      offset,
    };
  });
}

export function loadTehilim(
  textStudy: TextStudyJsonEntry,
  data: Record<string, { he?: unknown }>,
  tr?: Record<string, unknown>,
): TextContent {
  const psalmNum = String(textStudy.link).split(".").pop() ?? "1";
  const psalm = data[psalmNum] ?? { he: [] };
  const section = buildSection(1, textStudy.name, normalizeLines(psalm.he));
  if (tr) section.tr = alignTranslation(psalm.he, tr[psalmNum]);
  const blocks = psalmNum === "119" ? acrosticheBlocks(section.he) : undefined;
  if (blocks) {
    section.blocks = blocks;
    // The stanzas cut the psalm eight verses at a time: its verses keep
    // their number in the psalm (9 opens Beth), not their rank in the stanza.
    section.verses = section.he.map((_, i) => ({ chapter: 119, verse: i + 1 }));
  }
  return { title: textStudy.name, type: "Tehilim", sections: [section] };
}

/** Les livres de la Torah, tels que les fichiers de paracha les nomment (`fromBook`). */
const TORAH_BOOKS = new Set(["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy"]);

export function loadTanakh(
  textStudy: TextStudyJsonEntry,
  data: {
    title?: string;
    he?: unknown[];
    targum?: unknown[];
    blockLabels?: string[];
    chapters?: string;
    fromBook?: string;
    range?: string;
  },
  tr?: unknown[],
): TextContent {
  const heChapters = data.he ?? [];
  const title = data.title ?? textStudy.name;

  // Reserved as a whole (totalSections=1) → one section, one continuous text,
  // but keep the groups (chapters / montées) as visual blocks instead of
  // flattening them away.
  if (textStudy.totalSections === 1) {
    // Legacy offline parasha files carry `chapters: "6-11"` (chapter-sliced):
    // number their chapter markers from the real starting chapter.
    const startChapter = Number(data.chapters?.match(/^(\d+)/)?.[1] ?? 1);
    const blocks: TextBlock[] = [];
    // Targoum aligné verset à verset : on avance dans les deux textes ensemble,
    // en ne retirant jamais une ligne d'un seul côté.
    const targumAll: string[] = [];
    const trAll: string[] = [];
    let hasTargum = false;
    // Les marques de paracha, que cleanText retire du texte lu.
    const marks: ParashaMark[] = [];
    // A parasha: the chapter and verse of each raw verse, walked alongside the
    // file's verses; a mismatch anywhere drops them all rather than misnumber.
    const allRefs = torahVerseRefs(data.fromBook, data.range);
    const rawCount = heChapters.reduce<number>(
      (sum, group) => sum + (Array.isArray(group) ? group.length : 1),
      0,
    );
    const refs = allRefs?.length === rawCount ? allRefs : null;
    const verseRefs: VerseRef[] = [];
    let versesAligned = refs !== null;
    let rawIndex = 0;
    let offset = 0;
    heChapters.forEach((group, i) => {
      const targumGroup = Array.isArray(data.targum?.[i]) ? (data.targum[i] as unknown[]) : null;
      const trGroup = Array.isArray(tr?.[i]) ? (tr[i] as unknown[]) : undefined;
      let lines: string[];
      if (targumGroup && Array.isArray(group)) {
        lines = [];
        (group as unknown[]).forEach((verse, j) => {
          const heLine =
            typeof verse === "string" ? cleanHebrew(verse) : normalizeLines(verse).join(" ");
          const ref = refs?.[rawIndex + j];
          if (!heLine) return;
          lines.push(heLine);
          if (ref) verseRefs.push(ref);
          const trVerse = trGroup?.[j];
          trAll.push(
            typeof verse === "string"
              ? typeof trVerse === "string"
                ? trVerse.trim()
                : ""
              : alignTranslation(verse, trVerse).filter(Boolean).join(" "),
          );
          marks.push(typeof verse === "string" ? parashaMark(verse) : null);
          const targumVerse = targumGroup[j];
          const cleaned = typeof targumVerse === "string" ? cleanText(targumVerse) : "";
          targumAll.push(cleaned);
          if (cleaned) hasTargum = true;
        });
      } else {
        lines = normalizeLines(group);
        const raw = Array.isArray(group) ? group.flat(Infinity) : [group];
        const verses = raw.filter((v) => typeof v === "string" && cleanText(v));
        trAll.push(...alignTranslation(group, trGroup));
        lines.forEach((_, k) => {
          targumAll.push("");
          // Même marche que normalizeLines : un verset brut par ligne gardée.
          marks.push(verses.length === lines.length ? parashaMark(String(verses[k])) : null);
        });
        // Without the verse-by-verse walk, the numbers hold only if no
        // verse of the group was dropped.
        const groupSize = Array.isArray(group) ? group.length : 1;
        if (refs && lines.length === groupSize) {
          verseRefs.push(...refs.slice(rawIndex, rawIndex + groupSize));
        } else versesAligned = false;
      }
      rawIndex += Array.isArray(group) ? group.length : 1;
      if (lines.length === 0) return;
      const named = data.blockLabels?.[i];
      const block: TextBlock = {
        label: named ?? chapterLabel(startChapter + i),
        lines,
        offset,
      };
      if (named === undefined) block.heading = { kind: "chapter", n: startChapter + i };
      blocks.push(block);
      offset += lines.length;
    });
    const allLines = blocks.flatMap((b) => b.lines);
    const section = buildSection(1, textStudy.name, allLines);
    if (blocks.length > 1) section.blocks = blocks;
    if (hasTargum) section.targum = targumAll;
    if (tr) section.tr = trAll;
    if (data.fromBook && TORAH_BOOKS.has(data.fromBook)) section.scrollMarks = marks;
    if (versesAligned && verseRefs.length === allLines.length) section.verses = verseRefs;
    return { title, type: "Tanakh", sections: [section] };
  }

  return { title, type: "Tanakh", sections: chaptersToSections(heChapters, tr) };
}

/**
 * Moussar (public/texts/moussar/<id>.json, voir download-texts.mjs) : des
 * sections numérotées, `{ n, title?, he }`. Le numéro `n` est l'index de la
 * section tel quel, celui de l'adresse et celui qu'un cours cite :
 *   - 0, l'introduction (hakdama) d'une porte de 'Hovot Halévavot, dont les
 *     chapitres gardent ensuite leur numéro (1 à n) ;
 *   - le numéro du sujet dans tout le Pélé Yoets (1 à 391), avec son nom
 *     hébreu (`title`) : la lettre Beth s'ouvre sur la section 22.
 * Un texte d'un seul tenant (l'introduction de l'auteur) se lit en une
 * section, 1, comme les autres.
 */
export function loadMoussar(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; sections?: unknown },
  tr?: unknown[],
): TextContent {
  const title = data.title ?? textStudy.name;
  const raw = (Array.isArray(data.sections) ? data.sections : []) as {
    n?: unknown;
    title?: unknown;
    he?: unknown;
  }[];
  if ((textStudy.totalSections ?? 1) <= 1) {
    const he = raw.flatMap((section) => normalizeLines(section?.he));
    const single = buildSection(1, textStudy.name, he);
    if (tr) single.tr = raw.flatMap((section, k) => alignTranslation(section?.he, tr[k]));
    return { title, type: "Moussar", sections: [single] };
  }
  const sections: TextSection[] = [];
  for (const [k, section] of raw.entries()) {
    const n = section?.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) continue;
    const he = normalizeLines(section.he);
    if (he.length === 0) continue;
    const topic = typeof section.title === "string" ? cleanText(section.title) : "";
    const heading: SectionHeading =
      n === 0
        ? { kind: "introduction" }
        : topic
          ? { kind: "topic", n, title: topic }
          : { kind: "chapter", n };
    const label =
      heading.kind === "introduction"
        ? "Introduction"
        : heading.kind === "topic"
          ? `Sujet ${n} : ${topic}`
          : chapterLabel(n);
    sections.push({
      ...buildSection(n, label, he),
      heading,
      ...(tr ? { tr: alignTranslation(section.he, tr[k]) } : {}),
    });
  }
  return { title, type: "Moussar", sections };
}

/** « Siman 8 (ח) : הלכות ציצית », le libellé français d'un siman (prérendu compris). */
const simanLabel = (n: number, title: string): string =>
  title ? `Siman ${formatNumberWithHebrew(n)} : ${title}` : `Siman ${formatNumberWithHebrew(n)}`;

/**
 * Halakha (public/texts/halakha/<id>.json, voir download-texts.mjs) : des
 * simanim, `{ n, title?, he }`, au format du moussar. `n` est le numéro du
 * siman dans le livre, celui de l'adresse et celui qu'un cours cite (Hilkhot
 * Tsitsit commence au siman 8) ; chaque ligne de `he` est un séif, dans
 * l'ordre : la ligne 3 est le séif 3. Une entrée d'un seul siman (Hilkhot
 * Melamdim, siman 245) se lit en une section, 1, comme tout texte d'un seul
 * tenant ; son titre garde le numéro du siman.
 */
export function loadHalakha(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; sections?: unknown },
  tr?: unknown[],
): TextContent {
  const title = data.title ?? textStudy.name;
  const raw = (Array.isArray(data.sections) ? data.sections : []) as {
    n?: unknown;
    title?: unknown;
    he?: unknown;
  }[];
  const sections: TextSection[] = [];
  for (const [k, section] of raw.entries()) {
    const n = section?.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) continue;
    const he = normalizeLines(section.he);
    if (he.length === 0) continue;
    const simanTitle = typeof section.title === "string" ? cleanText(section.title) : "";
    sections.push({
      ...buildSection(n, simanLabel(n, simanTitle), he),
      heading: { kind: "siman", n, title: simanTitle },
      // The translation follows `sections`, one list of seifim per siman.
      ...(tr ? { tr: alignTranslation(section.he, tr[k]) } : {}),
    });
  }
  if ((textStudy.totalSections ?? 1) <= 1 && sections.length > 0) {
    return { title, type: "Halakha", sections: [{ ...sections[0], index: 1 }] };
  }
  return { title, type: "Halakha", sections };
}

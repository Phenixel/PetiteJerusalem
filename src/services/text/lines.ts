/**
 * The lines of the files, cleaned for the screen, and cut into runs.
 */
import { markQamatsQatan } from "../qamatsQatan";

/**
 * Retire la mise en forme de la source Sefaria (balises de note, entités,
 * marqueurs de paracha). Exporté pour que le nettoyage des Tehilim embarqués
 * dans les apps de montre (scripts/lib/watch-tehilim.mjs) puisse être tenu
 * d'accord avec celui-ci, sur le corpus entier
 * (src/__tests__/watchTehilim.test.ts).
 */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, "") // HTML tags (footnotes, formatting)
    .replace(/\{[א-ת]\}/g, "") // parasha markers, e.g. {petucha}/{setuma}
    .replace(/&thinsp;/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * A line of Hebrew text as the reader shows it: cleaned, and the qamats of
 * כָּל written as a qamats qatan where the source did not (qamatsQatan.ts).
 * Kept out of cleanText, whose result the watch apps must match exactly
 * (watchTehilim.test.ts).
 */
export function cleanHebrew(s: string): string {
  return markQamatsQatan(cleanText(s));
}

/** Flattens a value (string | nested array) into non-empty, cleaned lines. */
export function normalizeLines(value: unknown): string[] {
  if (typeof value === "string") {
    const s = cleanHebrew(value);
    return s ? [s] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeLines(item));
  }
  return [];
}

/**
 * La traduction des lignes de `he`, une par ligne que donne normalizeLines,
 * dans le même ordre : les deux valeurs ont la même forme (voir
 * scripts/download-translations.mjs), on les parcourt ensemble. Une ligne
 * sans traduction donne une chaîne vide, pour que l'index reste celui de
 * l'hébreu.
 */
export function alignTranslation(he: unknown, tr: unknown): string[] {
  if (typeof he === "string") {
    if (!cleanText(he)) return [];
    return [typeof tr === "string" ? tr.trim() : ""];
  }
  if (Array.isArray(he)) {
    return he.flatMap((item, i) => alignTranslation(item, Array.isArray(tr) ? tr[i] : undefined));
  }
  return [];
}

/** Un fragment de traduction, avec sa mise en forme (gras, italique). */
export interface RichRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * « <b>The Rabbis say:</b> until midnight » → ses fragments. Une traduction
 * ne garde que <b> et <i> (le Talmud de Steinsaltz : la traduction en gras,
 * l'explication en romain) ; on les lit ici plutôt que de confier du HTML au
 * rendu.
 */
export function richRuns(text: string): RichRun[] {
  const runs: RichRun[] = [];
  let bold = false;
  let italic = false;
  for (const part of text.split(/(<\/?[bi]>)/)) {
    if (part === "<b>") bold = true;
    else if (part === "</b>") bold = false;
    else if (part === "<i>") italic = true;
    else if (part === "</i>") italic = false;
    else if (part)
      runs.push({ text: part, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) });
  }
  return runs;
}

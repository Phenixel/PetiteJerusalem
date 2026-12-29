/**
 * The number of a page of the Talmud.
 *
 * Our files keep the amudim of a tractate in a row, the first one at index 0:
 * index 0 is 2a, 1 is 2b, and so on. Two tractates do not follow that count
 * (dafNumbering.json, read by the scripts too):
 *
 * - Tamid starts at 25b, after Kinnim in the same volume;
 * - Nazir has a page without gemara, 33b, which our files do not count:
 *   every amud after it has the number of the next one.
 *
 * An index never moves: the reading places, the bookmarks and the programs of
 * Mon parcours count on it. Only its name changes.
 */
import numbering from "../../datas/dafNumbering.json";

/** From this index on, the number of the amud is that many amudim further. */
type Shift = [from: number, amudim: number];

/** A page of the book without any gemara, only commentaries (Nazir 33b). */
export interface PageWithoutGemara {
  /** The index of the amud it follows. */
  after: number;
  daf: string;
  /** The first and the last amud whose comments it prints. */
  comments: [number, number];
}

const SHIFTS = numbering.shifts as unknown as Record<string, Shift[]>;
const WITHOUT_GEMARA = numbering.withoutGemara as unknown as Record<string, PageWithoutGemara[]>;

const dafName = (place: number): string =>
  `${Math.floor(place / 2) + 2}${place % 2 === 0 ? "a" : "b"}`;

/** The number of an amud, as the book prints it: ("tamid", 0) gives "25b". */
export function dafLabel(slug: string, index: number): string {
  const shift = (SHIFTS[slug] ?? []).filter(([from]) => index >= from).pop();
  return dafName(index + (shift?.[1] ?? 0));
}

/** The index of a daf side ("34a"), or null: no such daf, or a page without gemara. */
export function dafIndex(slug: string, daf: string): number | null {
  const parts = /^(\d+)([ab])$/.exec(daf);
  if (!parts) return null;
  const place = (Number(parts[1]) - 2) * 2 + (parts[2] === "b" ? 1 : 0);
  const shifts = [0, ...(SHIFTS[slug] ?? []).map(([, amudim]) => amudim)];
  return (
    shifts.map((amudim) => place - amudim).find((i) => i >= 0 && dafLabel(slug, i) === daf) ?? null
  );
}

/** The pages without gemara that follow an amud. */
export function pagesWithoutGemara(slug: string, after: number): PageWithoutGemara[] {
  return (WITHOUT_GEMARA[slug] ?? []).filter((page) => page.after === after);
}

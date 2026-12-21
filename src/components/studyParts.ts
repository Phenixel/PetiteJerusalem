import { loadParts, pagePart, type PagePart } from "./pageParts";

/**
 * The parts of the library's pages (StudyPage) that pull the Hebrew calendar
 * or the texts said around the Tehilim: each page loads its own, before it is
 * drawn (see pageParts).
 */
const today = pagePart("StudyToday", () => import("./StudyToday.vue"));
const chneiMikra = pagePart("ChneiMikraBanner", () => import("./ChneiMikraBanner.vue"));
const tehilimDay = pagePart("TehilimDayBanner", () => import("./TehilimDayBanner.vue"));
const dafYomi = pagePart("DafYomiBanner", () => import("./DafYomiBanner.vue"));
const encadrement = pagePart("BookEncadrement", () => import("./BookEncadrement.vue"));

/** "Today": the psalms of the day, the chnei mikra, the daf, the daily reading. */
export const StudyToday = today.component;
/** The parasha of the week, at the head of the Tanakh. */
export const ChneiMikraBanner = chneiMikra.component;
/** The psalms of the day, at the head of the Tehilim. */
export const TehilimDayBanner = tehilimDay.component;
export const DafYomiBanner = dafYomi.component;
/** What is said before reading Tehilim, and after. */
export const BookEncadrement = encadrement.component;

const CORPUS_PARTS: Record<string, PagePart[]> = {
  tehilim: [tehilimDay, encadrement],
  tanakh: [chneiMikra],
  talmud: [dafYomi],
};

/** The parts of the library's home page, or of a corpus's. */
export function studyPartsOf(corpus?: string): PagePart[] {
  return corpus ? (CORPUS_PARTS[corpus] ?? []) : [today];
}

export const loadStudyParts = (corpus?: string): Promise<void> => loadParts(studyPartsOf(corpus));

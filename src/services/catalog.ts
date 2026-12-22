import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../models/models";

/**
 * The catalog of the texts (src/datas/textStudies.json), in its own order:
 * the one place where the JSON is given its type. TypeScript reads the
 * optional fields of a JSON as a union of as many shapes as there are
 * entries, hence the cast.
 */
export const catalogTexts: TextStudyJsonEntry[] = (textStudiesJson as TextStudiesJson).textStudies;

const byId = new Map(catalogTexts.map((entry) => [String(entry.id), entry]));

/** The entry of an id, a number or the string an address carries; null if there is none. */
export function catalogEntry(id: string | number): TextStudyJsonEntry | null {
  return byId.get(String(id)) ?? null;
}

import type { RouteLocationNormalized } from "vue-router";
import { entryByCorpusSlug } from "../content/etudeTexts";
import { catalogEntry } from "../services/catalog";
import { warmText } from "../services/text/load";

/**
 * Asks for the book of a reading page while the code of the page is still on
 * its way: the two used to travel one after the other. The file goes in the
 * cache the reader reads from (services/text/load.ts), and a failure is left
 * for the reader to meet and to say.
 */
export function warmTextOf(to: RouteLocationNormalized): void {
  const { corpus, slug, textId } = to.params;
  const entry = textId
    ? catalogEntry(String(textId))
    : entryByCorpusSlug(String(corpus), String(slug));
  if (entry) warmText(entry);
}

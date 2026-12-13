import type { TextStudyJsonEntry } from "../models/models";
import { corpusOf, hubPath, isMultiSection, sectionPath, type Corpus } from "../content/etudeTexts";
import { hebrewName, latinTexteName, texteOf } from "./chiourTexte";
import { toHebrewNumeral } from "./hebrewNumerals";
import { readingProgressService, type Bookmark } from "./readingProgressService";

/**
 * The bookmarks as books: what the bookmarks page shows of each one, and the
 * address that opens it at its verse.
 *
 * A bookmark of the daily reading is there too, and opens the same verse in
 * the library: the daily page changes from one day to the next, and the verse
 * may no longer be on it. A verse marked on both sides is one book.
 */
export interface ShelvedBookmark {
  id: string;
  entry: TextStudyJsonEntry;
  corpus: Corpus;
  /** Index of the section (chapter, siman), null for a text in one piece. */
  section: number | null;
  line: number;
  /** The label saved with the bookmark (« Berakhot · Chapitre 2 (ב) »). */
  label: string;
  at: number;
  to: { path: string; query: { verset: string } };
}

function shelved(bookmark: Bookmark): ShelvedBookmark | null {
  // A text that left the catalog has no book to show.
  const entry = texteOf(Number(bookmark.textId));
  const corpus = entry ? corpusOf(entry) : undefined;
  if (!entry || !corpus) return null;
  const { section, line } = bookmark;
  const path =
    section !== null && isMultiSection(entry) ? sectionPath(entry, section) : hubPath(entry);
  return {
    id: bookmark.id,
    entry,
    corpus,
    section,
    line,
    label: bookmark.label,
    at: bookmark.at,
    to: { path, query: { verset: String(line) } },
  };
}

/** The books that hold a bookmark, the latest placed first. */
export function bookmarkShelf(): ShelvedBookmark[] {
  const places = new Set<string>();
  const books: ShelvedBookmark[] = [];
  for (const bookmark of readingProgressService.getAllBookmarks()) {
    const book = shelved(bookmark);
    if (!book) continue;
    const place = `${book.to.path}#${book.line}`;
    if (places.has(place)) continue;
    places.add(place);
    books.push(book);
  }
  return books;
}

/** The title of a book on its spine, in the reader's alphabet. */
export function spineTitle(entry: TextStudyJsonEntry, locale: string): string {
  if (locale !== "he") return latinTexteName(entry);
  // The psalms have no Hebrew name in the catalog: « Tehilim 23 ».
  const psalm = corpusOf(entry) === "tehilim" && /(\d+)\s*$/.exec(entry.name);
  return psalm ? `תהילים ${toHebrewNumeral(Number(psalm[1]))}` : hebrewName(entry);
}

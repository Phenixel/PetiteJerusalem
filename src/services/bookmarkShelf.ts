import type { TextStudyJsonEntry } from "../models/models";
import { corpusOf, hubPath, sectionPath, type Corpus } from "../content/etudeTexts";
import { hebrewName, latinTexteName, texteOf } from "./chiourTexte";
import { toHebrewNumeral } from "./hebrewNumerals";
import { readingProgressService, type Bookmark } from "./readingProgressService";

/**
 * The bookmarks as books: what the bookmarks page shows of each one, and the
 * address that opens it at its verse.
 *
 * Only the library's bookmarks. Those of the daily reading stay on the daily
 * page: shown here, they opened in the library reader, which neither shows
 * nor removes them, and their daily page had often moved on to other texts.
 * They could no longer be taken away (docs/design.md, "Your bookmarks, a
 * wheel of books").
 */
export interface ShelvedBookmark {
  id: string;
  /** The bookmark as it is stored, to remove it and to put it back. */
  bookmark: Bookmark;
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
  const path = section === null ? hubPath(entry) : sectionPath(entry, section);
  return {
    id: bookmark.id,
    bookmark,
    entry,
    corpus,
    section,
    line,
    label: bookmark.label,
    at: bookmark.at,
    to: { path, query: { verset: String(line) } },
  };
}

/** The books that hold a bookmark of the library, the latest placed first. */
export function bookmarkShelf(): ShelvedBookmark[] {
  return readingProgressService
    .getAllBookmarks()
    .filter((bookmark) => (bookmark.scope ?? "library") === "library")
    .map(shelved)
    .filter((book): book is ShelvedBookmark => book !== null);
}

/** The title of a book on its spine, in the reader's alphabet. */
export function spineTitle(entry: TextStudyJsonEntry, locale: string): string {
  if (locale !== "he") return latinTexteName(entry);
  // The psalms have no Hebrew name in the catalog: « Tehilim 23 ».
  const psalm = corpusOf(entry) === "tehilim" && /(\d+)\s*$/.exec(entry.name);
  return psalm ? `תהילים ${toHebrewNumeral(Number(psalm[1]))}` : hebrewName(entry);
}

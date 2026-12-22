import { watch, type Ref } from "vue";
import { readingHeaderOffset } from "../../composables/useReadingNav";
import type { OpenText } from "./openText";
import type { ReaderScroll } from "./useReaderScroll";

/**
 * The translation comes in under the text, or leaves it: every passage above
 * the screen changes height, and the reader was left far from their line (a
 * chapter of Talmud is seven times longer translated). The line under the
 * header is put back where it was.
 *
 * An arrival still going down to its line (`arrivalLine`: a daf, a bookmark, a
 * shared link) starts again for it: the translation, asked for after the
 * Hebrew, usually comes in halfway.
 */
export function useHeldLine(
  text: OpenText,
  options: {
    trLines: Readonly<Ref<readonly string[]>>;
    scroll: ReaderScroll;
    goToLine: (line: number) => void;
  },
) {
  const { trLines, scroll } = options;
  let held: { line: number; top: number } | null = null;

  /** Same chapter, with a translation it did not have, or without the one it had. */
  type Seen = [readonly string[], unknown];
  const changed = ([lines, section]: Seen, [before, sectionBefore]: Partial<Seen>) =>
    section !== null && section === sectionBefore && lines.length !== before?.length;

  // Before the page is drawn again: it still is the one being read.
  watch([trLines, text.section], (now, before) => {
    held = null;
    if (!changed(now, before) || scroll.arrivalLine() !== null) return;
    // On the first screen, the title and its commands are what is looked at.
    if (window.scrollY <= window.innerHeight) return;
    const verse = scroll.firstVisibleVerse();
    const top = verse?.getBoundingClientRect().top ?? 0;
    if (verse && top < window.innerHeight) held = { line: Number(verse.dataset.line), top };
  });

  watch(
    [trLines, text.section],
    (now, before) => {
      if (!changed(now, before)) return;
      const arrival = scroll.arrivalLine();
      if (arrival !== null) return options.goToLine(arrival);
      const verse = held && scroll.verseAt(held.line);
      if (!held || !verse) return;
      const box = verse.getBoundingClientRect();
      // The middle of a long passage, now shorter than what was above the
      // header: its last lines stay on the screen.
      const top = Math.max(held.top, readingHeaderOffset() + 24 - box.height);
      scroll.markProgrammaticScroll();
      window.scrollBy(0, box.top - top);
      held = null;
    },
    { flush: "post" },
  );
}

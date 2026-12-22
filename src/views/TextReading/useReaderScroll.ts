import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { firstReaching } from "../../composables/firstReaching";
import { layTextNow } from "../../composables/gradualLayout";
import { readingHeaderOffset } from "../../composables/useReadingNav";

/** What the reader does with their own hand, and no page can do for them. */
const READER_GESTURES = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
/** The scroll event of a page put in place comes within this delay. */
const PROGRAMMATIC_SCROLL_MS = 300;

/**
 * Who moves the page: the reader, or the page itself? Putting the page back at
 * its top, or on a verse, sends the same scroll events as a finger. What
 * follows the reading (the place to resume, the study table) asks here before
 * taking a scroll for a reading.
 */
export function useReaderScroll(readingRoot: Readonly<Ref<HTMLElement | null>>) {
  let programmaticAt = 0;

  /** The scroll about to come is the page's. */
  function markProgrammaticScroll() {
    programmaticAt = Date.now();
  }
  function isProgrammatic(): boolean {
    return Date.now() - programmaticAt < PROGRAMMATIC_SCROLL_MS;
  }

  /**
   * Put on a verse (resume, bookmark, shared link), the reader has read
   * nothing yet. The smooth scroll that brings them there lasts longer than
   * the delay above: it was taken for a gesture, and the line at the top of
   * the screen was saved, half a page before the verse in its middle. Opening
   * again without reading made the place to resume go back each time, and a
   * shared link wrote over the reader's position. Nothing is saved any more
   * before a real gesture. `again`: how to put the page there once more, if the
   * text grows under it meanwhile.
   */
  let awaiting = false;
  let putAgain: (() => void) | null = null;
  function awaitGesture(again: () => void) {
    awaiting = true;
    putAgain = again;
  }
  const isAwaitingGesture = () => awaiting;
  /** Puts the page back where it was put, as long as the reader has not moved it. */
  const arrival = () => (awaiting ? putAgain : null);
  function onReaderGesture() {
    awaiting = false;
  }
  onMounted(() => {
    for (const gesture of READER_GESTURES) {
      window.addEventListener(gesture, onReaderGesture, { passive: true });
    }
  });
  onBeforeUnmount(() => {
    for (const gesture of READER_GESTURES) window.removeEventListener(gesture, onReaderGesture);
  });

  function scrollTopProgrammatic() {
    markProgrammaticScroll();
    window.scrollTo({ top: 0 });
  }

  /** The top of the text in the document: the study table counts its scroll from there. */
  function readingTop(): number {
    return (readingRoot.value?.getBoundingClientRect().top ?? 0) + window.scrollY;
  }

  /**
   * The element of a line of the text, when the form shown has one. Asked to
   * go there: the text is laid out down to it first.
   */
  function verseAt(line: number): HTMLElement | null {
    layTextNow();
    return readingRoot.value?.querySelector<HTMLElement>(`[data-line="${line}"]`) ?? null;
  }

  /**
   * The first verse still visible under the header: that is where one will
   * resume, whether from the place kept or from the study table.
   */
  function firstVisibleVerse(): HTMLElement | null {
    const top = readingHeaderOffset() + 12;
    const verses = readingRoot.value?.querySelectorAll<HTMLElement>("[data-line]");
    return verses ? firstReaching(verses, top) : null;
  }

  return {
    markProgrammaticScroll,
    isProgrammatic,
    awaitGesture,
    isAwaitingGesture,
    arrival,
    scrollTopProgrammatic,
    readingTop,
    verseAt,
    firstVisibleVerse,
  };
}

export type ReaderScroll = ReturnType<typeof useReaderScroll>;

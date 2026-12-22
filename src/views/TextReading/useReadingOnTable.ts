import { computed, nextTick, onBeforeUnmount, onMounted, watch, type Ref } from "vue";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRouter,
  type RouteLocationNormalizedLoaded,
} from "vue-router";
import {
  isOnTable,
  refreshOnTable,
  registerTableReader,
  setAside,
  tableExcerpt,
  takeTableRestore,
  useReadingTable,
  type TableText,
} from "../../composables/useReadingTable";
import { useTextLabels } from "../../composables/useTextLabels";
import { corpusOf, latinName } from "../../content/etudeTexts";
import { waitUntilPositionReachable } from "../../router/scrollRestoration";
import { analyticsService } from "../../services/analyticsService";
import type { OpenText } from "./openText";
import type { ReaderScroll } from "./useReaderScroll";

export interface ReadingOnTableOptions {
  route: RouteLocationNormalizedLoaded;
  /** The address is still the reader's (see useHeldRoute). */
  here: Readonly<Ref<boolean>>;
  readingRoot: Readonly<Ref<HTMLElement | null>>;
  isEtudeRoute: Readonly<Ref<boolean>>;
  sessionSlug: Readonly<Ref<string | null>>;
  onDesk: Readonly<Ref<boolean>>;
  scroll: ReaderScroll;
  /** The path of the chapter open, and the words that say a place in it. */
  readingPath: Readonly<Ref<string>>;
  placeLabel: (section: number | null, line: number) => string;
  /** On the desk, the book set aside is shown in the volet. */
  showInVolet: () => void;
  /** The text comes back where it was left, on this verse (null: none marked). */
  onRestored: (line: number | null) => void;
  /** It is about to: nothing else offers to resume it. */
  beforeRestore: () => void;
}

/**
 * The study table (see useReadingTable): a text is set aside to look into
 * another one, and keeps the exact place where it was left: the verse at the
 * top of the screen, at its height.
 */
export function useReadingOnTable(text: OpenText, options: ReadingOnTableOptions) {
  const { textId, entry, content, section, isSingleSection, showSectionList } = text;
  const { route, here, readingRoot, isEtudeRoute, sessionSlug, onDesk } = options;
  const {
    markProgrammaticScroll,
    isProgrammatic,
    awaitGesture,
    isAwaitingGesture,
    readingTop,
    verseAt,
    firstVisibleVerse,
  } = options.scroll;
  const router = useRouter();
  const { sectionLabel } = useTextLabels();
  const { texts: tableTexts } = useReadingTable();

  /**
   * Not in a reading chain: one reads one's share there, one does not take it
   * away. Nor on a text of the Sidour (a tefila, a brakha, a text of a feast):
   * one comes to pray, from end to end, not to study going from book to book;
   * the Sidour has its own page.
   */
  const canSetAside = computed(
    () => !!entry.value && !!content.value && sessionSlug.value === null && !text.isLiturgy.value,
  );

  /** The verse at the top of the screen, its height, and its first words. */
  function verseInView() {
    const verse = firstVisibleVerse();
    if (!verse) return null;
    // The text itself, without the verse number that opens it.
    const words = (verse.querySelector(".reading-he, .reading-tl") ?? verse).cloneNode(true);
    if (words instanceof HTMLElement) words.querySelector(".verse-num")?.remove();
    return {
      line: Number(verse.dataset.line ?? 0),
      offset: verse.getBoundingClientRect().top,
      excerpt: words.textContent ?? "",
    };
  }

  /**
   * A Gemara has no verses marked: the daf read is the last one whose title has
   * gone under the header, and its page begins at its title.
   */
  function dafInView() {
    let current: HTMLElement | null = null;
    for (const label of readingRoot.value?.querySelectorAll<HTMLElement>("[data-block-anchor]") ??
      []) {
      if (label.getBoundingClientRect().top <= 140 || !current) current = label;
      else break;
    }
    return {
      daf: current?.textContent?.trim() ?? "",
      excerpt: current?.nextElementSibling?.textContent ?? "",
    };
  }

  /**
   * What the table keeps of the text on the screen. `refresh`: the update of a
   * text already there, which is only made while reading. Gone back up to the
   * list of the chapters, one has closed the book without losing its page: the
   * table keeps the chapter one was reading.
   */
  function tableSnapshot(refresh = false): TableText | null {
    const book = entry.value;
    if (!book || !content.value || !canSetAside.value) return null;
    if (refresh && showSectionList.value) return null;
    if (!text.isLoaded()) return null;
    const reading = section.value !== null && !showSectionList.value;
    const verse = reading ? verseInView() : null;
    const daf = reading && !verse && content.value.type === "Talmud Bavli" ? dafInView() : null;
    // Where one will resume: "Chapitre 4 · verset 12", "Daf 2b".
    const place =
      daf?.daf ||
      (verse
        ? options.placeLabel(text.positionSection.value, verse.line)
        : reading && section.value && !isSingleSection.value
          ? sectionLabel(section.value)
          : "");
    // The book, in Latin letters ("Berechit", "Zeraim"): the table says it above
    // the name, like the head of the reading page.
    const livre = String(book.livre ?? "");
    return {
      key: textId.value,
      path: options.readingPath.value,
      // The Latin name, short in the bar ("Berakhot", and not "ברכות
      // (Berakhot)", which the reading direction turns around; "Tehilim 119",
      // without its number in letters); a Mishna says so, not to be taken for
      // the tractate of the Talmud of the same name.
      title: book.type === "Mishna" ? `Michna ${latinName(book)}` : latinName(book),
      place,
      book: (livre.match(/\(([^)]+)\)\s*$/)?.[1] ?? livre).trim(),
      excerpt: tableExcerpt(verse?.excerpt ?? daf?.excerpt ?? ""),
      corpus: isEtudeRoute.value ? String(route.params.corpus) : (corpusOf(book) ?? ""),
      line: verse?.line ?? null,
      offset: verse?.offset ?? 0,
      // Counted from the top of the text, not of the page: what comes before it
      // (a page going away, a banner) does not shift it.
      scrollY: window.scrollY - readingTop(),
      at: Date.now(),
    };
  }

  const onTable = computed(
    () => onDesk.value && tableTexts.value.some((one) => one.key === textId.value),
  );

  /**
   * Setting aside: the text joins the table (or keeps its page there), the page
   * shrinks down to the bar at the bottom, and one is back in the library to
   * look for another.
   *
   * On the desk, the book joins the volet's list of books, which opens, and
   * the text stays in view: nothing to leave to find it again.
   */
  function setTextAside(from: "header" | "menu") {
    const alreadyOnTable = isOnTable(textId.value);
    // From the list of the chapters, a text already there keeps the chapter one
    // was reading: it is put away without changing anything of it.
    const kept =
      alreadyOnTable && showSectionList.value
        ? (tableTexts.value.find((one) => one.key === textId.value) ?? null)
        : tableSnapshot();
    if (!kept) return;
    const rect = onDesk.value ? undefined : readingRoot.value?.getBoundingClientRect();
    const top = rect ? Math.max(rect.top, 0) : 0;
    const bottom = rect ? Math.min(rect.bottom, window.innerHeight) : 0;
    setAside(
      kept,
      rect && bottom > top
        ? { top, left: rect.left, width: rect.width, height: bottom - top }
        : null,
    );
    analyticsService.capture("text_set_aside", {
      text_id: kept.key,
      corpus: kept.corpus,
      texts_count: tableTexts.value.length,
      from: onDesk.value ? "desk" : from,
      already_on_table: alreadyOnTable,
    });
    if (onDesk.value) options.showInVolet();
    else void router.push("/bibliotheque");
  }

  // The text on the screen makes itself known to the table: it marks it
  // "Ouvert", and can set it down from its panel. Not in a reading chain.
  let unregisterTableReader: (() => void) | null = null;
  onMounted(() => {
    if (sessionSlug.value !== null) return;
    unregisterTableReader = registerTableReader({
      get key() {
        return textId.value;
      },
      snapshot: tableSnapshot,
    });
  });
  /** The page is taken down: a restore still waiting has no object any more. */
  let readerGone = false;
  onBeforeUnmount(() => {
    readerGone = true;
    unregisterTableReader?.();
  });

  /** A text on the table follows the reading: opened again, it comes back there. */
  function follow() {
    if (isOnTable(textId.value)) refreshOnTable(tableSnapshot(true));
  }

  // Leaving a text that is on the table (another text, another chapter, the
  // library), it keeps its page: the one on the screen is still its own. The
  // buttons of the page (next chapter, "Retour", neighboring text) put it back
  // at its top before the navigation leaves: they have it kept first, and the
  // route guard, which would only see the top of the page, then stands back.
  function remember() {
    if (!isProgrammatic()) follow();
  }
  onBeforeRouteLeave(remember);
  onBeforeRouteUpdate(remember);

  // Opened again from the table: once the chapter is drawn, the verse found
  // comes back at the height where it was left; without a verse marked
  // (Gemara), the scroll of the page. The router has not put the page at its
  // top (hasTableRestore). Like a resume, it is not a reading yet.
  watch(
    [content, section, () => route.path],
    async ([loaded]) => {
      if (!loaded || !text.isLoaded()) return;
      const kept = takeTableRestore(route.path);
      if (!kept) return;
      options.beforeRestore();
      // The wait may last: the reader may have scrolled, changed text or left
      // the page meanwhile. The table then does not take over again.
      const stillHere = () =>
        !readerGone &&
        here.value &&
        isAwaitingGesture() &&
        route.path === kept.path &&
        text.isLoaded();
      const place = () => {
        const verse = kept.line !== null ? verseAt(kept.line) : null;
        const top = verse
          ? verse.getBoundingClientRect().top + window.scrollY - kept.offset
          : readingTop() + kept.scrollY;
        markProgrammaticScroll();
        window.scrollTo({ top: Math.max(0, top) });
      };
      // The translation comes in after the Hebrew: the place is taken again.
      awaitGesture(() => {
        if (stillHere()) place();
      });
      await nextTick();
      await waitUntilPositionReachable(readingTop() + kept.scrollY);
      if (!stillHere()) return;
      place();
      options.onRestored(kept.line);
      // Native app: the page being left stays in the document for the time of
      // its transition, above the text (App.vue); when it went, the text moved
      // up by all its height. It is put back as long as the text still moves in
      // the page, and the reader has not touched it.
      let lastTop = readingTop();
      for (let i = 0; i < 12 && stillHere(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        const top = readingTop();
        if (top !== lastTop && stillHere()) place();
        lastTop = top;
      }
    },
    { flush: "post" },
  );

  return { tableTexts, canSetAside, onTable, setTextAside, follow, remember };
}

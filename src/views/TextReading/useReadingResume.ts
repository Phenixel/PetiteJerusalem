import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  onBeforeRouteLeave,
  useRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
} from "vue-router";
import { usePlaceLabel } from "../../composables/usePlaceLabel";
import { scrollToBlockAnchor } from "../../composables/useReadingNav";
import { hasTableRestore } from "../../composables/useReadingTable";
import { useScrollFrame } from "../../composables/useScrollFrame";
import { useToast } from "../../composables/useToast";
import { useVerseBookmarks } from "../../composables/useVerseBookmarks";
import { hubPath, isLiturgy, sectionPath } from "../../content/etudeTexts";
import { analyticsService } from "../../services/analyticsService";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import {
  readingProgressService,
  type Bookmark,
  type ReadingPosition,
} from "../../services/readingProgressService";
import type { OpenText } from "./openText";
import { useHeldLine } from "./useHeldLine";
import type { ReaderScroll } from "./useReaderScroll";

/** Between a scroll and the saving of the place: the reading goes on meanwhile. */
const SAVE_DELAY_MS = 600;
/** How long the page of a daf is held in place while the chapter is drawn. */
const DAF_HOLD_MS = 6000;

export interface ReadingResumeOptions {
  route: RouteLocationNormalizedLoaded;
  /** The address is still the reader's (see useHeldRoute). */
  here: Readonly<Ref<boolean>>;
  readingRoot: Readonly<Ref<HTMLElement | null>>;
  scroll: ReaderScroll;
  /** The address of a verse of another chapter. */
  sectionLocation: (section: number, line: number) => RouteLocationRaw;
  /** Talmud: the dafim of the chapter, and the line each one opens on. */
  dafOffsets: Readonly<Ref<{ daf: string; offset: number }[]>>;
  /** The page of Vilna is on the screen: its verses have no element of their own. */
  showDafPage: Readonly<Ref<boolean>>;
  /** The translation under the text, line by line; empty without one. */
  trLines: Readonly<Ref<readonly string[]>>;
  /** The reading has moved on, and its place was saved. */
  onRead: () => void;
}

/**
 * Where one is in the text: the place kept at each scroll and offered at the
 * next visit, the bookmarks, and going to a verse, whether the reader asks for
 * it or the address names it.
 */
export function useReadingResume(text: OpenText, options: ReadingResumeOptions) {
  const { textId, entry, content, sectionParam, section, positionSection } = text;
  const { isSingleSection, showSectionList } = text;
  const { route, here, readingRoot, dafOffsets, showDafPage } = options;
  const {
    markProgrammaticScroll,
    isProgrammatic,
    awaitGesture,
    isAwaitingGesture,
    scrollTopProgrammatic,
    verseAt,
    firstVisibleVerse,
  } = options.scroll;
  const router = useRouter();
  const { t } = useI18n();
  const toast = useToast();
  const describePlace = usePlaceLabel();

  const savedPosition = ref<ReadingPosition | null>(null);
  const resumeDismissed = ref(false);
  const showBookmarksPanel = ref(false);

  const readingPath = computed(() => {
    const e = entry.value;
    if (!e) return "";
    return !isSingleSection.value && sectionParam.value !== undefined
      ? sectionPath(e, sectionParam.value)
      : hubPath(e);
  });

  const positionLabel = computed(() => {
    const e = entry.value;
    if (!e) return "";
    const base = appendHebrewNumeral(e.name);
    return section.value && !isSingleSection.value ? `${base} · ${section.value.label}` : base;
  });

  /** "Chapitre 2 (ב) · 3e montée · verset 14" for a given position (usePlaceLabel). */
  function placeLabel(sectionIndex: number | null, line: number): string {
    return describePlace(entry.value, content.value, sectionIndex, line);
  }

  // --- Bookmarks ---
  // A verse is known by its line: one section on the screen at a time. The path
  // and the label saved are those of the section open.
  const verses = useVerseBookmarks<number>({
    textId: () => textId.value,
    entry: () => entry.value,
    keyOf: (_section, line) => line,
    pathFor: () => readingPath.value,
    labelFor: () => positionLabel.value,
  });
  const { bookmarks } = verses;

  function isLineBookmarked(line: number): boolean {
    return verses.isBookmarked(positionSection.value, line);
  }

  /** The verses marked in the section read (the gemara, the tikoun). */
  const bookmarkedLines = computed(() =>
    text.isLiturgy.value
      ? []
      : bookmarks.value
          .filter((b) => (b.section ?? 0) === (positionSection.value ?? 0))
          .map((b) => b.line),
  );

  /**
   * A bookmark goes at a touch from the list, without asking: the message that
   * says so carries « Annuler », which puts it back on its verse.
   */
  function removeBookmarkWithUndo(bookmark: Bookmark) {
    verses.remove(bookmark);
    toast.undoable(t("textReading.bookmarkRemoved"), () => {
      verses.restore(bookmark);
      analyticsService.capture("removal_undone", { what: "bookmark" });
    });
  }

  function toggleBookmarkAt(line: number) {
    if (!entry.value) return;
    verses.toggleBookmark(positionSection.value, line);
  }

  function bookmarkPlace(b: Bookmark): string {
    return placeLabel(b.section, b.line);
  }

  function goToBookmark(b: Bookmark) {
    if (!entry.value) return;
    showBookmarksPanel.value = false;
    analyticsService.capture("reading_resumed", { text_id: entry.value.id, source: "bookmark" });
    goToPlace(b.section, b.line);
  }

  // --- Resuming ---
  const showResumeBanner = computed(() => {
    // Liturgy: the bookmarks stay, but not "resume where you were": a brakha or
    // the Sli'hot are read from the start, not from the middle.
    if (entry.value && isLiturgy(entry.value)) return false;
    const p = savedPosition.value;
    if (
      !p ||
      resumeDismissed.value ||
      route.query.verset !== undefined ||
      route.query.daf !== undefined ||
      !content.value
    )
      return false;
    // Opened again from the study table: it already resumes where it was left.
    if (hasTableRestore(route.path)) return false;
    if (isSingleSection.value) return p.line > 2;
    if (showSectionList.value) return true;
    return p.section !== sectionParam.value || p.line > 2;
  });

  const resumePlace = computed(() =>
    savedPosition.value ? placeLabel(savedPosition.value.section, savedPosition.value.line) : "",
  );

  /** Goes to a place: another chapter by the route, this one by a scroll. */
  function goToPlace(sectionIndex: number | null, line: number) {
    if (!isSingleSection.value && sectionIndex !== null && sectionIndex !== sectionParam.value) {
      void router.push(options.sectionLocation(sectionIndex, line));
    } else {
      scrollToLine(line);
    }
  }

  function resumeReading() {
    const p = savedPosition.value;
    if (!p || !entry.value) return;
    analyticsService.capture("reading_resumed", { text_id: entry.value.id, source: "banner" });
    resumeDismissed.value = true;
    goToPlace(p.section, p.line);
  }

  function dismissResume() {
    resumeDismissed.value = true;
  }

  // --- Going to a verse ---
  function scrollToLine(line: number) {
    // A placing, not a reading: nothing is saved before the reader touches the
    // page (see awaitGesture).
    awaitGesture(() => scrollToLine(line));
    verses.scrollTo(positionSection.value, line, () => {
      const verse = verseAt(line);
      // No such verse in this chapter (a tractate of Gemara has no lines of its
      // own, its place is always 0): the chapter opens at its top. The router
      // does not go up any more for an arrival on a verse, and the page stayed
      // at the height where the list of chapters had been left. The page of
      // Vilna has no lines either: the page of the daf carries the passage.
      if (!verse && !scrollToDafPage(line)) scrollTopProgrammatic();
      return verse;
    });
  }

  useHeldLine(text, {
    trLines: options.trLines,
    scroll: options.scroll,
  });

  let releaseDafPage: (() => void) | null = null;

  /**
   * In the form of the Vilna page, brings the page of the daf that holds this
   * line under the header; false when there is none to go to (another form, or
   * the first page of the chapter: its top will do). The printed lines of the
   * pages above and the commentaries arrive after the page is shown, and push
   * it down: it is put back in place each time, until the reader takes over.
   *
   * The text form has its lines to go to, except for a page without gemara
   * (Nazir 33b), which only has its title.
   */
  function scrollToDafPage(line: number): boolean {
    releaseDafPage?.();
    if (!showDafPage.value && !dafOffsets.value.some(({ offset }) => offset === line)) return false;
    const page = dafOffsets.value.filter(({ offset }) => offset <= line).pop();
    if (!page || page.offset === 0) return false;
    const place = () => {
      markProgrammaticScroll();
      return scrollToBlockAnchor(String(page.offset));
    };
    if (!place()) return false;
    const root = readingRoot.value;
    if (!root || typeof ResizeObserver === "undefined") return true;
    const observer = new ResizeObserver(() => {
      if (isAwaitingGesture()) place();
      else releaseDafPage?.();
    });
    const timer = window.setTimeout(() => releaseDafPage?.(), DAF_HOLD_MS);
    releaseDafPage = () => {
      observer.disconnect();
      clearTimeout(timer);
      releaseDafPage = null;
    };
    observer.observe(root);
    return true;
  }
  onBeforeUnmount(() => releaseDafPage?.());

  // Arrival with ?verset=N (resume, bookmark, shared link): the page goes down
  // to the verse as soon as the content that holds it is drawn.
  watch([content, sectionParam, () => route.query.verset], ([loaded, , verset]) => {
    if (!loaded || verset === undefined) return;
    const line = Number(verset);
    if (Number.isInteger(line) && line >= 0) scrollToLine(line);
  });

  // Arrival with ?daf=12a (the Daf Yomi, see dafYomi.ts): the chapter opens on
  // that daf, as on a verse. A daf the chapter does not hold (the next chapter
  // reached with the same query) leaves the page at its top.
  watch([content, sectionParam, () => route.query.daf], ([loaded, , daf]) => {
    if (!loaded || typeof daf !== "string" || route.query.verset !== undefined) return;
    const found = dafOffsets.value.find((one) => one.daf === daf);
    if (found) scrollToLine(found.offset);
  });

  // Arrival with ?chapitre=N from an audio lesson (see chiourTexte): in a text
  // of a single page, the Nth block (the chapter of a book of the Prophets, the
  // aliya of a parasha). One goes there as to a verse.
  watch([content, () => route.query.chapitre], ([loaded, chapitre]) => {
    if (!loaded || chapitre === undefined || route.query.verset !== undefined) return;
    if (loaded.sections.length !== 1) return;
    const block = loaded.sections[0].blocks?.[Number(chapitre) - 1];
    if (block) scrollToLine(block.offset);
  });

  // Arrival by a reference (#anchor, see TextLink): the end of the Hochanot
  // leads back to Cha'harit where one was, at the Kaddish Titkabal. The passage
  // only exists once the text is loaded and drawn; its title comes to rest
  // under the header, as from the reading menu.
  watch([content, () => route.hash], async ([loaded, hash]) => {
    if (!loaded || !hash) return;
    await nextTick();
    markProgrammaticScroll();
    scrollToBlockAnchor(hash.slice(1));
  });

  // --- Following the reading (silent save at each scroll) ---
  // The place is only saved after a gesture of the reader (a scroll, a chapter
  // chosen), never at the mere opening: it would write over the place to resume
  // before the banner was even shown.
  let saveTimer: number | null = null;
  let sessionSaved = false;

  function clearSaveTimer() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  /**
   * A capture still waiting for its delay is taken at once, before the page is
   * put back at its top or left: the last lines read counted for nothing when
   * one went away within the half second.
   */
  function flush() {
    if (saveTimer === null) return;
    clearSaveTimer();
    capturePosition();
  }
  onBeforeRouteLeave(flush);
  // The page may be taken away without a navigation of its own.
  onBeforeUnmount(flush);

  function savePositionNow(line: number) {
    // Liturgy: no place kept (neither a banner here, nor « Reprendre ma
    // lecture » on the front page of the library).
    if (!entry.value || isLiturgy(entry.value)) return;
    sessionSaved = true;
    readingProgressService.savePosition({
      textId: textId.value,
      section: positionSection.value,
      line,
      path: readingPath.value,
      label: positionLabel.value,
    });
  }

  function capturePosition() {
    if (!section.value || showSectionList.value) return;
    // Liturgy keeps no place: no need to look for the line.
    if (!entry.value || isLiturgy(entry.value)) return;
    // Talmud: no element for each verse, the chapter is what is kept.
    savePositionNow(Number(firstVisibleVerse()?.dataset.line ?? 0));
  }

  /** The page has been seen below its top since it opened. */
  let leftTop = false;

  // The place follows the shared image of the scroll (useScrollFrame): no
  // listener more on the window.
  const scrollFrame = useScrollFrame();
  watch(
    () => scrollFrame.value.scrollY,
    (scrollY) => {
      // The next page put at its top is not a reading of this one. Nor is this
      // one put there by the router as it opens, coming from a list scrolled
      // down: the place to resume was lost by merely opening the text.
      if (!here.value) return;
      if (scrollY > 0) leftTop = true;
      else if (!leftTop) return;
      if (isProgrammatic() || isAwaitingGesture()) return;
      if (saveTimer !== null || !section.value || showSectionList.value) return;
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        capturePosition();
        options.onRead();
      }, SAVE_DELAY_MS);
    },
  );

  // Choosing a chapter is a gesture of reading too: the chapter open is kept
  // (line 0), the scroll refines it afterwards. `chapterChosen` avoids counting
  // the first opening of the page. Exception: a deep place in ANOTHER chapter is
  // not written over by a mere opening; throwing "chapter 3, verse 120" away
  // because one glanced at chapter 5 could not be undone. The first scroll in
  // the new chapter will take over.
  let chapterChosen = false;
  function noteChapterChosen() {
    chapterChosen = true;
  }
  watch(section, (open) => {
    if (!chapterChosen || !open || showSectionList.value) return;
    const saved = readingProgressService.getPosition(textId.value);
    const deepElsewhere =
      saved !== null && saved.line > 2 && saved.section !== positionSection.value;
    if (!deepElsewhere) savePositionNow(0);
  });

  /** Reads the place and the bookmarks of the text open, from this device. */
  function refresh() {
    savedPosition.value = readingProgressService.getPosition(textId.value);
    verses.refresh();
    resumeDismissed.value = false;
    showBookmarksPanel.value = false;
  }
  // Place and bookmarks: a local reading at once (before anything is saved),
  // then refreshed when the synchronization of the account comes through,
  // unless the reader has already begun to read.
  onMounted(() => {
    refresh();
    void readingProgressService.ensureSynced().then(() => {
      if (!sessionSaved) savedPosition.value = readingProgressService.getPosition(textId.value);
      verses.refresh();
    });
  });
  watch(textId, () => {
    // A capture armed by a scroll in the PREVIOUS text must not run on the new
    // one (it would write over its place with line 0).
    clearSaveTimer();
    sessionSaved = false;
    chapterChosen = false;
    refresh();
  });

  return {
    readingPath,
    placeLabel,
    bookmarks,
    highlightedLine: verses.highlighted,
    showBookmarksPanel,
    isLineBookmarked,
    bookmarkedLines,
    toggleBookmarkAt,
    removeBookmarkWithUndo,
    bookmarkPlace,
    goToBookmark,
    showResumeBanner,
    resumePlace,
    resumeReading,
    dismissResume,
    flush,
    noteChapterChosen,
  };
}

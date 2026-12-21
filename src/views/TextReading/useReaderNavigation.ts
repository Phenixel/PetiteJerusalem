import { computed, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  useRouter,
  type LocationQuery,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
} from "vue-router";
import textStudiesJson from "../../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../../models/models";
import { SIDOUR_PATH, isSidourPath } from "../../config/navSections";
import { resolveBackNavigation, stripQuery } from "../../composables/readingBack";
import { hubPath, isLiturgy, sectionPath } from "../../content/etudeTexts";
import { readingProgressService } from "../../services/readingProgressService";
import type { OpenText } from "./openText";
import type { ReaderScroll } from "./useReaderScroll";

/**
 * The corpora that have their own page in the library (route `study-corpus`):
 * "back" leads there, rather than to the front page of the library. The
 * liturgical texts (Sidour, Moadim, Brahot) go up to the page of the Sidour.
 */
const LIBRARY_CORPORA = new Set(["tehilim", "michna", "talmud", "tanakh", "moussar", "halakha"]);

/** What the query carries for the whole reading, whatever the chapter. */
const READING_QUERY = ["session", "tirage", "objectif", "avance"];

const allTexts = (textStudiesJson as TextStudiesJson).textStudies;

export interface ReaderNavigationOptions {
  route: RouteLocationNormalizedLoaded;
  /** The address is still the reader's (see useHeldRoute). */
  here: Readonly<Ref<boolean>>;
  /** The public pages of /bibliotheque, and not the reading of a chain. */
  isEtudeRoute: Readonly<Ref<boolean>>;
  sessionSlug: Readonly<Ref<string | null>>;
  /** The study desk is open: the chapters are in its volet. */
  onDesk: Readonly<Ref<boolean>>;
  scroll: ReaderScroll;
  /** Another chapter is about to take the place of the one on the screen. */
  beforeSection: () => void;
  /** The text, or its list of chapters, is about to take the place of the page. */
  beforeLeaving: () => void;
}

/** Going from a chapter, or a text, to another; and back up, a step at a time. */
export function useReaderNavigation(text: OpenText, options: ReaderNavigationOptions) {
  const { textId, entry, content, sectionParam, isSingleSection, showSectionList } = text;
  const { route, here, isEtudeRoute, sessionSlug, onDesk } = options;
  const { markProgrammaticScroll, scrollTopProgrammatic } = options.scroll;
  const router = useRouter();
  const { t } = useI18n();

  /**
   * The query of the address, for another chapter or another text: the reading
   * chain, and the objective of Mon parcours, whose card waits at the end of
   * the portion, sometimes a chapter further. What names a place in the text
   * being left (the verse of a bookmark, the daf or the day it opened on, the
   * chapter of a lesson) stays behind: "Suivant" used to open the next chapter
   * on the verse one had arrived on in the first.
   */
  function readingQuery(): LocationQuery {
    return Object.fromEntries(
      READING_QUERY.filter((key) => route.query[key] !== undefined).map((key) => [
        key,
        route.query[key],
      ]),
    );
  }

  /** A chapter of this text, on the verse `line` if there is one. */
  function sectionLocation(section: number, line?: number): RouteLocationRaw {
    const query = { ...readingQuery(), ...(line === undefined ? {} : { verset: String(line) }) };
    return isEtudeRoute.value && entry.value
      ? { path: sectionPath(entry.value, section), query }
      : { name: "text-reading-section", params: { textId: textId.value, section }, query };
  }

  // Entering a chapter from the list pushes a new entry; paging between chapters
  // (next/previous) replaces it, since moving along is lateral navigation within
  // the same text rather than a new page to step back through.
  function goToSection(index: number, replace = false) {
    options.beforeSection();
    const to = sectionLocation(index);
    if (replace) void router.replace(to);
    else void router.push(to);
    scrollTopProgrammatic();
  }

  /** The path (without query) of the previous history entry, null if one came in directly. */
  function previousHistoryPath(): string | null {
    const back = router.options.history.state.back;
    return typeof back === "string" ? stripQuery(back) : null;
  }

  /** A page of the text being read: its list of chapters, or one of them. */
  function isCurrentTextPath(path: string): boolean {
    const base = isEtudeRoute.value && entry.value ? hubPath(entry.value) : `/lire/${textId.value}`;
    return path === base || path.startsWith(`${base}/`);
  }

  /**
   * The library of the corpus read (Tehilim, Talmud...), failing that its
   * front page; the Sidour for a text of liturgy.
   */
  function libraryLocation(): string {
    const corpus = isEtudeRoute.value ? String(route.params.corpus) : "";
    if (isSidourPath(`/bibliotheque/${corpus}`)) return SIDOUR_PATH;
    return LIBRARY_CORPORA.has(corpus) ? `/bibliotheque/${corpus}` : "/bibliotheque";
  }

  /**
   * "Back" goes up one step (chapter, list of the chapters, library). It never
   * PUSHES the parent page: either it is already the previous entry, and one
   * goes back to it, or the current entry is replaced. Stacking it made "back"
   * return to the chapter just left, chapter, text, chapter, without end.
   */
  function goUp(target: RouteLocationRaw, preferHistory: boolean) {
    options.beforeLeaving();
    const action = resolveBackNavigation({
      previousPath: previousHistoryPath(),
      parentPath: router.resolve(target).path,
      isCurrentTextPath,
      preferHistory,
    });
    if (action === "back") {
      // The router puts the saved position back: the page is not sent to its
      // top, but that scroll is not a gesture of the reader for all that.
      markProgrammaticScroll();
      router.back();
      return;
    }
    void router.replace(target);
    scrollTopProgrammatic();
  }

  function sectionListLocation(): RouteLocationRaw {
    return isEtudeRoute.value && entry.value
      ? { path: hubPath(entry.value), query: readingQuery() }
      : { name: "text-reading", params: { textId: textId.value }, query: readingQuery() };
  }

  function backToSectionList() {
    goUp(sectionListLocation(), false);
  }

  function exitReading() {
    if (sessionSlug.value) {
      void router.push(`/share-reading/session/${sessionSlug.value}`);
      return;
    }
    // While reading a chapter, "back" returns to this text's chapter list rather
    // than the previously read chapter, readers paging through next/previous
    // expect to land back on the list to pick another passage.
    if (!isSingleSection.value && sectionParam.value !== undefined) {
      backToSectionList();
      return;
    }
    // On the list of the chapters, "back" leaves the text: the reader is handed
    // back to the screen they came from, unless it is a chapter of this same
    // text (a direct link to a chapter): one then goes up to the library.
    goUp(libraryLocation(), true);
  }

  /**
   * On the desk, the chapters are in the volet: the page that lists them has
   * nothing left to show, and the book opens on a chapter, the one where the
   * reader had stopped, the first otherwise. It takes the place of the list in
   * the history: going back does not land on it.
   */
  watch(
    [onDesk, showSectionList, content],
    ([desk, list, loaded]) => {
      const book = entry.value;
      if (!here.value || !desk || !list || !loaded || !book) return;
      if (!text.isLoaded()) return;
      const saved = readingProgressService.getPosition(textId.value)?.section;
      const open = loaded.sections.find((s) => s.index === saved) ?? loaded.sections[0];
      if (open) void router.replace({ path: sectionPath(book, open.index), query: route.query });
    },
    { flush: "post" },
  );

  /** The only "back" of the desk: the shelf of the book, which it names. */
  function leaveDesk() {
    goUp(libraryLocation(), false);
  }
  const shelfName = computed(() => {
    const corpus = String(route.params.corpus);
    return LIBRARY_CORPORA.has(corpus)
      ? t(`study.types.${corpus === "michna" ? "mishna" : corpus}`)
      : t("textReading.links.library");
  });

  const sectionIndexInList = computed(() =>
    content.value && text.section.value ? content.value.sections.indexOf(text.section.value) : -1,
  );
  const hasPrev = computed(() => sectionIndexInList.value > 0);
  const hasNext = computed(
    () => content.value !== null && sectionIndexInList.value < content.value.sections.length - 1,
  );
  function prevSection() {
    if (content.value && hasPrev.value)
      goToSection(content.value.sections[sectionIndexInList.value - 1].index, true);
  }
  function nextSection() {
    if (content.value && hasNext.value)
      goToSection(content.value.sections[sectionIndexInList.value + 1].index, true);
  }

  // Sibling texts of the same type (all Tehilim, all tractates...), in catalog
  // order. Not for the liturgy: the brahot do not follow one another, one does
  // not leaf through them.
  const siblings = computed(() => {
    const open = entry.value;
    return open && !isLiturgy(open) ? allTexts.filter((s) => s.type === open.type) : [];
  });
  const siblingIndex = computed(() =>
    siblings.value.findIndex((s) => String(s.id) === textId.value),
  );
  const prevText = computed<TextStudyJsonEntry | null>(() =>
    siblingIndex.value > 0 ? siblings.value[siblingIndex.value - 1] : null,
  );
  const nextText = computed<TextStudyJsonEntry | null>(() =>
    siblingIndex.value >= 0 && siblingIndex.value < siblings.value.length - 1
      ? siblings.value[siblingIndex.value + 1]
      : null,
  );

  // Paging to the previous/next sibling text (e.g. Tehilim 5, Tehilim 6) is
  // lateral navigation, so it replaces the history entry rather than pushing.
  // That way "Retour" (and the browser back button) returns to the list the
  // reader came from instead of stepping back through every text already read.
  function goToText(target: TextStudyJsonEntry) {
    options.beforeLeaving();
    const to = isEtudeRoute.value
      ? { path: hubPath(target), query: readingQuery() }
      : { name: "text-reading", params: { textId: String(target.id) }, query: readingQuery() };
    void router.replace(to);
    scrollTopProgrammatic();
  }

  /** Another text of the chain, drawn in place of this one: nothing here is kept. */
  function openDrawnText(id: string) {
    void router.replace({ name: "text-reading", params: { textId: id }, query: readingQuery() });
    scrollTopProgrammatic();
  }

  return {
    sectionLocation,
    goToSection,
    backToSectionList,
    exitReading,
    leaveDesk,
    shelfName,
    hasPrev,
    hasNext,
    prevSection,
    nextSection,
    siblings,
    prevText,
    nextText,
    goToText,
    openDrawnText,
  };
}
